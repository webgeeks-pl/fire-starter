package skills

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestParseSource(t *testing.T) {
	for _, tc := range []struct{ arg, repo, ref, sub string }{
		{"greensock/gsap-skills", "https://github.com/greensock/gsap-skills.git", "", ""},
		{"MengTo/Skills/agent-skills/web-design", "https://github.com/MengTo/Skills.git", "", "agent-skills/web-design"},
		{"https://github.com/blader/humanizer", "https://github.com/blader/humanizer.git", "", ""},
		{"https://github.com/blader/humanizer.git", "https://github.com/blader/humanizer.git", "", ""},
		{"https://github.com/getsentry/skills/tree/main/skills/gha-security-review", "https://github.com/getsentry/skills.git", "main", "skills/gha-security-review"},
		{"git@gitlab.com:team/skills.git", "git@gitlab.com:team/skills.git", "", ""},
		{"file:///tmp/vendor", "file:///tmp/vendor", "", ""},
	} {
		repo, ref, sub := parseSource(tc.arg)
		if repo != tc.repo || ref != tc.ref || sub != tc.sub {
			t.Errorf("parseSource(%q) = %q, %q, %q", tc.arg, repo, ref, sub)
		}
	}
}

func TestCompactNamesAFolderOnlyWhenAllOfItWasChosen(t *testing.T) {
	all := []candidate{{dir: "skills/a"}, {dir: "skills/b"}, {dir: "other/c"}, {dir: "."}}
	if got := compact(all[:2], all); !reflect.DeepEqual(got, []string{"skills"}) {
		t.Errorf("all of skills/: %v", got)
	}
	if got := compact(all[:1], all); !reflect.DeepEqual(got, []string{"skills/a"}) {
		t.Errorf("one of skills/: %v", got)
	}
	if got := compact(all[2:], all); !reflect.DeepEqual(got, []string{"other/c", "."}) {
		t.Errorf("a lone skill and the root: %v", got)
	}
}

const sampleCatalog = `{
	"categories": [
		{
			"id": "common",
			"label": "Everyday work",
			"required": true,
			"sources": [{ "paths": ["skills/common"] }]
		},
		{
			"id": "web",
			"label": "Web",
			"future": { "kept": true },
			"sources": [
				{
					"repo": "https://github.com/GoogleChrome/modern-web-guidance.git",
					"commit": "9eb7c2884b645e85d6da1731fcaa96f5146f01a6",
					"paths": ["skills/modern-web-guidance"]
				}
			]
		}
	]
}
`

func TestInsertSourceKeepsTheFileAsItWas(t *testing.T) {
	source := Source{Repo: "https://github.com/x/y.git", Commit: strings.Repeat("a", 40), Paths: []string{"skills"}}
	got, err := insertSource([]byte(sampleCatalog), "common", "", source)
	if err != nil {
		t.Fatal(err)
	}
	want := strings.Replace(sampleCatalog, `"sources": [{ "paths": ["skills/common"] }]`, `"sources": [
				{ "paths": ["skills/common"] },
				{
					"repo": "https://github.com/x/y.git",
					"commit": "`+source.Commit+`",
					"paths": ["skills"]
				}
			]`, 1)
	if string(got) != want {
		t.Errorf("into an inline list:\n%s\nwant:\n%s", got, want)
	}

	long := Source{Repo: "https://github.com/x/y.git", Commit: source.Commit, Paths: []string{
		"agent-skills/web-design/build-awwwards-quality-sites", "agent-skills/web-design/cinematic-scroll-storytelling"}}
	got, err = insertSource([]byte(sampleCatalog), "new", "Something new & useful", long)
	if err != nil {
		t.Fatal(err)
	}
	want = strings.Replace(sampleCatalog, "\t\t}\n\t]\n}", `		},
		{
			"id": "new",
			"label": "Something new & useful",
			"sources": [
				{
					"repo": "https://github.com/x/y.git",
					"commit": "`+source.Commit+`",
					"paths": [
						"agent-skills/web-design/build-awwwards-quality-sites",
						"agent-skills/web-design/cinematic-scroll-storytelling"
					]
				}
			]
		}
	]
}`, 1)
	if string(got) != want {
		t.Errorf("a new category:\n%s\nwant:\n%s", got, want)
	}
}

func TestAddPinsPushesAndInstalls(t *testing.T) {
	p, team := fixture(t)
	vendor := filepath.Join(filepath.Dir(team), "vendor")
	write(t, filepath.Join(vendor, "extra/scroll/SKILL.md"), "---\nname: scroll-story\ndescription: x\n---\n")
	write(t, filepath.Join(vendor, "extra/clash/SKILL.md"), "---\nname: commit\ndescription: x\n---\n")
	vendorCommit := commitAll(t, vendor)

	// A remote that takes pushes, like GitHub; the fixture's team-skills has a checked-out branch.
	bare := filepath.Join(filepath.Dir(team), "team.git")
	git(t, filepath.Dir(team), "clone", "-q", "--bare", team, bare)
	t.Setenv("GEEK_SKILLS_REPO", bare)
	t.Setenv("GIT_AUTHOR_NAME", "t")
	t.Setenv("GIT_AUTHOR_EMAIL", "t@example.invalid")
	t.Setenv("GIT_COMMITTER_NAME", "t")
	t.Setenv("GIT_COMMITTER_EMAIL", "t@example.invalid")
	repo := "file://" + filepath.ToSlash(vendor)

	err := Add(p, AddOptions{Source: repo, Skills: []string{"commit"}, Category: "story", Label: "Story", Yes: true})
	if err == nil || !strings.Contains(err.Error(), `already has a skill called "commit"`) {
		t.Fatalf("expected a name clash, got %v", err)
	}
	err = Add(p, AddOptions{Source: repo, Skills: []string{"gsap-core"}, Category: "story", Label: "Story", Yes: true})
	if err == nil || !strings.Contains(err.Error(), "already in the motion category") {
		t.Fatalf("expected an already-pinned refusal, got %v", err)
	}

	if err := Add(p, AddOptions{Source: repo, Skills: []string{"scroll-story"}, Category: "story", Label: "Story", Yes: true}); err != nil {
		t.Fatal(err)
	}
	var catalog Catalog
	if err := json.Unmarshal([]byte(git(t, bare, "show", "HEAD:catalog.json")), &catalog); err != nil {
		t.Fatal(err)
	}
	last := catalog.Categories[len(catalog.Categories)-1]
	want := Category{ID: "story", Label: "Story", Sources: []Source{{Repo: repo, Commit: vendorCommit, Paths: []string{"extra/scroll"}}}}
	if !reflect.DeepEqual(last, want) {
		t.Errorf("catalog got %+v, want %+v", last, want)
	}
	pushed := git(t, bare, "rev-parse", "HEAD")
	geekJSON := readFile(t, filepath.Join(p.Root, "geek.json"))
	if !strings.Contains(geekJSON, `"categories": ["story"]`) || !strings.Contains(geekJSON, pushed) {
		t.Errorf("the project should use the new category at the pushed commit:\n%s", geekJSON)
	}
	if _, err := os.Stat(filepath.Join(p.Root, ".claude/skills/scroll-story/SKILL.md")); err != nil {
		t.Error("the new skill should be installed")
	}
}
