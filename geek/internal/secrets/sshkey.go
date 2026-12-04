package secrets

import (
	"crypto/ed25519"
	"crypto/rand"
	"encoding/json"
	"encoding/pem"
	"strings"

	"golang.org/x/crypto/ssh"
)

// DeployTarget marks secrets only deploys use, such as SSH access to a hosting account: they go to GitHub with
// secrets-push and never onto developers' machines.
const DeployTarget = "deploy"

const (
	sshKey       = "SSH_KEY"
	sshPublicKey = "SSH_PUBLIC_KEY"
)

// newSSHKey makes an ed25519 key pair: the private key in OpenSSH format, and the public key as one
// authorized_keys line.
func newSSHKey(comment string) (string, string, error) {
	public, private, err := ed25519.GenerateKey(rand.Reader)
	if err != nil {
		return "", "", err
	}
	block, err := ssh.MarshalPrivateKey(private, comment)
	if err != nil {
		return "", "", err
	}
	sshPublic, err := ssh.NewPublicKey(public)
	if err != nil {
		return "", "", err
	}
	line := strings.TrimSpace(string(ssh.MarshalAuthorizedKey(sshPublic))) + " " + comment
	return string(pem.EncodeToMemory(block)), line, nil
}

// publicKeyOf returns SSH_PUBLIC_KEY from a secrets file, if it has one.
func publicKeyOf(plain []byte) string {
	var values map[string]any
	if json.Unmarshal(plain, &values) != nil {
		return ""
	}
	public, _ := values[sshPublicKey].(string)
	return public
}

// fillSSHKey puts a new key pair into an empty SSH_KEY: in a new environment, or in place of a key that may have
// leaked, which someone emptied to get a new one.
func fillSSHKey(plain []byte, comment string) ([]byte, error) {
	var values map[string]any
	if json.Unmarshal(plain, &values) != nil {
		return plain, nil
	}
	if key, ok := values[sshKey].(string); !ok || key != "" {
		return plain, nil
	}
	private, public, err := newSSHKey(comment)
	if err != nil {
		return nil, err
	}
	values[sshKey] = private
	values[sshPublicKey] = public
	return json.MarshalIndent(values, "", "\t")
}
