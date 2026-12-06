// geek runs a project's day-to-day tooling: secrets, the dev stack, health checks and the git workflow.
package main

import (
	"errors"
	"flag"
	"fmt"
	"os"
	"strings"
	"time"

	"github.com/webgeeks-pl/fire-starter/geek/internal/check"
	"github.com/webgeeks-pl/fire-starter/geek/internal/clean"
	"github.com/webgeeks-pl/fire-starter/geek/internal/dev"
	"github.com/webgeeks-pl/fire-starter/geek/internal/doctor"
	"github.com/webgeeks-pl/fire-starter/geek/internal/gitflow"
	"github.com/webgeeks-pl/fire-starter/geek/internal/hook"
	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
	"github.com/webgeeks-pl/fire-starter/geek/internal/secrets"
	"github.com/webgeeks-pl/fire-starter/geek/internal/skills"
	"github.com/webgeeks-pl/fire-starter/geek/internal/ui"
)

// Set by GoReleaser.
var version = "dev"

const usage = `geek: a project's everyday tooling. Usually run through just; see  just --list

  geek dev                          start everything in geek.json; Ctrl+C stops it
  geek doctor                       check prerequisites and say how to fix what's missing
  geek wait <url> [--timeout 60s]   wait until a URL answers
  geek clean [--all]                delete build output (--all: also packages and bin/obj)

  geek secrets setup                first time on a machine: create your key, ask for access
  geek secrets sync [--env dev]     write the secrets where each app reads them
  geek secrets edit <app> [--env dev]
  geek secrets push <env>           copy staging or production secrets to the GitHub environment
  geek secrets members [list | add <name> <key> | remove <name>]
  geek secrets init [--seed file]   set up a new project in team-secrets

  geek skills sync                  copy the project's agent skills from team-skills (geek.json lists them)
  geek skills update                move to team-skills' latest commit, then sync
  geek skills list                  show the categories, marking the ones in use
  geek skills add <owner/repo[/path]> [--skill name] [--category id] [--label text] [--ref commit] [--yes]
                                    pin a third-party repository's skills in team-skills and push it

  geek git merge <branch> | pr | promote <branch>
  geek check migration-name <Name>
  geek claude-hook guard | after-edit
  geek version
`

func main() {
	if err := run(os.Args[1:]); err != nil {
		var userError *ui.Error
		if errors.As(err, &userError) {
			fmt.Fprintln(os.Stderr, ui.Red(userError.Message))
		} else {
			fmt.Fprintln(os.Stderr, ui.Red("geek: "+err.Error()))
		}
		os.Exit(1)
	}
}

func run(args []string) error {
	if len(args) == 0 || args[0] == "help" || args[0] == "-h" || args[0] == "--help" {
		fmt.Print(usage)
		return nil
	}
	command, rest := args[0], args[1:]
	switch command {
	case "version", "--version":
		fmt.Println("geek", version)
		return nil
	case "wait":
		flags := flag.NewFlagSet("wait", flag.ContinueOnError)
		timeout := flags.Duration("timeout", 60*time.Second, "how long to wait")
		url, err := parseWithArg(flags, rest, "geek wait <url> [--timeout 60s]")
		if err != nil {
			return err
		}
		return dev.Wait(url, *timeout)
	case "check":
		if len(rest) == 2 && rest[0] == "migration-name" {
			return check.MigrationName(rest[1])
		}
		return ui.Errorf("Usage: geek check migration-name <Name>")
	}

	p, err := project.Load()
	if err != nil {
		return err
	}
	switch command {
	case "dev":
		return dev.Run(p)
	case "doctor":
		return doctor.Run(p)
	case "clean":
		flags := flag.NewFlagSet("clean", flag.ContinueOnError)
		all := flags.Bool("all", false, "also delete installed packages and bin/obj")
		if err := flags.Parse(rest); err != nil {
			return err
		}
		return clean.Run(p, *all)
	case "secrets":
		return secretsCommand(p, rest)
	case "skills":
		switch {
		case len(rest) == 1 && rest[0] == "sync":
			return skills.Sync(p)
		case len(rest) == 1 && rest[0] == "update":
			return skills.Update(p)
		case len(rest) == 1 && rest[0] == "list":
			return skills.List(p)
		case len(rest) > 0 && rest[0] == "add":
			return skillsAdd(p, rest[1:])
		}
		return ui.Errorf("Usage: geek skills sync | update | list | add <owner/repo>")
	case "git":
		return gitCommand(p, rest)
	case "claude-hook":
		if len(rest) == 1 && rest[0] == "guard" {
			return hook.Guard(p, os.Stdin, os.Stdout)
		}
		if len(rest) == 1 && rest[0] == "after-edit" {
			return hook.AfterEdit(p, os.Stdin, os.Stdout)
		}
		return ui.Errorf("Usage: geek claude-hook guard | after-edit")
	}
	return ui.Errorf("Unknown command %q. Run  geek help", command)
}

func secretsCommand(p *project.Project, args []string) error {
	if len(args) == 0 {
		return ui.Errorf("Usage: geek secrets setup | sync | edit <app> | push <env> | members | init")
	}
	flags := flag.NewFlagSet("secrets", flag.ContinueOnError)
	env := flags.String("env", "dev", "environment")
	seed := flags.String("seed", "", "JSON file with first secrets per app")
	switch args[0] {
	case "setup":
		return secrets.Setup(p)
	case "sync":
		if err := flags.Parse(args[1:]); err != nil {
			return err
		}
		return secrets.Sync(p, *env)
	case "edit":
		app, err := parseWithArg(flags, args[1:], "geek secrets edit <app> [--env dev]")
		if err != nil {
			return err
		}
		return secrets.Edit(p, app, *env)
	case "push":
		if len(args) != 2 {
			return ui.Errorf("Usage: geek secrets push <staging | production>")
		}
		return secrets.Push(p, args[1])
	case "members":
		return secrets.Members(p, args[1:])
	case "init":
		if err := flags.Parse(args[1:]); err != nil {
			return err
		}
		return secrets.Init(p, *seed)
	}
	return ui.Errorf("Unknown command  geek secrets %s", args[0])
}

func gitCommand(p *project.Project, args []string) error {
	switch {
	case len(args) == 2 && args[0] == "merge":
		return gitflow.Merge(p, args[1])
	case len(args) == 1 && args[0] == "pr":
		return gitflow.PR(p)
	case len(args) == 2 && args[0] == "promote":
		return gitflow.Promote(p, args[1])
	}
	return ui.Errorf("Usage: geek git merge <branch> | pr | promote <branch>")
}

// parseWithArg accepts the one positional argument before or after the flags, as people type both.
func skillsAdd(p *project.Project, args []string) error {
	flags := flag.NewFlagSet("skills add", flag.ContinueOnError)
	var options skills.AddOptions
	var names listFlag
	flags.Var(&names, "skill", "a skill to add, by name; repeat or separate with commas (default: ask, or all)")
	flags.StringVar(&options.Category, "category", "", "the catalog category to add to")
	flags.StringVar(&options.Label, "label", "", "what the starter calls a new category")
	flags.StringVar(&options.Ref, "ref", "", "branch, tag or full commit to pin (default: the latest)")
	flags.BoolVar(&options.Yes, "yes", false, "pin without asking, after reading the skills")
	source, err := parseWithArg(flags, args, "geek skills add <owner/repo[/path]> [--skill name] [--category id] [--label text] [--ref commit] [--yes]")
	if err != nil {
		return err
	}
	options.Source = source
	options.Skills = names
	return skills.Add(p, options)
}

type listFlag []string

func (l *listFlag) String() string { return strings.Join(*l, ",") }
func (l *listFlag) Set(value string) error {
	for _, part := range strings.Split(value, ",") {
		if part = strings.TrimSpace(part); part != "" {
			*l = append(*l, part)
		}
	}
	return nil
}

func parseWithArg(flags *flag.FlagSet, args []string, usage string) (string, error) {
	var positional []string
	for len(args) > 0 {
		if err := flags.Parse(args); err != nil {
			return "", err
		}
		if flags.NArg() == 0 {
			break
		}
		positional = append(positional, flags.Arg(0))
		args = flags.Args()[1:]
	}
	if len(positional) != 1 {
		return "", ui.Errorf("Usage: %s", usage)
	}
	return positional[0], nil
}
