package secrets

import (
	"bytes"
	"encoding/json"
	"os"
	"os/exec"
	"sort"
	"strings"

	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
	"github.com/webgeeks-pl/fire-starter/geek/internal/run"
	"github.com/webgeeks-pl/fire-starter/geek/internal/ui"
)

// GitHubSecretName is where an app's secrets for one environment live in GitHub: API_SECRETS for the api target.
// One secret per app, holding its JSON, keeps keys' case and nesting, and a key deleted in team-secrets is gone
// from GitHub on the next push instead of lingering as its own secret.
func GitHubSecretName(target string) string {
	return strings.ToUpper(strings.ReplaceAll(target, "-", "_")) + "_SECRETS"
}

// Push copies one environment's secrets into the repository's GitHub environment of the same name, where deploy
// workflows read them. The values go from memory to gh's stdin, never to a file.
func Push(p *project.Project, env string) error {
	if !plainWord.MatchString(env) {
		return ui.Errorf("An environment name is one word, like staging.")
	}
	if env == DevEnv {
		return ui.Errorf("dev secrets stay on developers' machines (just secrets-sync). Push staging or production.")
	}
	if !run.Exists("gh") {
		return ui.Errorf("Pushing needs the GitHub CLI: https://github.com/cli/cli#installation")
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
	values := map[string][]byte{}
	for _, name := range names {
		path := repo.FilePath(p.Config.Project, env, name)
		if _, err := os.Stat(path); os.IsNotExist(err) {
			ui.Warn("No %s secrets for %s yet. Create them with:  just secrets-edit %s %s", env, name, name, env)
			continue
		}
		plain, err := repo.Read(path, key)
		if err != nil {
			return err
		}
		var compact bytes.Buffer
		if err := json.Compact(&compact, plain); err != nil {
			return ui.Errorf("%s/%s isn't valid JSON: %v", env, name, err)
		}
		values[name] = compact.Bytes()
	}
	if len(values) == 0 {
		return ui.Errorf("Nothing to push: team-secrets has no %s secrets for %s.", env, p.Config.Project)
	}

	// {owner}/{repo} is filled in by gh from this checkout's remote.
	if out, err := run.Output(p.Root, "gh", "api", "--silent", "-X", "PUT", "repos/{owner}/{repo}/environments/"+env); err != nil {
		return ui.Errorf("Couldn't create the %s environment on GitHub (do you have admin access to the repository?):\n%s", env, out)
	}
	for _, name := range names {
		value, ok := values[name]
		if !ok {
			continue
		}
		secret := GitHubSecretName(name)
		cmd := exec.Command("gh", "secret", "set", secret, "--env", env)
		cmd.Dir = p.Root
		cmd.Stdin = bytes.NewReader(value)
		if out, err := cmd.CombinedOutput(); err != nil {
			return ui.Errorf("Couldn't set %s in the %s environment:\n%s", secret, env, out)
		}
		ui.Ok("%s → GitHub environment %s, as %s", name, env, secret)
	}
	return nil
}
