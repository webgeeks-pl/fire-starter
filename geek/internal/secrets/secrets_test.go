package secrets

import (
	"bytes"
	"encoding/json"
	"testing"

	"golang.org/x/crypto/ssh"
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
