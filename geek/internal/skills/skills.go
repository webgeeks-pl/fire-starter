// Package skills implements `geek skills`: copying the agent skills a project uses from team-skills, and the
// third-party repositories its catalog pins, into the folders coding agents read.
package skills

import (
	"archive/tar"
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/webgeeks-pl/fire-starter/geek/internal/paths"
	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
	"github.com/webgeeks-pl/fire-starter/geek/internal/run"
	"github.com/webgeeks-pl/fire-starter/geek/internal/ui"
)

// Targets are the folders agents read skills from: .claude/skills for Claude Code, and .agents/skills for Codex
// and Gemini CLI. GitHub Copilot and OpenCode read both.
var Targets = []string{".claude/skills", ".agents/skills"}

type Source struct {
	// Empty for team-skills itself.
	Repo   string   `json:"repo,omitempty"`
	Commit string   `json:"commit,omitempty"`
	Paths  []string `json:"paths"`
}

type Category struct {
	ID       string   `json:"id"`
	Label    string   `json:"label"`
	Required bool     `json:"required,omitempty"`
	For      []string `json:"for,omitempty"`
	Sources  []Source `json:"sources"`
}

type Catalog struct {
	Categories []Category `json:"categories"`
}

// skill is one folder with a SKILL.md, found in a checkout.
type skill struct {
	name   string
	dir    string
	render bool
	from   string
}

func repoURL(p *project.Project) string {
	if url := os.Getenv("GEEK_SKILLS_REPO"); url != "" {
		return url
	}
	if p.Config.Skills.Repo != "" {
		return p.Config.Skills.Repo
	}
	return paths.ReadUserSettings().Skills.RepoURL
}

// Sync installs the project's skills. Without access to team-skills it warns and leaves the folders as they are:
// skills help agents, but nobody should be blocked from installing the project for lack of them.
func Sync(p *project.Project) error {
	config := p.Config.Skills
	if config == nil {
		ui.Info("This project doesn't use team skills (no \"skills\" in geek.json).")
		return nil
	}
	team, ok := openTeam(p, config.Commit)
	if !ok {
		return nil
	}
	defer func() {
		for _, temp := range team.temps {
			_ = os.RemoveAll(temp)
		}
	}()
	catalog, err := team.catalog(config.Commit)
	if err != nil {
		return err
	}
	chosen := selected(catalog, config.Categories)
	var found []skill
	for _, category := range chosen {
		for _, source := range category.Sources {
			skills, err := fetch(team, config.Commit, source)
			if err != nil {
				ui.Warn("Skipped the %s skills from %s: %v", category.ID, sourceName(source), err)
				continue
			}
			found = append(found, skills...)
		}
	}
	if err := checkNames(found); err != nil {
		return err
	}
	for _, target := range Targets {
		if err := install(filepath.Join(p.Root, filepath.FromSlash(target)), found, config.Vars, stamp(config)); err != nil {
			return err
		}
	}
	ids := make([]string, len(chosen))
	for i, category := range chosen {
		ids[i] = category.ID
	}
	noun := "skills"
	if len(found) == 1 {
		noun = "skill"
	}
	ui.Ok("%d %s (%s) in %s", len(found), noun, strings.Join(ids, ", "), strings.Join(Targets, " and "))
	return nil
}

// selected keeps the catalog's order, adds the required categories and warns about names it doesn't know.
func selected(catalog *Catalog, ids []string) []Category {
	wanted := map[string]bool{}
	for _, id := range ids {
		wanted[id] = true
	}
	var chosen []Category
	for _, category := range catalog.Categories {
		if category.Required || wanted[category.ID] {
			chosen = append(chosen, category)
			delete(wanted, category.ID)
		}
	}
	for id := range wanted {
		ui.Warn("team-skills has no category %q any more; remove it from geek.json.", id)
	}
	return chosen
}

func checkNames(found []skill) error {
	seen := map[string]skill{}
	for _, s := range found {
		if other, ok := seen[s.name]; ok {
			return ui.Errorf("Two skills are called %q: from %s and from %s. Leave one of their categories out of geek.json.", s.name, other.from, s.from)
		}
		seen[s.name] = s
	}
	return nil
}

const manifestHeader = "# Copied here by  geek skills sync  (see geek.json); not committed. Your own skills next to them are.\n"

// install replaces what the last sync put in dir and leaves everything else, so a project's own skills survive.
// The .gitignore it writes is also its record of what it put there.
func install(dir string, found []skill, vars map[string]string, stamp string) error {
	previous := installed(dir)
	for _, s := range found {
		dest := filepath.Join(dir, s.name)
		if _, err := os.Stat(dest); err == nil && !previous[s.name] {
			return ui.Errorf("%s already has its own skill called %q. Rename it, or leave out the category that brings the team's.", dir, s.name)
		}
	}
	for name := range previous {
		if err := os.RemoveAll(filepath.Join(dir, name)); err != nil {
			return err
		}
	}
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	names := make([]string, 0, len(found))
	for _, s := range found {
		if err := copySkill(s, filepath.Join(dir, s.name), vars); err != nil {
			return err
		}
		names = append(names, s.name)
	}
	sort.Strings(names)
	var manifest strings.Builder
	manifest.WriteString(manifestHeader)
	manifest.WriteString(stamp)
	manifest.WriteString("/.gitignore\n")
	for _, name := range names {
		fmt.Fprintf(&manifest, "/%s/\n", name)
	}
	return os.WriteFile(filepath.Join(dir, ".gitignore"), []byte(manifest.String()), 0o644)
}

// stamp records which commit and categories a sync installed, so geek doctor can tell when geek.json moved on.
func stamp(config *project.Skills) string {
	return fmt.Sprintf("# From %s: %s\n", config.Commit, strings.Join(config.Categories, ", "))
}

// Synced says whether the skills in the project are the ones geek.json asks for, and if not, why.
func Synced(p *project.Project) (bool, string) {
	for _, target := range Targets {
		data, err := os.ReadFile(filepath.Join(p.Root, filepath.FromSlash(target), ".gitignore"))
		if err != nil || !strings.HasPrefix(string(data), manifestHeader) {
			return false, "not copied into " + target + " yet"
		}
		if !strings.Contains(string(data), stamp(p.Config.Skills)) {
			return false, "geek.json changed since they were copied"
		}
	}
	return true, ""
}

func installed(dir string) map[string]bool {
	names := map[string]bool{}
	data, err := os.ReadFile(filepath.Join(dir, ".gitignore"))
	if err != nil || !strings.HasPrefix(string(data), manifestHeader) {
		return names
	}
	for _, line := range strings.Split(string(data), "\n") {
		if strings.HasPrefix(line, "/") && strings.HasSuffix(line, "/") && len(line) > 2 {
			names[strings.Trim(line, "/")] = true
		}
	}
	return names
}

var placeholder = regexp.MustCompile(`<%=\s*(\w+)\s*%>`)

func copySkill(s skill, dest string, vars map[string]string) error {
	return filepath.WalkDir(s.dir, func(src string, entry os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		rel, _ := filepath.Rel(s.dir, src)
		if entry.IsDir() && (entry.Name() == ".git" || entry.Name() == ".github") {
			return filepath.SkipDir
		}
		// A skill at a repository's root would otherwise carry the repository's other skills along.
		if entry.IsDir() && rel != "." {
			if _, err := os.Stat(filepath.Join(src, "SKILL.md")); err == nil {
				return filepath.SkipDir
			}
		}
		target := filepath.Join(dest, rel)
		if entry.IsDir() {
			return os.MkdirAll(target, 0o755)
		}
		if entry.Type()&os.ModeSymlink != 0 {
			return nil // a link could point anywhere on this machine; skills don't need them
		}
		info, err := entry.Info()
		if err != nil {
			return err
		}
		data, err := os.ReadFile(src)
		if err != nil {
			return err
		}
		if s.render && strings.HasSuffix(src, ".md") {
			data = placeholder.ReplaceAllFunc(data, func(match []byte) []byte {
				return []byte(vars[string(placeholder.FindSubmatch(match)[1])])
			})
		}
		// Keeps scripts runnable.
		return os.WriteFile(target, data, info.Mode().Perm()|0o200)
	})
}

// skillsIn reads a catalog path: a skill itself, or a folder of skills.
func skillsIn(dir, from string, render bool) ([]skill, error) {
	if _, err := os.Stat(filepath.Join(dir, "SKILL.md")); err == nil {
		s, err := read(dir, from, render)
		if err != nil {
			return nil, err
		}
		return []skill{s}, nil
	}
	entries, err := os.ReadDir(dir)
	if err != nil {
		return nil, fmt.Errorf("no such folder at that commit")
	}
	var found []skill
	for _, entry := range entries {
		sub := filepath.Join(dir, entry.Name())
		if _, err := os.Stat(filepath.Join(sub, "SKILL.md")); entry.IsDir() && err == nil {
			s, err := read(sub, from, render)
			if err != nil {
				return nil, err
			}
			found = append(found, s)
		}
	}
	if len(found) == 0 {
		return nil, fmt.Errorf("no SKILL.md in it or in its folders")
	}
	return found, nil
}

var nameLine = regexp.MustCompile(`(?m)^name:\s*["']?([^"'\r\n]+?)["']?\s*$`)

// read names a skill by its SKILL.md, as the Agent Skills standard does, not by the folder it came in.
func read(dir, from string, render bool) (skill, error) {
	data, err := os.ReadFile(filepath.Join(dir, "SKILL.md"))
	if err != nil {
		return skill{}, err
	}
	name := filepath.Base(dir)
	if parts := strings.SplitN(string(data), "---", 3); len(parts) == 3 && strings.TrimSpace(parts[0]) == "" {
		if match := nameLine.FindStringSubmatch(parts[1]); match != nil {
			name = match[1]
		}
	}
	if name == "" || name == "." || strings.ContainsAny(name, `/\`) || strings.HasPrefix(name, ".") {
		return skill{}, fmt.Errorf("%s has an unusable name %q", from, name)
	}
	return skill{name: name, dir: dir, render: render, from: from}, nil
}

func sourceName(source Source) string {
	if source.Repo == "" {
		return "team-skills"
	}
	return strings.TrimSuffix(strings.TrimPrefix(source.Repo, "https://github.com/"), ".git")
}

func fetch(team *teamRepo, commit string, source Source) ([]skill, error) {
	var root string
	var err error
	if source.Repo == "" {
		root, err = team.extract(commit, source.Paths)
	} else {
		root, err = thirdParty(source)
	}
	if err != nil {
		return nil, err
	}
	var found []skill
	for _, rel := range source.Paths {
		skills, err := skillsIn(filepath.Join(root, filepath.FromSlash(path.Clean(rel))), sourceName(source)+"/"+rel, source.Repo == "")
		if err != nil {
			return nil, fmt.Errorf("%s: %w", rel, err)
		}
		found = append(found, skills...)
	}
	return found, nil
}

var fullCommit = regexp.MustCompile(`^[0-9a-f]{40}$`)

// thirdParty checks out only the catalog's paths at the pinned commit: some of these repositories are a gigabyte,
// and their skills a few files. A commit never changes, so its checkout is reused by every project on the machine.
func thirdParty(source Source) (string, error) {
	if !fullCommit.MatchString(source.Commit) {
		return "", fmt.Errorf("the catalog must pin a full commit hash, not %q", source.Commit)
	}
	cache, err := paths.Cache()
	if err != nil {
		return "", err
	}
	name := strings.NewReplacer("https://", "", "http://", "", "git@", "", ":", "/", ".git", "").Replace(source.Repo)
	dir := filepath.Join(cache, "skills", filepath.FromSlash(name), source.Commit)
	patterns := make([]string, len(source.Paths))
	for i, rel := range source.Paths {
		if clean := path.Clean(rel); clean == "." {
			patterns[i] = "/*"
		} else {
			patterns[i] = "/" + clean + "/"
		}
	}
	if _, err := os.Stat(filepath.Join(dir, ".git")); err == nil {
		args := append([]string{"sparse-checkout", "add"}, patterns...)
		if out, err := run.Output(dir, "git", args...); err != nil {
			return "", fmt.Errorf("couldn't add its folders to the copy in %s:\n%s", dir, out)
		}
		return dir, nil
	}
	temp := dir + ".partial"
	_ = os.RemoveAll(temp)
	if err := os.MkdirAll(temp, 0o755); err != nil {
		return "", err
	}
	steps := [][]string{
		{"init", "-q"},
		{"remote", "add", "origin", source.Repo},
		{"fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", source.Commit},
		append([]string{"sparse-checkout", "set", "--no-cone"}, patterns...),
		{"-c", "advice.detachedHead=false", "checkout", "-q", "FETCH_HEAD"},
	}
	for _, step := range steps {
		if out, err := run.Output(temp, "git", step...); err != nil {
			_ = os.RemoveAll(temp)
			return "", fmt.Errorf("couldn't download it (offline?):\n%s", out)
		}
	}
	if err := os.Rename(temp, dir); err != nil {
		return "", err
	}
	return dir, nil
}

type teamRepo struct {
	url string
	dir string
	// Folders extract made, deleted once the skills are installed.
	temps []string
}

// openTeam clones team-skills once per machine and makes sure it has the commit the project wants.
func openTeam(p *project.Project, commit string) (*teamRepo, bool) {
	url := repoURL(p)
	if url == "" {
		ui.Warn(`Skipped agent skills: no team-skills repository is configured.
Add it to ~/.config/webgeeks/starter.json ({"skills": {"repoUrl": "<git url>"}}), then run  ./geek skills sync`)
		return nil, false
	}
	cache, err := paths.Cache()
	if err != nil {
		ui.Warn("Skipped agent skills: %v", err)
		return nil, false
	}
	team := &teamRepo{url: url, dir: filepath.Join(cache, "team-skills")}
	if _, err := os.Stat(filepath.Join(team.dir, ".git")); os.IsNotExist(err) {
		if err := os.MkdirAll(filepath.Dir(team.dir), 0o700); err != nil {
			ui.Warn("Skipped agent skills: %v", err)
			return nil, false
		}
		if out, err := run.Output("", "git", "clone", "-q", url, team.dir); err != nil {
			ui.Warn("Skipped agent skills: couldn't clone %s. Do you have access to it on GitHub?\n%s", url, out)
			return nil, false
		}
	}
	if commit == "" || !team.has(commit) {
		// One clone serves every project on the machine, and they needn't all use the same repository.
		if out, err := run.Output(team.dir, "git", "remote", "set-url", "origin", url); err != nil {
			ui.Warn("Skipped agent skills: %s", out)
			return nil, false
		}
		if out, err := run.Output(team.dir, "git", "fetch", "-q", "origin"); err != nil {
			ui.Warn("Skipped agent skills: couldn't update team-skills (offline?).\n%s", out)
			return nil, false
		}
	}
	if commit != "" && !team.has(commit) {
		ui.Warn("Skipped agent skills: team-skills has no commit %s. Run  ./geek skills update  to move to its latest.", commit)
		return nil, false
	}
	return team, true
}

func (t *teamRepo) has(commit string) bool {
	_, err := run.Output(t.dir, "git", "cat-file", "-e", commit+"^{commit}")
	return err == nil
}

func (t *teamRepo) catalog(commit string) (*Catalog, error) {
	out, err := exec.Command("git", "-C", t.dir, "show", commit+":catalog.json").Output()
	if err != nil {
		return nil, ui.Errorf("team-skills has no catalog.json at %s.", commit)
	}
	var catalog Catalog
	if err := json.Unmarshal(out, &catalog); err != nil {
		return nil, ui.Errorf("team-skills' catalog.json at %s: %v", commit, err)
	}
	return &catalog, nil
}

// extract writes the team's own skills at a commit to a fresh folder, without touching the clone's checkout.
func (t *teamRepo) extract(commit string, rels []string) (string, error) {
	args := append([]string{"-C", t.dir, "archive", "--format=tar", commit, "--"}, rels...)
	out, err := exec.Command("git", args...).Output()
	if err != nil {
		return "", fmt.Errorf("not in team-skills at that commit")
	}
	dir, err := os.MkdirTemp("", "geek-skills-")
	if err != nil {
		return "", err
	}
	t.temps = append(t.temps, dir)
	reader := tar.NewReader(bytes.NewReader(out))
	for {
		header, err := reader.Next()
		if err == io.EOF {
			return dir, nil
		}
		if err != nil {
			return "", err
		}
		target := filepath.Join(dir, filepath.FromSlash(header.Name))
		if !strings.HasPrefix(target, dir+string(os.PathSeparator)) {
			continue
		}
		switch header.Typeflag {
		case tar.TypeDir:
			if err := os.MkdirAll(target, 0o755); err != nil {
				return "", err
			}
		case tar.TypeReg:
			if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
				return "", err
			}
			data, err := io.ReadAll(reader)
			if err != nil {
				return "", err
			}
			if err := os.WriteFile(target, data, os.FileMode(header.Mode).Perm()|0o200); err != nil {
				return "", err
			}
		}
	}
}

// Update moves the project to team-skills' latest commit, shows what changed, and installs it.
func Update(p *project.Project) error {
	config := p.Config.Skills
	if config == nil {
		return ui.Errorf("This project doesn't use team skills (no \"skills\" in geek.json).")
	}
	team, ok := openTeam(p, "")
	if !ok {
		return ui.Errorf("Couldn't reach team-skills, so nothing changed.")
	}
	latest, err := run.Output(team.dir, "git", "rev-parse", "origin/HEAD")
	if err != nil {
		return ui.Errorf("Couldn't find team-skills' main branch:\n%s", latest)
	}
	if latest == config.Commit {
		ui.Ok("Skills are already at team-skills' latest commit.")
		return Sync(p)
	}
	if config.Commit != "" {
		if log, err := run.Output(team.dir, "git", "log", "--oneline", config.Commit+".."+latest); err == nil && log != "" {
			ui.Info("Changes in team-skills:\n%s", log)
		}
	}
	if err := setCommit(filepath.Join(p.Root, "geek.json"), config.Commit, latest); err != nil {
		return err
	}
	config.Commit = latest
	if err := Sync(p); err != nil {
		return err
	}
	ui.Info("Commit geek.json so the team gets the same skills.")
	return nil
}

var commitField = regexp.MustCompile(`("skills"\s*:\s*\{[^}]*?"commit"\s*:\s*")([0-9a-f]*)(")`)

// setCommit edits only the commit, so geek.json keeps its formatting and key order.
func setCommit(file, old, latest string) error {
	data, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	match := commitField.FindSubmatchIndex(data)
	if match == nil || string(data[match[4]:match[5]]) != old {
		return ui.Errorf("Couldn't find the skills commit in geek.json; set \"skills\": {\"commit\": %q} by hand.", latest)
	}
	updated := append(append(append([]byte{}, data[:match[4]]...), latest...), data[match[5]:]...)
	return os.WriteFile(file, updated, 0o644)
}

// List shows the catalog at the project's commit, marking what the project uses.
func List(p *project.Project) error {
	config := p.Config.Skills
	if config == nil {
		return ui.Errorf("This project doesn't use team skills (no \"skills\" in geek.json).")
	}
	team, ok := openTeam(p, config.Commit)
	if !ok {
		return ui.Errorf("Couldn't reach team-skills.")
	}
	catalog, err := team.catalog(config.Commit)
	if err != nil {
		return err
	}
	used := map[string]bool{}
	for _, id := range config.Categories {
		used[id] = true
	}
	for _, category := range catalog.Categories {
		mark := "  "
		if category.Required || used[category.ID] {
			mark = ui.Green("✓ ")
		}
		ui.Info("%s%-10s %s", mark, category.ID, ui.Dim(category.Label))
	}
	ui.Info("\nChange \"categories\" under \"skills\" in geek.json, then run  just skills-sync")
	return nil
}
