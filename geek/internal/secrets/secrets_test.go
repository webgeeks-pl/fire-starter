package secrets

import (
	"strings"
	"testing"
)

func TestEmptyValuesKeepsShape(t *testing.T) {
	out, err := emptyValues([]byte(`{"ConnectionStrings":{"Default":"Host=x"},"Port":5432}`))
	if err != nil {
		t.Fatal(err)
	}
	got := strings.Join(strings.Fields(string(out)), "")
	if got != `{"ConnectionStrings":{"Default":""},"Port":""}` {
		t.Errorf("got %s", got)
	}
}

func TestGitHubSecretName(t *testing.T) {
	if got := GitHubSecretName("admin-web"); got != "ADMIN_WEB_SECRETS" {
		t.Errorf("got %s", got)
	}
}
