// Package clean deletes build output, and on request installed packages, to get out of a broken build state.
package clean

import (
	"io/fs"
	"os"
	"path/filepath"

	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
	"github.com/webgeeks-pl/fire-starter/geek/internal/ui"
)

var outputs = map[string]bool{
	"dist": true, ".angular": true, "coverage": true, "playwright-report": true, "test-results": true,
	"TestResults": true,
}

var installed = map[string]bool{"node_modules": true, "bin": true, "obj": true}

func Run(p *project.Project, all bool) error {
	var targets []string
	err := filepath.WalkDir(p.Root, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || !entry.IsDir() || path == p.Root {
			return err
		}
		name := entry.Name()
		if name == ".git" {
			return filepath.SkipDir
		}
		if outputs[name] || (all && installed[name]) {
			targets = append(targets, path)
			return filepath.SkipDir
		}
		// node_modules holds packages' own dist/ folders, which must stay.
		if name == "node_modules" {
			return filepath.SkipDir
		}
		return nil
	})
	if err != nil {
		return err
	}
	for _, target := range targets {
		if err := os.RemoveAll(target); err != nil {
			return err
		}
		relative, _ := filepath.Rel(p.Root, target)
		ui.Info(ui.Dim("  deleted ") + relative)
	}
	if len(targets) == 0 {
		ui.Info("Already clean.")
	} else if all {
		ui.Ok("Clean. Run  just install  before building again.")
	} else {
		ui.Ok("Clean.")
	}
	return nil
}
