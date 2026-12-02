package hook

import "testing"

func TestCheckCommand(t *testing.T) {
	cases := map[string]string{
		"ls -la":                             "",
		"git status":                         "",
		"rm -rf dist":                        "ask",
		"cd web && rm foo.ts":                "ask",
		"FOO=1 rm x":                         "ask",
		"git clean -fd":                      "ask",
		"git checkout -- src/app.ts":         "ask",
		"git checkout -b feature/x":          "",
		"git restore src/app.ts":             "ask",
		"git restore --staged src/app.ts":    "",
		"git reset --hard HEAD~1":            "ask",
		"git reset HEAD~1":                   "",
		"git branch -D old":                  "ask",
		"git branch -d old":                  "",
		"git push --force origin dev":        "ask",
		"git push origin dev":                "",
		"git stash drop":                     "ask",
		"just db-reset":                      "ask",
		"docker compose down -v":             "ask",
		"docker compose down":                "",
		"find . -name '*.tmp' -delete":       "ask",
		`find . -name x -exec rm {} ;`:       "ask",
		"find . -name '*.ts'":                "",
		"git commit --no-verify -m 'fix: x'": "deny",
		"git commit -m 'fix: x\n\nCo-authored-by: A <a@b.c>'": "deny",
		"git commit -m 'fix: x'":                              "",
		"npm run format":                                      "",
	}
	for command, want := range cases {
		if got, _ := checkCommand(command); got != want {
			t.Errorf("%q: got %q, want %q", command, got, want)
		}
	}
}
