// Package doctor checks everything a project needs to run and says how to fix what's missing.
package doctor

import (
	"encoding/json"
	"fmt"
	"os"
	"regexp"
	"strconv"
	"strings"

	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
	"github.com/webgeeks-pl/fire-starter/geek/internal/run"
	"github.com/webgeeks-pl/fire-starter/geek/internal/secrets"
	"github.com/webgeeks-pl/fire-starter/geek/internal/skills"
	"github.com/webgeeks-pl/fire-starter/geek/internal/ui"
	"github.com/webgeeks-pl/fire-starter/geek/internal/vault"
)

type result struct {
	ok      bool
	warning bool
	name    string
	fix     string
}

func Run(p *project.Project) error {
	var results []result
	add := func(ok bool, name, fix string) { results = append(results, result{ok: ok, name: name, fix: fix}) }
	warn := func(name, fix string) { results = append(results, result{warning: true, name: name, fix: fix}) }

	hasJS := p.Exists("package.json")
	hasDotnet := p.Exists("global.json")
	hasCompose := p.Exists("compose.yaml")

	add(run.Exists("git"), "git", "Install git: https://git-scm.com")
	checkVersion(add, "just", []string{"--version"}, 1, 44, "Install just 1.44+: https://just.systems (or ./geek secrets setup)")
	if hasJS {
		checkVersion(add, "node", []string{"--version"}, 24, 15, "Install Node 24.15+: https://nodejs.org")
		switch pm := p.PackageManager(); pm {
		case "npm":
			// Comes with Node.
		case "bun":
			add(run.Exists("bun"), "bun", "Install Bun: https://bun.sh")
		default:
			add(run.Exists(pm), pm, "Run once:  corepack enable")
		}
		add(p.Exists("node_modules"), "JS packages installed", "just install")
	}
	if hasDotnet {
		checkDotnet(p, add)
	}
	if hasCompose {
		_, err := run.Output(p.Root, "docker", "info")
		add(err == nil, "Docker running", "Start Docker Desktop, or:  sudo systemctl start docker")
	}
	if p.Exists(".githooks") {
		hooksPath, _ := run.Output(p.Root, "git", "config", "core.hooksPath")
		add(hooksPath == ".githooks", "Git hooks enabled", "just install  (or: git config core.hooksPath .githooks)")
	}

	key, err := vault.LoadKey()
	add(err == nil && key != nil, "Secrets key on this machine", "./geek secrets setup")
	if err == nil && key != nil {
		switch member, known := secrets.IsMember(p, key); {
		case !known:
			warn("Couldn't tell if you're a member of team-secrets", "just secrets-sync  fetches it")
		default:
			add(member, "Member of team-secrets", "./geek secrets setup  prints the line to send a teammate")
		}
	}
	for name, target := range p.Config.Secrets.Targets {
		if target.Path != "" {
			add(p.Exists(target.Path), "Secrets synced for "+name+" ("+target.Path+")", "just secrets-sync")
		}
	}

	if p.Config.Skills != nil {
		ok, why := skills.Synced(p)
		name := "Agent skills synced"
		if !ok {
			name += " (" + why + ")"
		}
		add(ok, name, "just skills-sync")
	}

	if hasCompose {
		out, err := run.Output(p.Root, "docker", "compose", "ps", "--format", "{{.Service}} {{.Health}}")
		switch {
		case err != nil:
		case strings.TrimSpace(out) == "":
			warn("Docker services aren't running", "just dev  starts them")
		case strings.Contains(out, "unhealthy"):
			add(false, "Docker services healthy", "docker compose ps  shows which one isn't; docker compose logs <it>  says why")
		default:
			add(true, "Docker services running", "")
		}
	}

	failed := 0
	for _, r := range results {
		switch {
		case r.ok:
			ui.Info("%s %s", ui.Green("✓"), r.name)
		case r.warning:
			ui.Info("%s %s  %s", ui.Yellow("!"), r.name, ui.Dim("→ "+r.fix))
		default:
			failed++
			ui.Info("%s %s  %s", ui.Red("✗"), r.name, ui.Cyan("→ "+r.fix))
		}
	}
	if failed > 0 {
		return ui.Errorf("\n%d problem(s). Fix them top to bottom: later ones often depend on earlier ones.", failed)
	}
	ui.Info("\nAll good.")
	return nil
}

var versionPattern = regexp.MustCompile(`(\d+)\.(\d+)`)

func checkVersion(add func(bool, string, string), tool string, args []string, major, minor int, fix string) {
	out, err := run.Output("", tool, args...)
	name := fmt.Sprintf("%s %d.%d+", tool, major, minor)
	if err != nil {
		add(false, name, fix)
		return
	}
	match := versionPattern.FindStringSubmatch(out)
	if match == nil {
		add(false, name, fix)
		return
	}
	gotMajor, _ := strconv.Atoi(match[1])
	gotMinor, _ := strconv.Atoi(match[2])
	ok := gotMajor > major || (gotMajor == major && gotMinor >= minor)
	add(ok, fmt.Sprintf("%s (found %s.%s)", name, match[1], match[2]), fix)
}

func checkDotnet(p *project.Project, add func(bool, string, string)) {
	var global struct {
		SDK struct {
			Version string `json:"version"`
		} `json:"sdk"`
	}
	data, _ := os.ReadFile(p.Path("global.json"))
	_ = json.Unmarshal(data, &global)
	want := strings.Split(global.SDK.Version, ".")[0]
	sdks, err := run.Output(p.Root, "dotnet", "--list-sdks")
	found := false
	for _, line := range strings.Split(sdks, "\n") {
		if strings.HasPrefix(line, want+".") {
			found = true
		}
	}
	add(err == nil && found, ".NET "+want+" SDK", "Install it: https://dotnet.microsoft.com/download")
	if p.Exists(".config", "dotnet-tools.json") {
		_, err := run.Output(p.Root, "dotnet", "ef", "--version")
		add(err == nil, "dotnet-ef tool restored", "dotnet tool restore")
	}
}
