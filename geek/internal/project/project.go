// Package project finds the repository geek runs in and reads its geek.json.
package project

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
)

type Target struct {
	Type    string `json:"type"`
	Project string `json:"project,omitempty"`
	Path    string `json:"path,omitempty"`
	Example string `json:"example,omitempty"`
}

type Secrets struct {
	Repo         string            `json:"repo,omitempty"`
	Environments []string          `json:"environments,omitempty"`
	Targets      map[string]Target `json:"targets"`
}

type DevStep struct {
	Name        string `json:"name"`
	Run         string `json:"run"`
	Cwd         string `json:"cwd,omitempty"`
	Ready       string `json:"ready,omitempty"`
	KeepRunning bool   `json:"keepRunning,omitempty"`
	// Run when geek dev ends, for a step that starts things in the background: Ctrl+C stops those too.
	Stop string `json:"stop,omitempty"`
}

// Skills names the agent skills the project uses. Their files aren't committed: geek copies them from team-skills.
type Skills struct {
	Repo string `json:"repo,omitempty"`
	// The team-skills commit the project was set up with, so a later change there reaches it only through an update.
	Commit     string   `json:"commit"`
	Categories []string `json:"categories"`
	// Values for the placeholders in the team's own skills, like the API's folder.
	Vars map[string]string `json:"vars,omitempty"`
}

type Config struct {
	Version  string   `json:"version"`
	Release  string   `json:"release"`
	Project  string   `json:"project"`
	Branches []string `json:"branches,omitempty"`
	// The JavaScript package manager; projects made before the choice existed use pnpm.
	PackageManager string    `json:"packageManager,omitempty"`
	Secrets        Secrets   `json:"secrets"`
	Dev            []DevStep `json:"dev"`
	Skills         *Skills   `json:"skills,omitempty"`
}

type Project struct {
	Root   string
	Config Config
}

// PackageManager is the JavaScript package manager the project uses: pnpm, npm, yarn or bun.
func (p *Project) PackageManager() string {
	if p.Config.PackageManager == "" {
		return "pnpm"
	}
	return p.Config.PackageManager
}

// Exec is the command that runs an installed JavaScript tool, like prettier, with the project's package manager.
func (p *Project) Exec(tool string, args ...string) []string {
	var prefix []string
	switch p.PackageManager() {
	case "npm":
		// --no: fail rather than download a tool that should have been installed.
		prefix = []string{"npm", "exec", "--no", "--"}
	case "yarn":
		prefix = []string{"yarn", "exec"}
	case "bun":
		prefix = []string{"bun", "run"}
	default:
		prefix = []string{"pnpm", "exec"}
	}
	return append(append(prefix, tool), args...)
}

var ErrNotFound = errors.New("no geek.json here or in any parent folder; run geek inside a project")

// Load finds the project from GEEK_ROOT (set by the ./geek launcher) or by walking up from the current folder,
// so geek works from any subfolder.
func Load() (*Project, error) {
	root := os.Getenv("GEEK_ROOT")
	if root == "" {
		dir, err := os.Getwd()
		if err != nil {
			return nil, err
		}
		for {
			if _, err := os.Stat(filepath.Join(dir, "geek.json")); err == nil {
				root = dir
				break
			}
			parent := filepath.Dir(dir)
			if parent == dir {
				return nil, ErrNotFound
			}
			dir = parent
		}
	}
	data, err := os.ReadFile(filepath.Join(root, "geek.json"))
	if err != nil {
		return nil, err
	}
	var config Config
	if err := json.Unmarshal(data, &config); err != nil {
		return nil, fmt.Errorf("geek.json: %w", err)
	}
	if len(config.Branches) == 0 {
		config.Branches = []string{"dev", "staging", "production"}
	}
	return &Project{Root: root, Config: config}, nil
}

func (p *Project) Path(parts ...string) string {
	return filepath.Join(append([]string{p.Root}, parts...)...)
}

func (p *Project) Exists(parts ...string) bool {
	_, err := os.Stat(p.Path(parts...))
	return err == nil
}
