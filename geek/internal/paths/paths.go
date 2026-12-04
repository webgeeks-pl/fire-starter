// Package paths names the per-user folders geek shares with the launcher and the starter.
package paths

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
)

// Cache is the per-user folder for downloads and the team-secrets clone. The ./geek launcher and the starter use
// the same location, so there is one clone per machine, not one per project.
func Cache() (string, error) {
	base, err := os.UserCacheDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "webgeeks"), nil
}

// UserSettings is the starter's per-user config, shared so the team repositories' URLs are entered only once per machine.
type UserSettings struct {
	GitHub struct {
		Owner string `json:"owner"`
	} `json:"github"`
	Secrets struct {
		RepoURL string `json:"repoUrl"`
	} `json:"secrets"`
	Skills struct {
		RepoURL string `json:"repoUrl"`
	} `json:"skills"`
}

func ReadUserSettings() UserSettings {
	var settings UserSettings
	base := os.Getenv("XDG_CONFIG_HOME")
	if base == "" || runtime.GOOS == "windows" {
		base, _ = os.UserConfigDir()
	}
	if runtime.GOOS == "darwin" && os.Getenv("XDG_CONFIG_HOME") == "" {
		// The starter (Node) uses ~/.config on macOS too, not Application Support.
		home, _ := os.UserHomeDir()
		base = filepath.Join(home, ".config")
	}
	data, err := os.ReadFile(filepath.Join(base, "webgeeks", "starter.json"))
	if err == nil {
		_ = json.Unmarshal(data, &settings)
	}
	return settings
}

// DotnetUserSecrets is where .NET reads User Secrets in Development; writing it directly needs no dotnet CLI.
func DotnetUserSecrets(id string) (string, error) {
	if runtime.GOOS == "windows" {
		return filepath.Join(os.Getenv("APPDATA"), "Microsoft", "UserSecrets", id, "secrets.json"), nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(home, ".microsoft", "usersecrets", id, "secrets.json"), nil
}
