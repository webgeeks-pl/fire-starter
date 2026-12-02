package secrets

import (
	"bufio"
	"bytes"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"github.com/webgeeks-pl/fire-starter/geek/internal/paths"
	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
	"github.com/webgeeks-pl/fire-starter/geek/internal/ui"
)

// apply puts one target's decrypted secrets where its app reads them, and returns keys the example lists but the
// secrets lack: the usual reason something works on one machine and not on another.
func apply(p *project.Project, name string, target project.Target, plain []byte) (string, []string, error) {
	switch target.Type {
	case "dotnet-user-secrets":
		id, err := userSecretsID(p.Path(target.Project))
		if err != nil {
			return "", nil, err
		}
		path, err := paths.DotnetUserSecrets(id)
		if err != nil {
			return "", nil, err
		}
		if err := writePrivate(path, indent(plain)); err != nil {
			return "", nil, err
		}
		return "User Secrets of " + filepath.Base(target.Project), nil, nil
	case "json":
		if err := writePrivate(p.Path(target.Path), indent(plain)); err != nil {
			return "", nil, err
		}
		return target.Path, missingJSONKeys(p, target, plain), nil
	case "dotenv":
		values, err := flatStrings(plain)
		if err != nil {
			return "", nil, err
		}
		if err := writeDotenv(p.Path(target.Path), p.Path(target.Example), values); err != nil {
			return "", nil, err
		}
		return target.Path, missingDotenvKeys(p, target, values), nil
	}
	return "", nil, fmt.Errorf("geek.json: target %s has unknown type %q", name, target.Type)
}

var userSecretsPattern = regexp.MustCompile(`<UserSecretsId>\s*([^<\s]+)\s*</UserSecretsId>`)

func userSecretsID(csproj string) (string, error) {
	data, err := os.ReadFile(csproj)
	if err != nil {
		return "", err
	}
	match := userSecretsPattern.FindSubmatch(data)
	if match == nil {
		return "", ui.Errorf("%s has no <UserSecretsId>. Add one with: dotnet user-secrets init --project %s",
			csproj, filepath.Dir(csproj))
	}
	return string(match[1]), nil
}

func writePrivate(path string, content []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return err
	}
	return os.WriteFile(path, content, 0o600)
}

func indent(plain []byte) []byte {
	var out bytes.Buffer
	if err := json.Indent(&out, plain, "", "\t"); err != nil {
		return plain
	}
	out.WriteByte('\n')
	return out.Bytes()
}

// flatStrings reads a flat JSON object as env values; nesting has no meaning in a .env file.
func flatStrings(plain []byte) (map[string]string, error) {
	var raw map[string]any
	if err := json.Unmarshal(plain, &raw); err != nil {
		return nil, err
	}
	values := map[string]string{}
	for key, value := range raw {
		switch v := value.(type) {
		case string:
			values[key] = v
		case map[string]any, []any:
			return nil, ui.Errorf("%s is nested; .env values must be plain text, numbers or booleans", key)
		default:
			values[key] = fmt.Sprint(v)
		}
	}
	return values, nil
}

// writeDotenv keeps the file's other lines and comments, so people can still add local-only settings to it.
func writeDotenv(path, example string, values map[string]string) error {
	content, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		content, _ = os.ReadFile(example)
	} else if err != nil {
		return err
	}
	written := map[string]bool{}
	var out strings.Builder
	scanner := bufio.NewScanner(bytes.NewReader(content))
	for scanner.Scan() {
		line := scanner.Text()
		key, _, found := strings.Cut(line, "=")
		key = strings.TrimSpace(key)
		if value, ok := values[key]; found && ok && !strings.HasPrefix(key, "#") {
			fmt.Fprintf(&out, "%s=%s\n", key, quoteEnv(value))
			written[key] = true
			continue
		}
		out.WriteString(line + "\n")
	}
	keys := make([]string, 0, len(values))
	for key := range values {
		if !written[key] {
			keys = append(keys, key)
		}
	}
	sort.Strings(keys)
	for _, key := range keys {
		fmt.Fprintf(&out, "%s=%s\n", key, quoteEnv(values[key]))
	}
	return writePrivate(path, []byte(out.String()))
}

func quoteEnv(value string) string {
	if value == "" || strings.ContainsAny(value, " #'\"$\\`\t") {
		// Single quotes stop docker compose from interpolating $ in passwords.
		return "'" + strings.ReplaceAll(value, "'", "'\\''") + "'"
	}
	return value
}

func missingJSONKeys(p *project.Project, target project.Target, plain []byte) []string {
	if target.Example == "" {
		return nil
	}
	exampleData, err := os.ReadFile(p.Path(target.Example))
	if err != nil {
		return nil
	}
	var example, actual map[string]any
	if json.Unmarshal(exampleData, &example) != nil || json.Unmarshal(plain, &actual) != nil {
		return nil
	}
	var missing []string
	for key := range example {
		if _, ok := actual[key]; !ok {
			missing = append(missing, key)
		}
	}
	sort.Strings(missing)
	return missing
}

func missingDotenvKeys(p *project.Project, target project.Target, values map[string]string) []string {
	if target.Example == "" {
		return nil
	}
	data, err := os.ReadFile(p.Path(target.Example))
	if err != nil {
		return nil
	}
	var missing []string
	for _, line := range strings.Split(string(data), "\n") {
		key, value, found := strings.Cut(strings.TrimSpace(line), "=")
		// Keys with a default in the example are optional; only empty ones must come from secrets.
		if !found || strings.HasPrefix(key, "#") || value != "" {
			continue
		}
		if _, ok := values[key]; !ok {
			missing = append(missing, key)
		}
	}
	return missing
}
