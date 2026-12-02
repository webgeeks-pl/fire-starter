package vault

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"testing"

	"filippo.io/age"
)

func newKey(t *testing.T) *Key {
	t.Helper()
	identity, err := age.GenerateX25519Identity()
	if err != nil {
		t.Fatal(err)
	}
	return &Key{Identities: []string{identity.String()}, Public: identity.Recipient().String()}
}

const plain = `{"ConnectionStrings": {"Default": "Host=localhost;Password=hunter2"}, "Port": 5432, "Debug": true}`

func TestRoundTrip(t *testing.T) {
	alice, bob, eve := newKey(t), newKey(t), newKey(t)
	encrypted, err := Encrypt([]byte(plain), []string{alice.Public, bob.Public})
	if err != nil {
		t.Fatal(err)
	}
	if json.Valid(encrypted) == false {
		t.Fatal("encrypted output isn't JSON")
	}
	for _, key := range []*Key{alice, bob} {
		decrypted, err := Decrypt(encrypted, key)
		if err != nil {
			t.Fatal(err)
		}
		var got, want map[string]any
		_ = json.Unmarshal(decrypted, &got)
		_ = json.Unmarshal([]byte(plain), &want)
		if gotJSON, wantJSON := mustJSON(got), mustJSON(want); gotJSON != wantJSON {
			t.Fatalf("got %s, want %s", gotJSON, wantJSON)
		}
	}
	if _, err := Decrypt(encrypted, eve); err != ErrNotRecipient {
		t.Fatalf("a non-member decrypted the file: %v", err)
	}
}

func TestTamperingIsDetected(t *testing.T) {
	key := newKey(t)
	encrypted, _ := Encrypt([]byte(plain), []string{key.Public})
	var doc map[string]any
	_ = json.Unmarshal(encrypted, &doc)
	// Swapping two encrypted values keeps each one decryptable on its own; only the MAC catches it.
	doc["Port"], doc["Debug"] = doc["Debug"], doc["Port"]
	if _, err := Decrypt([]byte(mustJSON(doc)), key); err == nil {
		t.Fatal("tampered file was accepted")
	}
}

// Runs only when a sops binary is given, so the files stay interchangeable with the sops command line.
func TestSopsCompatibility(t *testing.T) {
	sopsBin := os.Getenv("SOPS_BIN")
	if sopsBin == "" {
		t.Skip("set SOPS_BIN to test against the sops command line")
	}
	key := newKey(t)
	dir := t.TempDir()
	keyFile := filepath.Join(dir, "keys.txt")
	_ = os.WriteFile(keyFile, []byte(key.Identities[0]+"\n"), 0o600)
	env := append(os.Environ(), "SOPS_AGE_KEY_FILE="+keyFile)

	ours, _ := Encrypt([]byte(plain), []string{key.Public})
	oursPath := filepath.Join(dir, "ours.json")
	_ = os.WriteFile(oursPath, ours, 0o600)
	cmd := exec.Command(sopsBin, "--decrypt", oursPath)
	cmd.Env = env
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("sops couldn't decrypt geek's file: %v\n%s", err, out)
	}

	plainPath := filepath.Join(dir, "theirs.json")
	_ = os.WriteFile(plainPath, []byte(plain), 0o600)
	cmd = exec.Command(sopsBin, "--encrypt", "--age", key.Public, plainPath)
	cmd.Env = env
	theirs, err := cmd.Output()
	if err != nil {
		t.Fatalf("sops couldn't encrypt: %v", err)
	}
	if _, err := Decrypt(theirs, key); err != nil {
		t.Fatalf("geek couldn't decrypt sops's file: %v", err)
	}
}

func mustJSON(value any) string {
	data, _ := json.Marshal(value)
	return string(data)
}
