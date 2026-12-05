// Package secrets implements `geek secrets`: the shared, encrypted team-secrets repository and syncing it into apps.
package secrets

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"github.com/webgeeks-pl/fire-starter/geek/internal/paths"
	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
	"github.com/webgeeks-pl/fire-starter/geek/internal/run"
	"github.com/webgeeks-pl/fire-starter/geek/internal/ui"
	"github.com/webgeeks-pl/fire-starter/geek/internal/vault"
)

type Repo struct {
	URL string
	Dir string
}

// repoURL prefers the project's own setting, then the user's, so one person's config can't redirect a team project.
func repoURL(p *project.Project) string {
	if url := os.Getenv("GEEK_SECRETS_REPO"); url != "" {
		return url
	}
	if p != nil && p.Config.Secrets.Repo != "" {
		return p.Config.Secrets.Repo
	}
	return paths.ReadUserSettings().Secrets.RepoURL
}

func openRepo(p *project.Project) (*Repo, error) {
	url := repoURL(p)
	if url == "" {
		return nil, ui.Errorf(`No team-secrets repository is configured.
Add it to geek.json ("secrets": {"repo": "<git url>"}), or for all your projects to
~/.config/webgeeks/starter.json ({"secrets": {"repoUrl": "<git url>"}}).`)
	}
	cache, err := paths.Cache()
	if err != nil {
		return nil, err
	}
	return &Repo{URL: url, Dir: filepath.Join(cache, "team-secrets")}, nil
}

func (r *Repo) git(args ...string) (string, error) {
	return run.Output(r.Dir, "git", args...)
}

// Fetch clones the repository on first use and pulls afterwards. Offline, the local copy is still usable.
func (r *Repo) Fetch() error {
	if _, err := os.Stat(filepath.Join(r.Dir, ".git")); os.IsNotExist(err) {
		if err := os.MkdirAll(filepath.Dir(r.Dir), 0o700); err != nil {
			return err
		}
		if out, err := run.Output("", "git", "clone", "-q", r.URL, r.Dir); err != nil {
			return ui.Errorf("Couldn't clone %s.\nDo you have access to it on GitHub?\n%s", r.URL, out)
		}
		return nil
	}
	// One clone serves every project on the machine. If it came from another address, its secrets aren't this
	// project's, and pulling wouldn't change that: it's moved aside, not deleted, in case it holds unpushed edits.
	if current, _ := r.git("remote", "get-url", "origin"); strings.TrimSpace(current) != r.URL {
		previous := r.Dir + ".previous"
		if err := os.RemoveAll(previous); err != nil {
			return err
		}
		if err := os.Rename(r.Dir, previous); err != nil {
			return err
		}
		ui.Info("team-secrets was a copy of %s; moved it to %s and fetching %s.", strings.TrimSpace(current), previous, r.URL)
		return r.Fetch()
	}
	if _, err := r.git("rev-parse", "-q", "--verify", "HEAD"); err != nil {
		return nil // empty repository: nothing to pull yet
	}
	if out, err := r.git("pull", "-q", "--ff-only"); err != nil {
		ui.Warn("Couldn't update team-secrets (offline?); using the local copy.\n%s", out)
	}
	return nil
}

// CommitAndPush retries once after a rebase: two people editing different files at the same time is normal.
func (r *Repo) CommitAndPush(message string) error {
	if _, err := r.git("add", "-A"); err != nil {
		return err
	}
	if _, err := r.git("diff", "--cached", "--quiet"); err == nil {
		ui.Info("No changes.")
		return nil
	}
	if out, err := r.git("commit", "-q", "-m", message); err != nil {
		return ui.Errorf("Couldn't commit to team-secrets:\n%s", out)
	}
	if _, err := r.git("push", "-q", "origin", "HEAD"); err == nil {
		return nil
	}
	if out, err := r.git("pull", "-q", "--rebase"); err != nil {
		return ui.Errorf("Someone changed the same secrets at the same time. Resolve it in %s, then push:\n%s", r.Dir, out)
	}
	if out, err := r.git("push", "-q", "origin", "HEAD"); err != nil {
		return ui.Errorf("Couldn't push to team-secrets:\n%s", out)
	}
	return nil
}

type Member struct {
	Name string
	Key  string
}

// DevEnv is the only environment synced onto developers' machines.
const DevEnv = "dev"

func (r *Repo) Members() ([]Member, error) {
	file, err := os.Open(filepath.Join(r.Dir, "members.txt"))
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer file.Close()
	var members []Member
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		fields := strings.Fields(scanner.Text())
		if len(fields) >= 2 && !strings.HasPrefix(fields[0], "#") {
			members = append(members, Member{Name: fields[0], Key: fields[1]})
		}
	}
	return members, scanner.Err()
}

// IsMember says whether a key can read the team's secrets, going by the local copy of team-secrets without fetching
// it. known is false when there's nothing to go by: no repository configured, or none fetched yet.
func IsMember(p *project.Project, key *vault.Key) (member, known bool) {
	repo, err := openRepo(p)
	if err != nil {
		return false, false
	}
	if _, err := os.Stat(filepath.Join(repo.Dir, ".git")); err != nil {
		return false, false
	}
	members, err := repo.Members()
	if err != nil || len(members) == 0 {
		return false, false
	}
	for _, m := range members {
		if m.Key == key.Public {
			return true, true
		}
	}
	return false, true
}

func recipients(members []Member) []string {
	keys := make([]string, len(members))
	for i, member := range members {
		keys[i] = member.Key
	}
	return keys
}

// SaveMembers also writes .sops.yaml, so the plain sops command line encrypts new files for the same people.
func (r *Repo) SaveMembers(members []Member) error {
	var list strings.Builder
	for _, member := range members {
		fmt.Fprintf(&list, "%s %s\n", member.Name, member.Key)
	}
	if err := os.WriteFile(filepath.Join(r.Dir, "members.txt"), []byte(list.String()), 0o644); err != nil {
		return err
	}
	var config strings.Builder
	config.WriteString("# GENERATED from members.txt by geek. Do not edit by hand.\n")
	config.WriteString("creation_rules:\n  - path_regex: .*\\.json$\n    age: >-\n")
	for i, member := range members {
		separator := ","
		if i == len(members)-1 {
			separator = ""
		}
		fmt.Fprintf(&config, "      %s%s\n", member.Key, separator)
	}
	return os.WriteFile(filepath.Join(r.Dir, ".sops.yaml"), []byte(config.String()), 0o644)
}

func (r *Repo) FilePath(projectName, env, target string) string {
	return filepath.Join(r.Dir, projectName, env, target+".json")
}

// Files lists every encrypted file in every project: membership changes re-encrypt all of them.
func (r *Repo) Files() ([]string, error) {
	out, err := r.git("ls-files", "*.json")
	if err != nil {
		return nil, err
	}
	var files []string
	for _, line := range strings.Split(out, "\n") {
		if line = strings.TrimSpace(line); line != "" {
			files = append(files, line)
		}
	}
	sort.Strings(files)
	return files, nil
}

func (r *Repo) Read(path string, key *vault.Key) ([]byte, error) {
	encrypted, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	plain, err := vault.Decrypt(encrypted, key)
	if err == vault.ErrNotRecipient {
		return nil, notMemberError(key)
	}
	return plain, err
}

func (r *Repo) Write(path string, plain []byte, members []Member) error {
	encrypted, err := vault.Encrypt(plain, recipients(members))
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	return os.WriteFile(path, encrypted, 0o644)
}

func notMemberError(key *vault.Key) error {
	return ui.Errorf(`You can't decrypt the team's secrets yet: your key isn't a member.
Send this line to a teammate; they run it, and then you run  just secrets-sync

  ./geek secrets members add %s %s`, defaultMemberName(), key.Public)
}

func defaultMemberName() string {
	user := os.Getenv("USER")
	if user == "" {
		user = os.Getenv("USERNAME")
	}
	host, _ := os.Hostname()
	host = strings.Split(host, ".")[0]
	name := strings.ToLower(strings.Trim(user+"-"+host, "-"))
	if name == "" {
		return "your-name"
	}
	return name
}

func requireKey() (*vault.Key, error) {
	key, err := vault.LoadKey()
	if err != nil {
		return nil, err
	}
	if key == nil {
		return nil, ui.Errorf("You don't have a key on this machine yet. Run:  ./geek secrets setup")
	}
	return key, nil
}
