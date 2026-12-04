package secrets

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"

	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
	"github.com/webgeeks-pl/fire-starter/geek/internal/run"
	"github.com/webgeeks-pl/fire-starter/geek/internal/ui"
	"github.com/webgeeks-pl/fire-starter/geek/internal/vault"
)

func Setup(p *project.Project) error {
	key, err := vault.LoadKey()
	if err != nil {
		return err
	}
	if key == nil {
		if key, err = vault.CreateKey(); err != nil {
			return err
		}
		ui.Ok("Created your key: %s", key.Path)
		ui.Info(ui.Yellow("  Back it up (a password manager is fine). Without it, this machine can't read any secret."))
	} else {
		ui.Ok("Using your key: %s", key.Path)
	}
	offerTools()

	repo, err := openRepo(p)
	if err != nil {
		return err
	}
	if err := repo.Fetch(); err != nil {
		return err
	}
	members, err := repo.Members()
	if err != nil {
		return err
	}
	for _, member := range members {
		if member.Key == key.Public {
			ui.Ok("You're a member of team-secrets as %s. Next:  just secrets-sync", member.Name)
			return nil
		}
	}
	if len(members) == 0 {
		ui.Info("\nteam-secrets has no members yet. Make yourself the first one:\n\n  ./geek secrets members add %s %s\n",
			defaultMemberName(), key.Public)
		return nil
	}
	ui.Info("\nSend this line to a teammate. After they run it, run  just secrets-sync\n\n  ./geek secrets members add %s %s\n",
		defaultMemberName(), key.Public)
	return nil
}

// offerTools installs just and gh on request, since every project command goes through just and GitHub through gh.
func offerTools() {
	for _, tool := range []string{"just", "gh"} {
		if run.Exists(tool) {
			continue
		}
		command := installCommand(tool)
		if command == nil || !ui.Interactive() {
			ui.Warn("%s isn't installed. See https://github.com/%s#installation", tool, map[string]string{
				"just": "casey/just", "gh": "cli/cli"}[tool])
			continue
		}
		if !ui.Confirm(fmt.Sprintf("%s isn't installed. Install it with `%s`?", tool, strings.Join(command, " ")), true) {
			continue
		}
		if err := run.Attached("", command[0], command[1:]...); err != nil {
			ui.Warn("Installing %s failed: %v", tool, err)
		}
	}
}

func installCommand(tool string) []string {
	switch {
	case runtime.GOOS == "darwin" && run.Exists("brew"):
		return []string{"brew", "install", tool}
	case runtime.GOOS == "windows" && run.Exists("winget"):
		id := map[string]string{"just": "Casey.Just", "gh": "GitHub.cli"}[tool]
		return []string{"winget", "install", "--id", id, "-e"}
	case run.Exists("dnf"):
		return []string{"sudo", "dnf", "install", "-y", tool}
	case run.Exists("pacman"):
		pkg := map[string]string{"just": "just", "gh": "github-cli"}[tool]
		return []string{"sudo", "pacman", "-S", "--needed", "--noconfirm", pkg}
	case run.Exists("apt-get") && tool == "just":
		return []string{"sudo", "apt-get", "install", "-y", "just"}
	case run.Exists("apt-get"):
		return []string{"sudo", "apt-get", "install", "-y", "gh"}
	}
	return nil
}

func Sync(p *project.Project, env string) error {
	if env != DevEnv {
		// A local app pointed at the production database is one typo away from deleting real data.
		return ui.Errorf(`Only dev secrets are synced onto machines. %s secrets go to GitHub instead:
  just secrets-push %s`, env, env)
	}
	key, err := requireKey()
	if err != nil {
		return err
	}
	repo, err := openRepo(p)
	if err != nil {
		return err
	}
	if err := repo.Fetch(); err != nil {
		return err
	}
	names := make([]string, 0, len(p.Config.Secrets.Targets))
	for name := range p.Config.Secrets.Targets {
		names = append(names, name)
	}
	sort.Strings(names)

	missingFiles := 0
	synced := 0
	for _, name := range names {
		if p.Config.Secrets.Targets[name].Type == DeployTarget {
			continue
		}
		synced++
		path := repo.FilePath(p.Config.Project, env, name)
		if _, err := os.Stat(path); os.IsNotExist(err) {
			ui.Warn("No secrets for %s in %s yet. Create them with:  just secrets-edit %s", name, env, name)
			missingFiles++
			continue
		}
		plain, err := repo.Read(path, key)
		if err != nil {
			return err
		}
		where, missing, err := apply(p, name, p.Config.Secrets.Targets[name], plain)
		if err != nil {
			return fmt.Errorf("%s: %w", name, err)
		}
		ui.Ok("%s → %s", name, where)
		if len(missing) > 0 {
			ui.Warn("  %s is missing %s. Add with:  just secrets-edit %s", name, strings.Join(missing, ", "), name)
		}
	}
	if missingFiles == synced && synced > 0 {
		return ui.Errorf("Nothing to sync: team-secrets has no %s secrets for %s.", env, p.Config.Project)
	}
	return nil
}

var plainWord = regexp.MustCompile(`^[A-Za-z0-9_-]+$`)

// newFileTemplate is what a brand-new secrets file opens with: an example of the format, not real content.
const newFileTemplate = "{\n\t\"Key\": \"value\"\n}\n"

func Edit(p *project.Project, target, env string) error {
	if !plainWord.MatchString(target) || !plainWord.MatchString(env) {
		return ui.Errorf("App and environment names are single words, like api or dev.")
	}
	if _, ok := p.Config.Secrets.Targets[target]; !ok {
		ui.Warn("%s isn't a target in geek.json, so secrets-sync won't write it anywhere.", target)
	}
	key, err := requireKey()
	if err != nil {
		return err
	}
	repo, err := openRepo(p)
	if err != nil {
		return err
	}
	if err := repo.Fetch(); err != nil {
		return err
	}
	members, err := repo.Members()
	if err != nil {
		return err
	}
	if len(members) == 0 {
		return ui.Errorf("team-secrets has no members yet. Run  ./geek secrets setup  first.")
	}

	path := repo.FilePath(p.Config.Project, env, target)
	original := []byte(newFileTemplate)
	if env != DevEnv {
		// Starting from dev's keys, emptied, means nothing the app needs gets forgotten.
		if dev, err := repo.Read(repo.FilePath(p.Config.Project, DevEnv, target), key); err == nil {
			if emptied, err := emptyValues(dev); err == nil {
				original = emptied
			}
		}
	}
	isNew := true
	if _, err := os.Stat(path); err == nil {
		isNew = false
		if original, err = repo.Read(path, key); err != nil {
			return err
		}
		original = indent(original)
	}

	edited, err := editInEditor(original, fmt.Sprintf("%s-%s-%s.json", p.Config.Project, env, target))
	if err != nil {
		return err
	}
	prefilled := isNew && !bytes.Equal(original, []byte(newFileTemplate))
	if env != DevEnv {
		if edited, err = fillSSHKey(edited, fmt.Sprintf("%s-%s-deploy", p.Config.Project, env)); err != nil {
			return err
		}
	}
	if nothingToSave(edited, original, prefilled) {
		ui.Info("No changes.")
		return nil
	}
	if err := repo.Write(path, edited, members); err != nil {
		return err
	}
	verb := "update"
	if isNew {
		verb = "add"
	}
	if err := repo.CommitAndPush(fmt.Sprintf("chore(secrets): %s %s/%s/%s", verb, p.Config.Project, env, target)); err != nil {
		return err
	}
	if env != DevEnv {
		ui.Ok("Saved. Send it to GitHub with:  just secrets-push %s", env)
		if public := publicKeyOf(edited); public != "" && public != publicKeyOf(original) {
			ui.Info("The server must accept this key (on shared hosting: SSH keys in its control panel):\n  %s", public)
		}
		return nil
	}
	ui.Ok("Saved. Teammates get it with:  just secrets-sync")
	return Sync(p, env)
}

// nothingToSave is true when the editor was closed without changes. A new file filled in from dev still gets
// saved as it is: its passwords were just generated, and closing the editor accepts them.
func nothingToSave(edited, original []byte, prefilled bool) bool {
	return !prefilled && bytes.Equal(bytes.TrimSpace(edited), bytes.TrimSpace(original))
}

// editInEditor keeps the decrypted text in a private temporary folder for as short as possible.
func editInEditor(content []byte, name string) ([]byte, error) {
	dir, err := os.MkdirTemp("", "geek-secrets-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	path := filepath.Join(dir, name)
	if err := os.WriteFile(path, content, 0o600); err != nil {
		return nil, err
	}
	editor := strings.Fields(editorCommand())
	for {
		cmd := exec.Command(editor[0], append(editor[1:], path)...)
		cmd.Stdin, cmd.Stdout, cmd.Stderr = os.Stdin, os.Stdout, os.Stderr
		if err := cmd.Run(); err != nil {
			return nil, ui.Errorf("The editor (%s) failed: %v. Set EDITOR, e.g. EDITOR=\"code --wait\"", strings.Join(editor, " "), err)
		}
		edited, err := os.ReadFile(path)
		if err != nil {
			return nil, err
		}
		var parsed map[string]any
		if err := json.Unmarshal(edited, &parsed); err == nil {
			return edited, nil
		} else if !ui.Confirm(fmt.Sprintf("That isn't a valid JSON object (%v). Edit again?", err), true) {
			return nil, ui.Errorf("Nothing saved.")
		}
	}
}

func editorCommand() string {
	for _, name := range []string{"VISUAL", "EDITOR"} {
		if value := os.Getenv(name); value != "" {
			return value
		}
	}
	if runtime.GOOS == "windows" {
		return "notepad"
	}
	for _, editor := range []string{"nano", "vim", "vi"} {
		if run.Exists(editor) {
			return editor
		}
	}
	return "vi"
}

var memberName = regexp.MustCompile(`^[A-Za-z0-9._-]+$`)

func Members(p *project.Project, args []string) error {
	repo, err := openRepo(p)
	if err != nil {
		return err
	}
	if err := repo.Fetch(); err != nil {
		return err
	}
	members, err := repo.Members()
	if err != nil {
		return err
	}
	command := "list"
	if len(args) > 0 {
		command = args[0]
	}

	switch command {
	case "list":
		if len(members) == 0 {
			ui.Info("No members yet.")
		}
		for _, member := range members {
			ui.Info("%s  %s", member.Name, ui.Dim(member.Key))
		}
		return nil

	case "add":
		if len(args) != 3 {
			return ui.Errorf("Usage: geek secrets members add <name> <age1… public key>")
		}
		name, publicKey := args[1], args[2]
		if !memberName.MatchString(name) {
			return ui.Errorf("A member name is one word (letters, digits, . _ -), like anna-laptop.")
		}
		if !vault.ValidPublicKey(publicKey) {
			return ui.Errorf("That isn't an age public key; it starts with age1.")
		}
		for _, member := range members {
			if member.Name == name {
				return ui.Errorf("There's already a member called %s.", name)
			}
			if member.Key == publicKey {
				return ui.Errorf("That key already belongs to %s.", member.Name)
			}
		}
		updated := append(members, Member{Name: name, Key: publicKey})
		if err := rekey(repo, updated); err != nil {
			return err
		}
		if err := repo.CommitAndPush("chore(secrets): add member " + name); err != nil {
			return err
		}
		ui.Ok("%s can now run:  just secrets-sync", name)
		return nil

	case "remove":
		if len(args) != 2 {
			return ui.Errorf("Usage: geek secrets members remove <name>")
		}
		var updated []Member
		for _, member := range members {
			if member.Name != args[1] {
				updated = append(updated, member)
			}
		}
		if len(updated) == len(members) {
			return ui.Errorf("There's no member called %s.", args[1])
		}
		if len(updated) == 0 {
			return ui.Errorf("Can't remove the last member: nobody could read the secrets anymore.")
		}
		if err := rekey(repo, updated); err != nil {
			return err
		}
		if err := repo.CommitAndPush("chore(secrets): remove member " + args[1]); err != nil {
			return err
		}
		ui.Ok("Removed %s.", args[1])
		ui.Info(ui.Yellow(`Important: they may still have copies of the old values, and old commits are still encrypted
for their key. Change the real secrets they could see (passwords, API keys), then update them with
just secrets-edit. Also remove their access to the team-secrets repository on GitHub.`))
		return nil
	}
	return ui.Errorf("Usage: geek secrets members [list | add <name> <key> | remove <name>]")
}

// rekey re-encrypts every file with a fresh data key for the new member list. A fresh key matters on removal:
// re-wrapping the old key would leave it with the removed member.
func rekey(repo *Repo, after []Member) error {
	files, err := repo.Files()
	if err != nil {
		return err
	}
	var key *vault.Key
	if len(files) > 0 {
		if key, err = requireKey(); err != nil {
			return err
		}
	}
	plains := map[string][]byte{}
	for _, file := range files {
		plain, err := repo.Read(filepath.Join(repo.Dir, file), key)
		if err != nil {
			return ui.Errorf("Couldn't read %s: %v\nOnly a member who can read every file can change members.", file, err)
		}
		plains[file] = plain
	}
	if err := repo.SaveMembers(after); err != nil {
		return err
	}
	for _, file := range files {
		if err := repo.Write(filepath.Join(repo.Dir, file), plains[file], after); err != nil {
			return err
		}
		ui.Info(ui.Dim("  re-encrypted " + file))
	}
	return nil
}

// Init gets a new project into team-secrets: creates the repository if needed, makes the first member, and stores
// the starter's generated dev secrets without overwriting anything that's already there.
func Init(p *project.Project, seedFile string) error {
	key, err := vault.LoadKey()
	if err != nil {
		return err
	}
	if key == nil {
		if key, err = vault.CreateKey(); err != nil {
			return err
		}
		ui.Ok("Created your key: %s (back it up)", key.Path)
	}
	repo, err := openRepo(p)
	if err != nil {
		return err
	}
	if err := repo.Fetch(); err != nil {
		if err = createRepo(repo); err != nil {
			return err
		}
	}
	members, err := repo.Members()
	if err != nil {
		return err
	}
	if len(members) == 0 {
		members = []Member{{Name: defaultMemberName(), Key: key.Public}}
		if err := repo.SaveMembers(members); err != nil {
			return err
		}
		ui.Ok("You're the first member of team-secrets, as %s.", members[0].Name)
	}

	if seedFile != "" {
		data, err := os.ReadFile(seedFile)
		if err != nil {
			return err
		}
		var seeds map[string]json.RawMessage
		if err := json.Unmarshal(data, &seeds); err != nil {
			return fmt.Errorf("seed file: %w", err)
		}
		for target, plain := range seeds {
			path := repo.FilePath(p.Config.Project, "dev", target)
			if _, err := os.Stat(path); err == nil {
				ui.Info(ui.Dim("  kept existing " + target))
				continue
			}
			if err := repo.Write(path, plain, members); err != nil {
				return err
			}
			ui.Ok("Added dev secrets for %s", target)
		}
	}
	if err := repo.CommitAndPush("chore(secrets): set up " + p.Config.Project); err != nil {
		return err
	}
	for _, member := range members {
		if member.Key == key.Public {
			return Sync(p, "dev")
		}
	}
	ui.Info("You aren't a member of team-secrets yet. Run  ./geek secrets setup  to ask for access.")
	return nil
}

var githubURL = regexp.MustCompile(`github\.com[:/]([^/]+)/([^/.]+?)(\.git)?$`)

func createRepo(repo *Repo) error {
	match := githubURL.FindStringSubmatch(repo.URL)
	if match == nil || !run.Exists("gh") {
		return ui.Errorf("Couldn't clone %s, and can't create it automatically (needs a GitHub URL and gh).", repo.URL)
	}
	slug := match[1] + "/" + match[2]
	if !ui.Confirm(fmt.Sprintf("%s doesn't exist or you have no access. Create it as a private repository?", slug), true) {
		return ui.Errorf("team-secrets is needed to store secrets.")
	}
	args := []string{"repo", "create", slug, "--private", "--description", "Encrypted secrets (sops + age); managed by geek"}
	cmd := exec.Command("gh", args...)
	cmd.Env = os.Environ()
	// The owner's own token, if gh has it, so this works while another account is active.
	if token, err := run.Output("", "gh", "auth", "token", "--user", match[1]); err == nil {
		cmd.Env = append(cmd.Env, "GH_TOKEN="+token)
	}
	if out, err := cmd.CombinedOutput(); err != nil {
		return ui.Errorf("Couldn't create %s:\n%s", slug, out)
	}
	ui.Ok("Created %s", slug)
	return repo.Fetch()
}

// emptyValues keeps a JSON object's keys and nesting and empties every value, as the start of another environment.
// Passwords and secrets get a new random value instead: nobody should copy dev's, or have to invent one. An SSH_KEY
// stays empty, so saving fills it with a key of the environment's own (fillSSHKey).
func emptyValues(plain []byte) ([]byte, error) {
	var value any
	if err := json.Unmarshal(plain, &value); err != nil {
		return nil, err
	}
	var empty func(key string, v any) (any, error)
	empty = func(key string, v any) (any, error) {
		if object, ok := v.(map[string]any); ok {
			for inner, innerValue := range object {
				emptied, err := empty(inner, innerValue)
				if err != nil {
					return nil, err
				}
				object[inner] = emptied
			}
			return object, nil
		}
		if secretKey.MatchString(key) {
			return randomPassword()
		}
		return "", nil
	}
	emptied, err := empty("", value)
	if err != nil {
		return nil, err
	}
	return json.MarshalIndent(emptied, "", "\t")
}

var secretKey = regexp.MustCompile(`(?i)(password|secret)`)

const passwordAlphabet = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789"

// randomPassword is letters and digits only, so it's safe in connection strings, .env files and URLs, and has
// lower case, upper case and digits, which SQL Server insists on.
func randomPassword() (string, error) {
	for {
		bytes := make([]byte, 32)
		if _, err := rand.Read(bytes); err != nil {
			return "", err
		}
		for i, b := range bytes {
			bytes[i] = passwordAlphabet[int(b)%len(passwordAlphabet)]
		}
		password := string(bytes)
		if strings.ContainsAny(password, "abcdefghijklmnopqrstuvwxyz") &&
			strings.ContainsAny(password, "ABCDEFGHIJKLMNOPQRSTUVWXYZ") &&
			strings.ContainsAny(password, "0123456789") {
			return password, nil
		}
	}
}
