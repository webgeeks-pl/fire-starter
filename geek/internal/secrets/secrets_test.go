package secrets

import (
	"bytes"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"golang.org/x/crypto/ssh"

	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
	"github.com/webgeeks-pl/fire-starter/geek/internal/vault"
)

func TestEmptyValuesKeepsShape(t *testing.T) {
	out, err := emptyValues([]byte(`{"ConnectionStrings":{"Default":"Host=x"},"Port":5432,"POSTGRES_PASSWORD":"dev","Auth":{"ClientSecret":"dev"}}`))
	if err != nil {
		t.Fatal(err)
	}
	var got struct {
		ConnectionStrings struct{ Default string }
		Port              string
		POSTGRES_PASSWORD string
		Auth              struct{ ClientSecret string }
	}
	if err := json.Unmarshal(out, &got); err != nil {
		t.Fatal(err)
	}
	if got.ConnectionStrings.Default != "" || got.Port != "" {
		t.Errorf("ordinary values should be emptied: %s", out)
	}
	for _, password := range []string{got.POSTGRES_PASSWORD, got.Auth.ClientSecret} {
		if len(password) != 32 || password == "dev" {
			t.Errorf("secrets should get a new random value, got %q", password)
		}
	}
	if got.POSTGRES_PASSWORD == got.Auth.ClientSecret {
		t.Error("each secret should be different")
	}
}

func TestGitHubSecretName(t *testing.T) {
	if got := GitHubSecretName("admin-web"); got != "ADMIN_WEB_SECRETS" {
		t.Errorf("got %s", got)
	}
}

func TestClosingAPrefilledFileSavesIt(t *testing.T) {
	content := []byte(`{"POSTGRES_PASSWORD": "Xy3generated"}`)
	if nothingToSave(content, content, true) {
		t.Error("a new staging file filled in from dev was dropped when the editor closed unchanged")
	}
	if !nothingToSave(content, content, false) {
		t.Error("an existing file closed unchanged was saved again")
	}
	if !nothingToSave([]byte(newFileTemplate), []byte(newFileTemplate), false) {
		t.Error("the example template was saved as secrets")
	}
}

func TestNewEnvironmentsGetTheirOwnDeployKey(t *testing.T) {
	dev := []byte(`{"SSH_HOST":"dev.example","SSH_KEY":"","SSH_PUBLIC_KEY":""}`)
	emptied, err := emptyValues(dev)
	if err != nil {
		t.Fatal(err)
	}
	first, err := fillSSHKey(emptied, "shop-staging-deploy")
	if err != nil {
		t.Fatal(err)
	}
	second, err := fillSSHKey(emptied, "shop-production-deploy")
	if err != nil {
		t.Fatal(err)
	}
	kept, err := fillSSHKey(first, "again")
	if err != nil || !bytes.Equal(kept, first) {
		t.Error("a key that's there must be kept")
	}
	var values map[string]string
	if err := json.Unmarshal(first, &values); err != nil {
		t.Fatal(err)
	}
	if values["SSH_HOST"] != "" {
		t.Errorf("SSH_HOST kept dev's value: %q", values["SSH_HOST"])
	}
	private, err := ssh.ParsePrivateKey([]byte(values["SSH_KEY"]))
	if err != nil {
		t.Fatalf("SSH_KEY isn't a usable private key: %v", err)
	}
	public, comment, _, _, err := ssh.ParseAuthorizedKey([]byte(values["SSH_PUBLIC_KEY"]))
	if err != nil {
		t.Fatalf("SSH_PUBLIC_KEY isn't an authorized_keys line: %v", err)
	}
	if !bytes.Equal(public.Marshal(), private.PublicKey().Marshal()) {
		t.Error("SSH_PUBLIC_KEY isn't SSH_KEY's public half")
	}
	if comment != "shop-staging-deploy" {
		t.Errorf("comment = %q", comment)
	}
	if publicKeyOf(first) != values["SSH_PUBLIC_KEY"] || bytes.Equal(first, second) {
		t.Error("each environment should get a different key")
	}
}

func TestACloneOfAnotherRepositoryIsReplaced(t *testing.T) {
	dir := t.TempDir()
	git := func(cwd string, args ...string) {
		t.Helper()
		cmd := exec.Command("git", args...)
		cmd.Dir = cwd
		cmd.Env = append(os.Environ(), "GIT_AUTHOR_NAME=t", "GIT_AUTHOR_EMAIL=t@t", "GIT_COMMITTER_NAME=t", "GIT_COMMITTER_EMAIL=t@t")
		if out, err := cmd.CombinedOutput(); err != nil {
			t.Fatalf("git %v: %v\n%s", args, err, out)
		}
	}
	for _, name := range []string{"test", "real"} {
		work := filepath.Join(dir, name+"-work")
		git(dir, "init", "-q", "-b", "main", work)
		if err := os.WriteFile(filepath.Join(work, "members.txt"), []byte(name+"\n"), 0o600); err != nil {
			t.Fatal(err)
		}
		git(work, "add", "-A")
		git(work, "commit", "-q", "-m", name)
		git(dir, "clone", "-q", "--bare", work, filepath.Join(dir, name+".git"))
	}
	cache := filepath.Join(dir, "team-secrets")
	git(dir, "clone", "-q", filepath.Join(dir, "test.git"), cache)

	repo := &Repo{URL: filepath.Join(dir, "real.git"), Dir: cache}
	if err := repo.Fetch(); err != nil {
		t.Fatal(err)
	}
	if got, _ := os.ReadFile(filepath.Join(cache, "members.txt")); string(got) != "real\n" {
		t.Errorf("still the other repository's files: %q", got)
	}
	if _, err := os.Stat(filepath.Join(cache+".previous", "members.txt")); err != nil {
		t.Errorf("the old clone wasn't kept: %v", err)
	}
}

func TestIsMemberGoesByTheLocalCopy(t *testing.T) {
	cache := t.TempDir()
	t.Setenv("XDG_CACHE_HOME", cache)
	t.Setenv("GEEK_SECRETS_REPO", "git@example.com:team/team-secrets.git")
	key := &vault.Key{Public: "age1me"}
	p := &project.Project{}
	if _, known := IsMember(p, key); known {
		t.Error("without a fetched copy, membership can't be known")
	}
	dir := filepath.Join(cache, "webgeeks", "team-secrets")
	if err := os.MkdirAll(filepath.Join(dir, ".git"), 0o700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "members.txt"), []byte("someone age1other\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if member, known := IsMember(p, key); member || !known {
		t.Errorf("not in members.txt: member=%v known=%v", member, known)
	}
	if err := os.WriteFile(filepath.Join(dir, "members.txt"), []byte("someone age1other\nme age1me\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	if member, _ := IsMember(p, key); !member {
		t.Error("in members.txt, so a member")
	}
}
