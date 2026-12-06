package skills

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io/fs"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"

	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
	"github.com/webgeeks-pl/fire-starter/geek/internal/run"
	"github.com/webgeeks-pl/fire-starter/geek/internal/ui"
)

type AddOptions struct {
	// owner/repo[/path], a GitHub URL (a /tree/<ref>/<path> one too) or any git URL.
	Source string
	// Branch, tag or full commit to pin; the repository's default branch when empty.
	Ref      string
	Skills   []string
	Category string
	// Only for a new category.
	Label string
	// Skips the review question, for when the skills were read some other way.
	Yes bool
}

// Add pins a third-party repository's skills in team-skills' catalog and pushes it, then brings them into the
// project. The files stay in their repository: the catalog holds only the commit someone read.
func Add(p *project.Project, options AddOptions) error {
	repo, ref, sub := parseSource(options.Source)
	if options.Ref != "" {
		ref = options.Ref
	}
	if repo == "" {
		return ui.Errorf("Usage: geek skills add <owner/repo[/path]> | <git url> [--skill name] [--category id] [--ref branch|tag|commit]")
	}
	teamURL := repoURL(p)
	if teamURL == "" {
		return ui.Errorf("No team-skills repository is configured, so there's no catalog to add to.")
	}

	found, err := discover(repo, ref)
	if err != nil {
		return err
	}
	chosen, err := choose(found.skills, sub, options.Skills)
	if err != nil {
		return err
	}
	source := Source{Repo: repo, Commit: found.commit, Paths: compact(chosen, found.skills)}
	root, err := thirdParty(source)
	if err != nil {
		return ui.Errorf("Couldn't download %s at %s: %v", repo, found.commit, err)
	}
	var adding []skill
	for _, rel := range source.Paths {
		skills, err := skillsIn(filepath.Join(root, filepath.FromSlash(rel)), sourceName(source)+"/"+rel, false)
		if err != nil {
			return ui.Errorf("%s: %v", rel, err)
		}
		adding = append(adding, skills...)
	}

	// Checked again when pushing, but here too, so nobody reads skills that can't be added.
	if team, ok := openTeam(p, ""); ok {
		if catalog, err := team.catalog("origin/HEAD"); err == nil {
			if err := checkNotPinned(catalog, source); err != nil {
				return err
			}
			if _, _, err := pickCategory(catalog, &options); err != nil {
				return err
			}
		}
	}

	// A skill is instructions an agent follows and scripts it may run; the pin says someone read them.
	if !options.Yes {
		review(adding)
		if !ui.Interactive() {
			return ui.Errorf("Read the skills above, then run again with --yes to pin them.")
		}
		if !ui.Confirm(fmt.Sprintf("Pin these at %s?", found.commit[:12]), false) {
			return ui.Errorf("Nothing changed.")
		}
	}

	category, pushed, err := pushToCatalog(teamURL, source, adding, options)
	if err != nil {
		return err
	}
	ui.Ok("Pinned %s at %s in team-skills' %s category (%s)", sourceName(source), found.commit[:12], category, pushed[:12])
	return useInProject(p, category)
}

var githubURL = regexp.MustCompile(`^https://github\.com/([^/]+)/([^/]+?)(?:\.git)?(?:/tree/([^/]+)(?:/(.+?))?)?/?$`)
var shorthand = regexp.MustCompile(`^([\w.-]+)/([\w.-]+)(?:/(.+?))?/?$`)

// parseSource reads what people copy: owner/repo as npx skills takes it, or a GitHub page's address.
func parseSource(arg string) (repo, ref, sub string) {
	if match := githubURL.FindStringSubmatch(arg); match != nil {
		return "https://github.com/" + match[1] + "/" + match[2] + ".git", match[3], match[4]
	}
	if !strings.Contains(arg, ":") && !strings.HasPrefix(arg, ".") && !strings.HasPrefix(arg, "/") {
		if match := shorthand.FindStringSubmatch(arg); match != nil {
			return "https://github.com/" + match[1] + "/" + strings.TrimSuffix(match[2], ".git") + ".git", "", match[3]
		}
	}
	return arg, "", ""
}

type discovered struct {
	commit string
	skills []candidate
}

// candidate is a SKILL.md somewhere in a repository: its folder, "." at the root, and the name it declares.
type candidate struct {
	dir  string
	name string
}

// discover lists every skill in a repository at one commit, downloading only the SKILL.md files.
func discover(repo, ref string) (*discovered, error) {
	temp, err := os.MkdirTemp("", "geek-skills-add-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(temp)
	if ref == "" {
		ref = "HEAD"
	}
	steps := [][]string{
		{"init", "-q"},
		{"remote", "add", "origin", repo},
		{"fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", ref},
	}
	for _, step := range steps {
		if out, err := run.Output(temp, "git", step...); err != nil {
			if fullCommit.MatchString(ref) || ref == "HEAD" || len(ref) < 7 {
				return nil, ui.Errorf("Couldn't fetch %s from %s:\n%s", ref, repo, out)
			}
			return nil, ui.Errorf("Couldn't fetch %s from %s (a commit needs all 40 characters):\n%s", ref, repo, out)
		}
	}
	commit, err := run.Output(temp, "git", "rev-parse", "FETCH_HEAD")
	if err != nil {
		return nil, ui.Errorf("Couldn't read the fetched commit:\n%s", commit)
	}
	list, err := run.Output(temp, "git", "ls-tree", "-r", "--name-only", "FETCH_HEAD")
	if err != nil {
		return nil, ui.Errorf("Couldn't list %s:\n%s", repo, list)
	}
	var dirs, patterns []string
	for _, file := range strings.Split(list, "\n") {
		if path.Base(file) == "SKILL.md" {
			dirs = append(dirs, path.Dir(file))
			patterns = append(patterns, "/"+file)
		}
	}
	if len(dirs) == 0 {
		return nil, ui.Errorf("%s has no SKILL.md at %s.", repo, commit[:12])
	}
	for _, step := range [][]string{
		append([]string{"sparse-checkout", "set", "--no-cone"}, patterns...),
		{"-c", "advice.detachedHead=false", "checkout", "-q", "FETCH_HEAD"},
	} {
		if out, err := run.Output(temp, "git", step...); err != nil {
			return nil, ui.Errorf("Couldn't download the SKILL.md files:\n%s", out)
		}
	}
	result := &discovered{commit: commit}
	for _, dir := range dirs {
		s, err := read(filepath.Join(temp, filepath.FromSlash(dir)), dir, false)
		if err != nil {
			return nil, ui.Errorf("%v", err)
		}
		result.skills = append(result.skills, candidate{dir: dir, name: s.name})
	}
	return result, nil
}

// choose narrows the repository's skills to a folder and to names, asking when that still leaves a choice.
func choose(all []candidate, sub string, names []string) ([]candidate, error) {
	sub = strings.Trim(sub, "/")
	var candidates []candidate
	for _, s := range all {
		if sub == "" || s.dir == sub || strings.HasPrefix(s.dir, sub+"/") {
			candidates = append(candidates, s)
		}
	}
	if len(candidates) == 0 {
		return nil, ui.Errorf("No skill at %s in that repository.", sub)
	}
	if len(names) > 0 {
		var picked []candidate
		for _, name := range names {
			match := false
			for _, s := range candidates {
				if s.name == name || path.Base(s.dir) == name {
					picked = append(picked, s)
					match = true
					break
				}
			}
			if !match {
				return nil, ui.Errorf("No skill called %q there. It has: %s", name, namesOf(candidates))
			}
		}
		return picked, nil
	}
	if len(candidates) == 1 || !ui.Interactive() {
		return candidates, nil
	}
	ui.Info("Skills in that repository:")
	for i, s := range candidates {
		ui.Info("  %2d. %-32s %s", i+1, s.name, ui.Dim(s.dir))
	}
	answer := ui.Ask("Which ones? Numbers separated by spaces or commas, or all:", "all")
	if answer == "all" {
		return candidates, nil
	}
	var picked []candidate
	for _, field := range strings.FieldsFunc(answer, func(r rune) bool { return r == ',' || r == ' ' }) {
		n, err := strconv.Atoi(field)
		if err != nil || n < 1 || n > len(candidates) {
			return nil, ui.Errorf("%q isn't one of the numbers.", field)
		}
		picked = append(picked, candidates[n-1])
	}
	return picked, nil
}

func namesOf(skills []candidate) string {
	names := make([]string, len(skills))
	for i, s := range skills {
		names[i] = s.name
	}
	return strings.Join(names, ", ")
}

// compact names a folder instead of its skills when all of them were chosen, as the catalog writes gsap-skills'
// "skills". The folder then also brings skills added to it later, but only once someone moves the pin.
func compact(chosen, all []candidate) []string {
	isSkill := map[string]bool{}
	children := map[string]int{}
	for _, s := range all {
		isSkill[s.dir] = true
		if s.dir != "." {
			children[path.Dir(s.dir)]++
		}
	}
	picked := map[string]int{}
	for _, s := range chosen {
		if s.dir != "." {
			picked[path.Dir(s.dir)]++
		}
	}
	var paths []string
	seen := map[string]bool{}
	for _, s := range chosen {
		parent := path.Dir(s.dir)
		rel := s.dir
		// The root can't stand for its folders: "." with no SKILL.md there means the folders right under it, and
		// a skill a level deeper would be left out.
		if s.dir != "." && parent != "." && !isSkill[parent] && picked[parent] > 1 && picked[parent] == children[parent] {
			rel = parent
		}
		if !seen[rel] {
			seen[rel] = true
			paths = append(paths, rel)
		}
	}
	return paths
}

var scriptExtensions = map[string]bool{".sh": true, ".bash": true, ".py": true, ".js": true, ".mjs": true, ".cjs": true,
	".ts": true, ".ps1": true, ".rb": true, ".pl": true, ".php": true, ".go": true}

// review prints what an agent would read and run, so the person pinning it has read it.
func review(skills []skill) {
	for _, s := range skills {
		ui.Info("\n%s %s", ui.Bold("━━ "+s.name), ui.Dim(s.from))
		var files []string
		_ = filepath.WalkDir(s.dir, func(file string, entry fs.DirEntry, err error) error {
			if err != nil {
				return nil
			}
			rel, _ := filepath.Rel(s.dir, file)
			if entry.IsDir() {
				if entry.Name() == ".git" || entry.Name() == ".github" {
					return filepath.SkipDir
				}
				if _, err := os.Stat(filepath.Join(file, "SKILL.md")); err == nil && rel != "." {
					return filepath.SkipDir
				}
				return nil
			}
			line := filepath.ToSlash(rel)
			info, _ := entry.Info()
			if scriptExtensions[strings.ToLower(filepath.Ext(file))] || (info != nil && info.Mode().Perm()&0o111 != 0) {
				line += ui.Yellow("  (code an agent may run)")
			}
			files = append(files, line)
			return nil
		})
		sort.Strings(files)
		ui.Info("Files:\n  %s", strings.Join(files, "\n  "))
		if data, err := os.ReadFile(filepath.Join(s.dir, "SKILL.md")); err == nil {
			ui.Info("%s\n%s", ui.Dim("SKILL.md:"), strings.TrimRight(string(data), "\n"))
		}
	}
	ui.Info("")
}

// pushToCatalog adds the source in a fresh clone of team-skills and pushes it, starting over if someone pushed in
// between. It returns the category used and the commit pushed.
func pushToCatalog(url string, source Source, adding []skill, options AddOptions) (string, string, error) {
	for attempt := 1; ; attempt++ {
		dir, err := os.MkdirTemp("", "geek-team-skills-")
		if err != nil {
			return "", "", err
		}
		category, commit, retry, err := pushOnce(url, dir, source, adding, &options)
		_ = os.RemoveAll(dir)
		if err == nil || !retry || attempt == 3 {
			return category, commit, err
		}
		ui.Info("team-skills moved on meanwhile; adding again on top of it.")
	}
}

func pushOnce(url, dir string, source Source, adding []skill, options *AddOptions) (category, commit string, retry bool, err error) {
	if out, err := run.Output("", "git", "clone", "-q", "--depth", "1", url, dir); err != nil {
		return "", "", false, ui.Errorf("Couldn't clone %s. Do you have access to it?\n%s", url, out)
	}
	file := filepath.Join(dir, "catalog.json")
	data, err := os.ReadFile(file)
	if err != nil {
		return "", "", false, ui.Errorf("team-skills has no catalog.json.")
	}
	var catalog Catalog
	if err := json.Unmarshal(data, &catalog); err != nil {
		return "", "", false, ui.Errorf("team-skills' catalog.json: %v", err)
	}
	if err := checkNotPinned(&catalog, source); err != nil {
		return "", "", false, err
	}
	if err := checkNewNames(&catalog, dir, adding); err != nil {
		return "", "", false, err
	}
	category, label, err := pickCategory(&catalog, options)
	if err != nil {
		return "", "", false, err
	}
	updated, err := insertSource(data, category, label, source)
	if err != nil {
		return "", "", false, err
	}
	if err := os.WriteFile(file, updated, 0o644); err != nil {
		return "", "", false, err
	}
	names := make([]string, len(adding))
	for i, s := range adding {
		names[i] = s.name
	}
	message := fmt.Sprintf("feat(%s): add %s from %s", category, strings.Join(names, ", "), sourceName(source))
	if len(message) > 100 {
		message = fmt.Sprintf("feat(%s): add %d skills from %s", category, len(names), sourceName(source))
	}
	for _, step := range [][]string{{"add", "catalog.json"}, {"commit", "-q", "-m", message}} {
		if out, err := run.Output(dir, "git", step...); err != nil {
			return "", "", false, ui.Errorf("Couldn't commit to team-skills:\n%s", out)
		}
	}
	if out, err := run.Output(dir, "git", "push", "-q", "origin", "HEAD"); err != nil {
		moved := strings.Contains(out, "fetch first") || strings.Contains(out, "non-fast-forward")
		return "", "", moved, ui.Errorf("Couldn't push to team-skills:\n%s", out)
	}
	commit, err = run.Output(dir, "git", "rev-parse", "HEAD")
	if err != nil {
		return "", "", false, ui.Errorf("Couldn't read the pushed commit:\n%s", commit)
	}
	return category, commit, false, nil
}

func checkNotPinned(catalog *Catalog, source Source) error {
	for _, category := range catalog.Categories {
		for _, existing := range category.Sources {
			if existing.Repo == "" || sourceName(existing) != sourceName(source) {
				continue
			}
			for _, rel := range existing.Paths {
				for _, want := range source.Paths {
					if covers(rel, want) {
						return ui.Errorf("%s/%s is already in the %s category, pinned at %s. To move its pin, edit catalog.json in team-skills.",
							sourceName(source), want, category.ID, existing.Commit[:min(12, len(existing.Commit))])
					}
				}
			}
		}
	}
	return nil
}

// covers says whether a catalog path brings a skill folder along: itself, or the folder it sits in.
func covers(catalogPath, dir string) bool {
	catalogPath, dir = path.Clean(catalogPath), path.Clean(dir)
	return catalogPath == dir || (catalogPath != "." && path.Dir(dir) == catalogPath) || (dir != "." && path.Dir(catalogPath) == dir)
}

// checkNewNames refuses a name another category already uses, since any two categories can meet in one project.
func checkNewNames(catalog *Catalog, teamDir string, adding []skill) error {
	taken := map[string]string{}
	for _, category := range catalog.Categories {
		for _, source := range category.Sources {
			root := teamDir
			if source.Repo != "" {
				var err error
				if root, err = thirdParty(source); err != nil {
					ui.Warn("Couldn't check names against %s: %v", sourceName(source), err)
					continue
				}
			}
			for _, rel := range source.Paths {
				skills, err := skillsIn(filepath.Join(root, filepath.FromSlash(path.Clean(rel))), sourceName(source)+"/"+rel, false)
				if err != nil {
					continue
				}
				for _, s := range skills {
					taken[s.name] = category.ID + " (" + s.from + ")"
				}
			}
		}
	}
	seen := map[string]string{}
	for _, s := range adding {
		if where, ok := taken[s.name]; ok {
			return ui.Errorf("team-skills already has a skill called %q, in %s. Two skills with one name can't share a project.", s.name, where)
		}
		if other, ok := seen[s.name]; ok {
			return ui.Errorf("Two of these skills are called %q: %s and %s. Pick one with --skill.", s.name, other, s.from)
		}
		seen[s.name] = s.from
	}
	return nil
}

var categoryID = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*$`)

func pickCategory(catalog *Catalog, options *AddOptions) (string, string, error) {
	id := options.Category
	if id == "" {
		if !ui.Interactive() {
			return "", "", ui.Errorf("Say which category with --category; see  geek skills list")
		}
		ids := make([]string, len(catalog.Categories))
		for i, category := range catalog.Categories {
			ids[i] = category.ID
		}
		ui.Info("Categories: %s", strings.Join(ids, ", "))
		id = ui.Ask("Which category, or a new one's id?", "")
		// Asked once: a retry after someone else's push keeps the answer.
		options.Category = id
	}
	if !categoryID.MatchString(id) {
		return "", "", ui.Errorf("A category id is lowercase letters, digits and dashes, not %q.", id)
	}
	for _, category := range catalog.Categories {
		if category.ID == id {
			return id, "", nil
		}
	}
	if options.Label == "" {
		options.Label = ui.Ask(fmt.Sprintf("%q is a new category. What should the starter call it?", id), "")
	}
	if options.Label == "" {
		return "", "", ui.Errorf("%q is a new category: give it a label with --label.", id)
	}
	return id, options.Label, nil
}

// insertSource edits catalog.json as text, so the rest of the file keeps its formatting and any fields geek
// doesn't know about.
func insertSource(data []byte, categoryID, label string, source Source) ([]byte, error) {
	root, err := parseJSON(data)
	if err != nil {
		return nil, ui.Errorf("team-skills' catalog.json: %v", err)
	}
	categories := root.field("categories")
	if categories == nil || categories.kind != '[' {
		return nil, ui.Errorf("team-skills' catalog.json has no categories list.")
	}
	unit := "  "
	if bytes.Contains(data, []byte("\n\t")) {
		unit = "\t"
	}
	var target *jsonNode
	for _, element := range categories.elements {
		if id := element.field("id"); id != nil && string(data[id.start:id.end]) == quote(categoryID) {
			target = element
		}
	}
	var array *jsonNode
	var element func(indent string) string
	if target != nil {
		array = target.field("sources")
		if array == nil || array.kind != '[' {
			return nil, ui.Errorf("The %s category in catalog.json has no sources list.", categoryID)
		}
		element = func(indent string) string { return formatSource(source, indent, unit) }
	} else {
		array = categories
		element = func(indent string) string {
			inner := indent + unit
			return "{\n" +
				inner + `"id": ` + quote(categoryID) + ",\n" +
				inner + `"label": ` + quote(label) + ",\n" +
				inner + `"sources": [` + "\n" +
				inner + unit + formatSource(source, inner+unit, unit) + "\n" +
				inner + "]\n" +
				indent + "}"
		}
	}
	base := lineIndent(data, array.start)
	inner := base + unit
	var out strings.Builder
	out.WriteString("[\n")
	for _, existing := range array.elements {
		out.WriteString(inner)
		out.Write(data[existing.start:existing.end])
		out.WriteString(",\n")
	}
	out.WriteString(inner + element(inner) + "\n" + base + "]")
	updated := append(append(append([]byte{}, data[:array.start]...), out.String()...), data[array.end:]...)
	var check Catalog
	if err := json.Unmarshal(updated, &check); err != nil {
		return nil, fmt.Errorf("the edited catalog.json doesn't parse: %w", err)
	}
	return updated, nil
}

const lineWidth = 120

func formatSource(source Source, indent, unit string) string {
	inner := indent + unit
	quoted := make([]string, len(source.Paths))
	for i, rel := range source.Paths {
		quoted[i] = quote(rel)
	}
	paths := `"paths": [` + strings.Join(quoted, ", ") + "]"
	if width(inner)+len(paths) > lineWidth {
		paths = `"paths": [` + "\n" + inner + unit + strings.Join(quoted, ",\n"+inner+unit) + "\n" + inner + "]"
	}
	return "{\n" +
		inner + `"repo": ` + quote(source.Repo) + ",\n" +
		inner + `"commit": ` + quote(source.Commit) + ",\n" +
		inner + paths + "\n" +
		indent + "}"
}

func width(indent string) int {
	return len(strings.ReplaceAll(indent, "\t", "    "))
}

func lineIndent(data []byte, at int) string {
	start := bytes.LastIndexByte(data[:at], '\n') + 1
	end := start
	for end < len(data) && (data[end] == ' ' || data[end] == '\t') {
		end++
	}
	return string(data[start:end])
}

func quote(s string) string {
	var out bytes.Buffer
	encoder := json.NewEncoder(&out)
	encoder.SetEscapeHTML(false)
	_ = encoder.Encode(s)
	return strings.TrimSuffix(out.String(), "\n")
}

// jsonNode is where a value sits in the file, so it can be copied or replaced without reformatting it.
type jsonNode struct {
	kind       byte // '{', '[', '"' or 0 for numbers and literals
	start, end int
	keys       []string
	elements   []*jsonNode
}

func (n *jsonNode) field(key string) *jsonNode {
	if n.kind != '{' {
		return nil
	}
	for i, k := range n.keys {
		if k == key {
			return n.elements[i]
		}
	}
	return nil
}

func parseJSON(data []byte) (*jsonNode, error) {
	if !json.Valid(data) {
		return nil, fmt.Errorf("not valid JSON")
	}
	node, _ := parseValue(data, skipSpace(data, 0))
	return node, nil
}

func skipSpace(data []byte, i int) int {
	for i < len(data) && strings.IndexByte(" \t\r\n", data[i]) >= 0 {
		i++
	}
	return i
}

// parseValue trusts its input: parseJSON checked it first.
func parseValue(data []byte, i int) (*jsonNode, int) {
	node := &jsonNode{kind: data[i], start: i}
	switch data[i] {
	case '"':
		i++
		for data[i] != '"' {
			if data[i] == '\\' {
				i++
			}
			i++
		}
		node.end = i + 1
	case '{', '[':
		closing := byte('}')
		if data[i] == '[' {
			closing = ']'
		}
		i = skipSpace(data, i+1)
		for data[i] != closing {
			if node.kind == '{' {
				key, next := parseValue(data, i)
				var name string
				_ = json.Unmarshal(data[key.start:key.end], &name)
				node.keys = append(node.keys, name)
				i = skipSpace(data, skipSpace(data, next)+1) // past the colon
			}
			value, next := parseValue(data, i)
			node.elements = append(node.elements, value)
			i = skipSpace(data, next)
			if data[i] == ',' {
				i = skipSpace(data, i+1)
			}
		}
		node.end = i + 1
	default:
		node.kind = 0
		for i < len(data) && strings.IndexByte(",]} \t\r\n", data[i]) < 0 {
			i++
		}
		node.end = i
	}
	return node, node.end
}

var categoriesField = regexp.MustCompile(`("skills"\s*:\s*\{[^}]*?"categories"\s*:\s*\[)([^\]]*)(\])`)

// useInProject brings the new skills into this project: an update when it already uses the category, otherwise
// after asking whether it should.
func useInProject(p *project.Project, category string) error {
	config := p.Config.Skills
	if config == nil || repoURL(p) == "" {
		return nil
	}
	for _, id := range config.Categories {
		if id == category {
			return Update(p)
		}
	}
	team, ok := openTeam(p, "")
	if ok {
		if catalog, err := team.catalog("origin/HEAD"); err == nil {
			for _, c := range catalog.Categories {
				if c.ID == category && c.Required {
					return Update(p)
				}
			}
		}
	}
	if !ui.Confirm(fmt.Sprintf("Use the %s category in this project?", category), true) {
		ui.Info("Other projects get it by adding %q to \"categories\" in geek.json, then  just skills-update", category)
		return nil
	}
	file := filepath.Join(p.Root, "geek.json")
	data, err := os.ReadFile(file)
	if err != nil {
		return err
	}
	match := categoriesField.FindSubmatchIndex(data)
	if match == nil {
		return ui.Errorf("Couldn't find the skills categories in geek.json; add %q there by hand, then run  just skills-update", category)
	}
	inner := data[match[4]:match[5]]
	var replaced []byte
	if last := bytes.LastIndexByte(inner, '"'); last >= 0 {
		replaced = append(append(append([]byte{}, inner[:last+1]...), ", "+quote(category)...), inner[last+1:]...)
	} else {
		replaced = []byte(quote(category))
	}
	updated := append(append(append([]byte{}, data[:match[4]]...), replaced...), data[match[5]:]...)
	if err := os.WriteFile(file, updated, 0o644); err != nil {
		return err
	}
	config.Categories = append(config.Categories, category)
	return Update(p)
}
