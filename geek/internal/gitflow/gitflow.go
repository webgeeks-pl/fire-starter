// Package gitflow implements the branch workflow: squash merges into dev, pull requests, and promotions.
package gitflow

import (
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
	"github.com/webgeeks-pl/fire-starter/geek/internal/run"
	"github.com/webgeeks-pl/fire-starter/geek/internal/ui"
)

func git(p *project.Project, args ...string) (string, error) {
	return run.Output(p.Root, "git", args...)
}

func requireClean(p *project.Project) error {
	status, err := git(p, "status", "--porcelain")
	if err != nil {
		return err
	}
	if status != "" {
		return ui.Errorf("You have uncommitted changes. Commit or stash them first.")
	}
	return nil
}

func currentBranch(p *project.Project) string {
	branch, _ := git(p, "branch", "--show-current")
	return branch
}

func hasUpstream(p *project.Project) bool {
	_, err := git(p, "rev-parse", "--abbrev-ref", "@{upstream}")
	return err == nil
}

// Merge squashes a feature branch into one commit on dev, so dev's history reads as one entry per change.
func Merge(p *project.Project, branch string) error {
	dev := p.Config.Branches[0]
	if branch == "" || slices.Contains(p.Config.Branches, branch) {
		return ui.Errorf("Usage: just merge <feature-branch>  (not %s: promote those with just promote)", strings.Join(p.Config.Branches, ", "))
	}
	if _, err := git(p, "rev-parse", "--verify", "-q", branch); err != nil {
		return ui.Errorf("There's no branch called %s.", branch)
	}
	if err := requireClean(p); err != nil {
		return err
	}
	if currentBranch(p) != dev {
		if out, err := git(p, "switch", dev); err != nil {
			return ui.Errorf("Couldn't switch to %s:\n%s", dev, out)
		}
	}
	if hasUpstream(p) {
		if out, err := git(p, "pull", "--ff-only"); err != nil {
			return ui.Errorf("Couldn't update %s from GitHub:\n%s", dev, out)
		}
	}
	if out, err := git(p, "merge", "--squash", branch); err != nil {
		return ui.Errorf("The merge has conflicts:\n%s\n\nResolve them, then  git add  the files and  git commit.", out)
	}
	if _, err := git(p, "diff", "--cached", "--quiet"); err == nil {
		return ui.Errorf("%s has nothing that %s doesn't already have.", branch, dev)
	}
	ui.Info("Write the commit message for the whole branch (the editor shows its commits).")
	if err := run.Attached(p.Root, "git", "commit"); err != nil {
		return ui.Errorf("Not committed. The squashed changes are still staged: fix the problem and run  git commit")
	}
	if hasUpstream(p) {
		if err := run.Attached(p.Root, "git", "push"); err != nil {
			return ui.Errorf("Merged locally, but the push failed. Run  git push  when it's fixed.")
		}
	}
	ui.Ok("%s is in %s as one commit.", branch, dev)
	// -D, not -d: after a squash git can't see that the branch is merged.
	if ui.Confirm(fmt.Sprintf("Delete the branch %s?", branch), true) {
		_, _ = git(p, "branch", "-D", branch)
		if _, err := git(p, "ls-remote", "--exit-code", "--heads", "origin", branch); err == nil {
			_, _ = git(p, "push", "origin", "--delete", branch)
		}
	}
	return nil
}

func PR(p *project.Project) error {
	dev := p.Config.Branches[0]
	branch := currentBranch(p)
	if slices.Contains(p.Config.Branches, branch) {
		return ui.Errorf("You're on %s. Pull requests come from a feature branch:  git switch -c feature/<name>", branch)
	}
	if err := requireClean(p); err != nil {
		return err
	}
	if err := run.Attached(p.Root, "git", "push", "-u", "origin", "HEAD"); err != nil {
		return ui.Errorf("Couldn't push %s.", branch)
	}
	if url, err := run.Output(p.Root, "gh", "pr", "view", "--json", "url", "--jq", ".url"); err == nil {
		ui.Ok("Updated the existing pull request: %s", url)
		return nil
	}
	return run.Attached(p.Root, "gh", "pr", "create", "--base", dev, "--fill")
}

// Promote moves one stage forward through a pull request, so CI runs on exactly what's being released, and merges
// with a merge commit: squashing would give the two branches different histories and conflicts on the next promotion.
func Promote(p *project.Project, target string) error {
	branches := p.Config.Branches
	index := slices.Index(branches, target)
	if index < 1 {
		return ui.Errorf("Usage: just promote <%s>", strings.Join(branches[1:], "|"))
	}
	source := branches[index-1]
	title := fmt.Sprintf("chore: promote %s to %s", source, target)

	if out, err := git(p, "fetch", "-q", "origin"); err != nil {
		return ui.Errorf("Couldn't reach GitHub:\n%s", out)
	}
	if ahead, _ := git(p, "rev-list", "--count", "origin/"+target+"..origin/"+source); ahead == "0" {
		ui.Info("%s has nothing new for %s.", source, target)
		return nil
	}

	number, _ := run.Output(p.Root, "gh", "pr", "list", "--base", target, "--head", source, "--json", "number", "--jq", ".[0].number")
	if number == "" {
		out, err := run.Output(p.Root, "gh", "pr", "create", "--base", target, "--head", source, "--title", title,
			"--body", fmt.Sprintf("Everything in %s that isn't in %s yet.", source, target))
		if err != nil {
			return ui.Errorf("Couldn't open the pull request:\n%s", out)
		}
		ui.Ok("Opened %s", out)
		number = out
	}

	ui.Info("Waiting for CI…")
	out, err := waitForChecks(p, number)
	if strings.Contains(out, "no checks reported") {
		// Expected for docs-only changes, which CI skips; otherwise a sign that CI isn't running at all.
		ui.Warn("No CI checks ran for this pull request.")
		if !ui.Confirm("Merge without CI?", false) {
			return ui.Errorf("Not merged. The pull request stays open: %s", number)
		}
	} else if err != nil {
		return ui.Errorf("CI didn't pass, so nothing was merged:\n%s", out)
	}
	if out, err := run.Output(p.Root, "gh", "pr", "merge", number, "--merge"); err != nil {
		return ui.Errorf("Couldn't merge:\n%s", out)
	}
	_, _ = git(p, "fetch", "-q", "origin")
	ui.Ok("%s is promoted to %s.", source, target)
	return nil
}

// waitForChecks gives GitHub time to create the checks: right after a pull request opens there are none yet, which
// would otherwise look the same as CI not running.
func waitForChecks(p *project.Project, number string) (string, error) {
	deadline := time.Now().Add(90 * time.Second)
	for {
		out, err := run.Output(p.Root, "gh", "pr", "checks", number)
		if !strings.Contains(out, "no checks reported") || time.Now().After(deadline) {
			if strings.Contains(out, "no checks reported") {
				return out, err
			}
			return run.Output(p.Root, "gh", "pr", "checks", number, "--watch", "--fail-fast")
		}
		time.Sleep(5 * time.Second)
	}
}
