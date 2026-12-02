// Package vault reads and writes sops-encrypted JSON with age keys, compatible with the sops command line.
package vault

import (
	"bufio"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"filippo.io/age"
)

// KeyFile is where sops itself looks for age keys, so the sops CLI and older scripts keep working with the same key.
func KeyFile() (string, error) {
	if path := os.Getenv("SOPS_AGE_KEY_FILE"); path != "" {
		return path, nil
	}
	base := os.Getenv("XDG_CONFIG_HOME")
	if base == "" || runtime.GOOS == "windows" {
		dir, err := os.UserConfigDir()
		if err != nil {
			return "", err
		}
		base = dir
	}
	return filepath.Join(base, "sops", "age", "keys.txt"), nil
}

type Key struct {
	Path       string
	Identities []string
	Public     string
}

// LoadKey reads the private keys in the key file. A missing file returns (nil, nil): it simply means "not set up".
func LoadKey() (*Key, error) {
	path, err := KeyFile()
	if err != nil {
		return nil, err
	}
	file, err := os.Open(path)
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	defer file.Close()

	key := &Key{Path: path}
	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if strings.HasPrefix(line, "AGE-SECRET-KEY-") {
			key.Identities = append(key.Identities, line)
		}
	}
	if len(key.Identities) == 0 {
		return nil, fmt.Errorf("%s has no age key in it", path)
	}
	identity, err := age.ParseX25519Identity(key.Identities[0])
	if err != nil {
		return nil, fmt.Errorf("%s: %w", path, err)
	}
	key.Public = identity.Recipient().String()
	return key, nil
}

// CreateKey writes a new key in the same format as age-keygen, which sops and age both read.
func CreateKey() (*Key, error) {
	path, err := KeyFile()
	if err != nil {
		return nil, err
	}
	identity, err := age.GenerateX25519Identity()
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o700); err != nil {
		return nil, err
	}
	content := fmt.Sprintf("# created: %s\n# public key: %s\n%s\n",
		time.Now().Format(time.RFC3339), identity.Recipient(), identity)
	// O_EXCL: never overwrite an existing key; losing it would lock this person out of every secret.
	file, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	if _, err := file.WriteString(content); err != nil {
		return nil, err
	}
	return &Key{Path: path, Identities: []string{identity.String()}, Public: identity.Recipient().String()}, nil
}

func ValidPublicKey(recipient string) bool {
	_, err := age.ParseX25519Recipient(recipient)
	return err == nil
}
