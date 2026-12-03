// Package hook implements the Claude Code hooks a project registers in .claude/settings.json.
package hook

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strings"

	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
)

type input struct {
	SessionID string `json:"session_id"`
	ToolName  string `json:"tool_name"`
	ToolInput struct {
		FilePath string `json:"file_path"`
		Command  string `json:"command"`
	} `json:"tool_input"`
}

type decision struct {
	HookSpecificOutput struct {
		HookEventName            string `json:"hookEventName"`
		PermissionDecision       string `json:"permissionDecision,omitempty"`
		PermissionDecisionReason string `json:"permissionDecisionReason,omitempty"`
		AdditionalContext        string `json:"additionalContext,omitempty"`
	} `json:"hookSpecificOutput"`
}

func read(r io.Reader) (input, error) {
	var in input
	err := json.NewDecoder(r).Decode(&in)
	return in, err
}

func emit(w io.Writer, event, permission, reason, context string) {
	var d decision
	d.HookSpecificOutput.HookEventName = event
	d.HookSpecificOutput.PermissionDecision = permission
	d.HookSpecificOutput.PermissionDecisionReason = reason
	d.HookSpecificOutput.AdditionalContext = context
	encoder := json.NewEncoder(w)
	encoder.SetEscapeHTML(false)
	_ = encoder.Encode(d)
}

// Guard runs before a tool call. A hook must never break the session, so unreadable input lets the call through.
func Guard(p *project.Project, r io.Reader, w io.Writer) error {
	in, err := read(r)
	if err != nil {
		return nil
	}
	switch in.ToolName {
	case "Edit", "Write", "MultiEdit":
		if reason := generatedFile(p, in.ToolInput.FilePath); reason != "" {
			emit(w, "PreToolUse", "deny", reason, "")
		}
	case "Bash":
		if permission, reason := checkCommand(in.ToolInput.Command); permission != "" {
			emit(w, "PreToolUse", permission, reason, "")
		}
	}
	return nil
}

func relative(p *project.Project, path string) string {
	if rel, err := filepath.Rel(p.Root, path); err == nil && !strings.HasPrefix(rel, "..") {
		return filepath.ToSlash(rel)
	}
	return filepath.ToSlash(path)
}

func generatedFile(p *project.Project, path string) string {
	rel := relative(p, path)
	switch {
	case strings.HasSuffix(rel, "libs/api-client/openapi.json"), strings.HasSuffix(rel, "libs/api-client/src/schema.ts"):
		return "This file is generated from the C# API. Change the C# DTOs or endpoints and build the API instead " +
			"(just contract); the TypeScript types follow."
	case strings.Contains(rel, "/Migrations/") && (strings.HasSuffix(rel, ".Designer.cs") || strings.HasSuffix(rel, "ModelSnapshot.cs")):
		return "EF Core generates this file. Change the entities and add a migration (the ef-migration skill) instead."
	}
	return ""
}

var (
	separators = regexp.MustCompile(`&&|\|\||;|\||\n`)
	envPrefix  = regexp.MustCompile(`^(\w+=\S*\s+)+`)
	coAuthor   = regexp.MustCompile(`(?i)co-authored-by:`)
)

type rule struct {
	pattern *regexp.Regexp
	reason  string
}

// Recoverable but costly mistakes: the user confirms each one instead of Claude running it silently.
var askRules = []rule{
	{regexp.MustCompile(`^rm\s`), "deletes files"},
	{regexp.MustCompile(`^git\s+rm\s`), "deletes files from git and disk"},
	{regexp.MustCompile(`^git\s+clean\b`), "deletes untracked files, which git can't bring back"},
	{regexp.MustCompile(`^git\s+(restore|checkout)(\s.*)?\s--(\s|$)|^git\s+(restore|checkout)\s+\.$|^git\s+restore\s+[^-]`), "throws away uncommitted changes"},
	{regexp.MustCompile(`^git\s+reset\s.*--hard`), "throws away uncommitted changes"},
	{regexp.MustCompile(`^git\s+branch\s.*-D\b`), "deletes a branch even if it isn't merged"},
	{regexp.MustCompile(`^git\s+stash\s+(drop|clear)\b`), "deletes stashed changes"},
	{regexp.MustCompile(`^git\s+push\s.*(--force|\s-f\b|--force-with-lease)`), "rewrites shared history"},
	{regexp.MustCompile(`^just\s+db-reset\b`), "deletes all local database data"},
	{regexp.MustCompile(`^docker\s+compose\s+down\s.*(-v\b|--volumes)`), "deletes the database volumes"},
	{regexp.MustCompile(`^find\s.*(\s-delete\b|-exec\s+rm\b)`), "deletes every file it finds"},
}

func checkCommand(command string) (string, string) {
	if regexp.MustCompile(`^\s*git\s+(commit|push|merge)\b`).MatchString(command) || strings.Contains(command, "git commit") {
		if strings.Contains(command, "--no-verify") || regexp.MustCompile(`git\s+commit\s.*\s-n\b`).MatchString(command) {
			return "deny", "Don't skip the git hooks. Fix what they report, or ask the user."
		}
		if coAuthor.MatchString(command) {
			return "deny", "This repository doesn't allow Co-authored-by lines in commit messages (the commit-msg hook rejects them). Remove it."
		}
	}
	for _, segment := range separators.Split(command, -1) {
		segment = strings.TrimSpace(segment)
		segment = strings.TrimPrefix(segment, "sudo ")
		segment = envPrefix.ReplaceAllString(segment, "")
		for _, r := range askRules {
			if r.pattern.MatchString(segment) {
				return "ask", "This command " + r.reason + ": `" + segment + "`"
			}
		}
	}
	return "", ""
}

var entityExclusions = regexp.MustCompile(`/(Common|Migrations|Properties)/|(Dtos?|Mapper|Service|Controller|Endpoints|Validators)\.cs$`)

// AfterEdit formats the edited file, so formatting never costs a turn, and nudges towards a migration once per
// session after the first entity change.
func AfterEdit(p *project.Project, r io.Reader, w io.Writer) error {
	in, err := read(r)
	if err != nil || in.ToolInput.FilePath == "" {
		return nil
	}
	path := in.ToolInput.FilePath
	rel := relative(p, path)
	if _, err := os.Stat(path); err != nil || generatedFile(p, path) != "" {
		return nil
	}
	switch ext := filepath.Ext(path); {
	case ext == ".cs":
		if !strings.Contains(rel, "/Migrations/") {
			_ = exec.Command("dotnet", "format", "whitespace", filepath.Dir(path), "--folder", "--include", path).Run()
		}
	case strings.Contains(".ts .mjs .js .json .html .css .scss .md .yaml .yml", ext) && p.Exists("node_modules"):
		command := p.Exec("prettier", "--write", "--ignore-unknown", "--log-level", "silent", path)
		cmd := exec.Command(command[0], command[1:]...)
		cmd.Dir = p.Root
		_ = cmd.Run()
	}

	isEntity := strings.HasSuffix(rel, "/AppDbContext.cs") ||
		(regexp.MustCompile(`/src/[^/]+/[^/]+/[^/]+\.cs$`).MatchString(rel) && !entityExclusions.MatchString(rel))
	if isEntity && firstTimeThisSession(in.SessionID) {
		emit(w, "PostToolUse", "", "", "If this changed the database model, add a migration with the ef-migration skill "+
			"(just migration-add <Name>) once the model edits are done.")
	}
	return nil
}

func firstTimeThisSession(session string) bool {
	sum := sha256.Sum256([]byte(session))
	marker := filepath.Join(os.TempDir(), "geek-migration-nudge-"+hex.EncodeToString(sum[:8]))
	file, err := os.OpenFile(marker, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		return false
	}
	file.Close()
	return true
}
