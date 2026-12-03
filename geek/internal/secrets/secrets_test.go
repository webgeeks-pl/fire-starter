package secrets

import (
	"encoding/json"
	"testing"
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
