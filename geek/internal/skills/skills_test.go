package skills

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"

	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
)

func git(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-c", "user.name=t", "-c", "user.email=t@example.invalid", "-c", "commit.gpgsign=false"}, args...)...)
	cmd.Dir = dir
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v: %v\n%s", args, err, out)
	}
	return strings.TrimSpace(string(out))
}

func write(t *testing.T, file, content string) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(file), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(file, []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

func commitAll(t *testing.T, dir string) string {
	t.Helper()
	git(t, dir, "add", "-A")
	git(t, dir, "commit", "-q", "-m", "change")
	return git(t, dir, "rev-parse", "HEAD")
}

// fixture: a third-party repository with a folder of skills and one at its root, and a team-skills that pins it.
func fixture(t *testing.T, categories ...string) (*project.Project, string) {
	t.Helper()
	base := t.TempDir()
	t.Setenv("XDG_CACHE_HOME", filepath.Join(base, "cache"))

	vendor := filepath.Join(base, "vendor")
	git(t, base, "init", "-q", "-b", "main", vendor)
	git(t, vendor, "config", "uploadpack.allowFilter", "true")
	git(t, vendor, "config", "uploadpack.allowAnySHA1InWant", "true")
	write(t, filepath.Join(vendor, "SKILL.md"), "---\nname: root-skill\ndescription: at the root\n---\n")
	write(t, filepath.Join(vendor, "skills/gsap-core/SKILL.md"), "---\nname: gsap-core\ndescription: x\n---\nKeep <%= apiDir %>\n")
	write(t, filepath.Join(vendor, "skills/gsap-core/scripts/run.sh"), "#!/bin/sh\n")
	if err := os.Chmod(filepath.Join(vendor, "skills/gsap-core/scripts/run.sh"), 0o755); err != nil {
		t.Fatal(err)
	}
	write(t, filepath.Join(vendor, "skills/taste/SKILL.md"), "---\nname: \"design-taste\"\ndescription: x\n---\n")
	vendorCommit := commitAll(t, vendor)

	team := filepath.Join(base, "team")
	git(t, base, "init", "-q", "-b", "main", team)
	write(t, filepath.Join(team, "skills/common/commit/SKILL.md"), "---\nname: commit\ndescription: x\n---\nBuild <%= apiDir %> with <%= missing %>.\n")
	write(t, filepath.Join(team, "skills/react/add-react-feature/SKILL.md"), "---\nname: add-react-feature\ndescription: x\n---\n")
	write(t, filepath.Join(team, "catalog.json"), `{"categories": [
		{"id": "common", "label": "Common", "required": true, "sources": [{"paths": ["skills/common"]}]},
		{"id": "react", "label": "React", "for": ["react"], "sources": [{"paths": ["skills/react"]}]},
		{"id": "motion", "label": "Motion", "sources": [{"repo": "file://`+filepath.ToSlash(vendor)+`", "commit": "`+vendorCommit+`", "paths": ["skills", "."]}]},
		{"id": "clash", "label": "Clash", "sources": [{"repo": "file://`+filepath.ToSlash(vendor)+`", "commit": "`+vendorCommit+`", "paths": ["skills/gsap-core"]}]}
	]}`)
	teamCommit := commitAll(t, team)
	t.Setenv("GEEK_SKILLS_REPO", team)

	root := filepath.Join(base, "project")
	write(t, filepath.Join(root, "geek.json"), "{\n\t\"project\": \"demo\",\n\t\"skills\": {\n\t\t\"commit\": \""+teamCommit+"\",\n\t\t\"categories\": []\n\t}\n}\n")
	return &project.Project{Root: root, Config: project.Config{Skills: &project.Skills{
		Commit:     teamCommit,
		Categories: categories,
		Vars:       map[string]string{"apiDir": "apps/api/src/Demo.Api"},
	}}}, team
}

func readFile(t *testing.T, file string) string {
	t.Helper()
	data, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestSyncInstallsForEveryAgent(t *testing.T) {
	p, _ := fixture(t, "react", "motion")
	if err := Sync(p); err != nil {
		t.Fatal(err)
	}
	for _, target := range Targets {
		dir := filepath.Join(p.Root, target)
		for _, name := range []string{"commit", "add-react-feature", "gsap-core", "design-taste", "root-skill"} {
			if _, err := os.Stat(filepath.Join(dir, name, "SKILL.md")); err != nil {
				t.Errorf("%s/%s missing", target, name)
			}
		}
		if got := readFile(t, filepath.Join(dir, "commit/SKILL.md")); !strings.Contains(got, "Build apps/api/src/Demo.Api with .") {
			t.Errorf("team skills should be filled in from geek.json, got %q", got)
		}
		if got := readFile(t, filepath.Join(dir, "gsap-core/SKILL.md")); !strings.Contains(got, "<%= apiDir %>") {
			t.Errorf("third-party skills should be copied as they are, got %q", got)
		}
		if info, err := os.Stat(filepath.Join(dir, "gsap-core/scripts/run.sh")); err != nil || info.Mode().Perm()&0o100 == 0 {
			t.Error("scripts should stay executable")
		}
		if _, err := os.Stat(filepath.Join(dir, "root-skill/skills/gsap-core")); err == nil {
			t.Error("a skill at a repository's root shouldn't carry the repository's other skills along")
		}
		ignore := readFile(t, filepath.Join(dir, ".gitignore"))
		for _, line := range []string{"/.gitignore", "/commit/", "/gsap-core/", "/root-skill/"} {
			if !strings.Contains(ignore, line+"\n") {
				t.Errorf("%s/.gitignore should list %s:\n%s", target, line, ignore)
			}
		}
	}
}

func TestSyncKeepsTheProjectsOwnSkills(t *testing.T) {
	p, _ := fixture(t, "react")
	own := filepath.Join(p.Root, ".claude/skills/deploy-notes/SKILL.md")
	write(t, own, "---\nname: deploy-notes\n---\n")
	if err := Sync(p); err != nil {
		t.Fatal(err)
	}
	p.Config.Skills.Categories = nil
	if err := Sync(p); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(p.Root, ".claude/skills/add-react-feature")); err == nil {
		t.Error("a category taken out of geek.json should be removed")
	}
	if _, err := os.Stat(filepath.Join(p.Root, ".claude/skills/commit")); err != nil {
		t.Error("required categories stay")
	}
	if _, err := os.Stat(own); err != nil {
		t.Error("the project's own skill was deleted")
	}
	if strings.Contains(readFile(t, filepath.Join(p.Root, ".claude/skills/.gitignore")), "deploy-notes") {
		t.Error("the project's own skill should stay committable")
	}
}

func TestSyncRefusesToOverwriteAnOwnSkill(t *testing.T) {
	p, _ := fixture(t)
	write(t, filepath.Join(p.Root, ".agents/skills/commit/SKILL.md"), "mine")
	if err := Sync(p); err == nil || !strings.Contains(err.Error(), "own skill called \"commit\"") {
		t.Fatalf("expected a refusal, got %v", err)
	}
	if readFile(t, filepath.Join(p.Root, ".agents/skills/commit/SKILL.md")) != "mine" {
		t.Error("the project's own skill was overwritten")
	}
}

func TestSyncRefusesTwoSkillsWithOneName(t *testing.T) {
	p, _ := fixture(t, "motion", "clash")
	if err := Sync(p); err == nil || !strings.Contains(err.Error(), `Two skills are called "gsap-core"`) {
		t.Fatalf("expected a name clash, got %v", err)
	}
}

func TestUpdateMovesThePinAndKeepsGeekJSONAsItWas(t *testing.T) {
	p, team := fixture(t)
	old := p.Config.Skills.Commit
	write(t, filepath.Join(team, "skills/common/add-setting/SKILL.md"), "---\nname: add-setting\n---\n")
	latest := commitAll(t, team)
	if err := Update(p); err != nil {
		t.Fatal(err)
	}
	got := readFile(t, filepath.Join(p.Root, "geek.json"))
	want := "{\n\t\"project\": \"demo\",\n\t\"skills\": {\n\t\t\"commit\": \"" + latest + "\",\n\t\t\"categories\": []\n\t}\n}\n"
	if got != want || latest == old {
		t.Errorf("geek.json:\n%s\nwant:\n%s", got, want)
	}
	if _, err := os.Stat(filepath.Join(p.Root, ".claude/skills/add-setting")); err != nil {
		t.Error("the update should install the new skill")
	}
}

func TestSyncWithoutTeamSkillsOnlyWarns(t *testing.T) {
	p, _ := fixture(t)
	t.Setenv("GEEK_SKILLS_REPO", filepath.Join(t.TempDir(), "missing"))
	t.Setenv("XDG_CACHE_HOME", t.TempDir())
	if err := Sync(p); err != nil {
		t.Fatalf("no access to team-skills shouldn't fail an install: %v", err)
	}
}

func TestSyncedTellsWhenGeekJSONMovedOn(t *testing.T) {
	p, _ := fixture(t, "react")
	if ok, _ := Synced(p); ok {
		t.Error("nothing is synced before the first sync")
	}
	if err := Sync(p); err != nil {
		t.Fatal(err)
	}
	if ok, why := Synced(p); !ok {
		t.Errorf("should be synced right after a sync: %s", why)
	}
	p.Config.Skills.Categories = []string{"react", "motion"}
	if ok, _ := Synced(p); ok {
		t.Error("a new category in geek.json should need a sync")
	}
}
