package vault

import (
	"crypto/rand"
	"errors"
	"fmt"
	"time"

	"github.com/getsops/sops/v3"
	"github.com/getsops/sops/v3/aes"
	sopsage "github.com/getsops/sops/v3/age"
	"github.com/getsops/sops/v3/config"
	"github.com/getsops/sops/v3/keys"
	"github.com/getsops/sops/v3/stores/json"
	"github.com/getsops/sops/v3/version"
)

var ErrNotRecipient = errors.New("this file isn't encrypted for your key")

func store() *json.Store {
	return json.NewStore(&config.JSONStoreConfig{})
}

// Decrypt returns the plain JSON of a sops file, after checking its MAC so a tampered file is never trusted.
func Decrypt(encrypted []byte, key *Key) ([]byte, error) {
	tree, err := store().LoadEncryptedFile(encrypted)
	if err != nil {
		return nil, fmt.Errorf("not a sops file: %w", err)
	}
	dataKey, err := dataKey(tree.Metadata, key)
	if err != nil {
		return nil, err
	}
	cipher := aes.NewCipher()
	computed, err := tree.Decrypt(dataKey, cipher)
	if err != nil {
		return nil, err
	}
	stored, err := cipher.Decrypt(tree.Metadata.MessageAuthenticationCode, dataKey,
		tree.Metadata.LastModified.Format(time.RFC3339))
	if err != nil || stored != computed {
		return nil, errors.New("the file was changed outside sops (its MAC doesn't match); refusing to use it")
	}
	return store().EmitPlainFile(tree.Branches)
}

func dataKey(metadata sops.Metadata, key *Key) ([]byte, error) {
	var identities sopsage.ParsedIdentities
	if err := identities.Import(key.Identities...); err != nil {
		return nil, err
	}
	for _, group := range metadata.KeyGroups {
		for _, master := range group {
			ageKey, ok := master.(*sopsage.MasterKey)
			if !ok {
				continue
			}
			identities.ApplyToMasterKey(ageKey)
			if data, err := ageKey.Decrypt(); err == nil {
				return data, nil
			}
		}
	}
	return nil, ErrNotRecipient
}

// Encrypt encrypts plain JSON for every recipient with a fresh data key, the way `sops --encrypt` does.
func Encrypt(plain []byte, recipients []string) ([]byte, error) {
	if len(recipients) == 0 {
		return nil, errors.New("no members to encrypt for")
	}
	branches, err := store().LoadPlainFile(plain)
	if err != nil {
		return nil, fmt.Errorf("not valid JSON: %w", err)
	}
	var group sops.KeyGroup
	for _, recipient := range recipients {
		master, err := sopsage.MasterKeyFromRecipient(recipient)
		if err != nil {
			return nil, fmt.Errorf("member key %s: %w", recipient, err)
		}
		group = append(group, keys.MasterKey(master))
	}
	tree := sops.Tree{
		Branches: branches,
		Metadata: sops.Metadata{
			KeyGroups:         []sops.KeyGroup{group},
			UnencryptedSuffix: sops.DefaultUnencryptedSuffix,
			Version:           version.Version,
		},
	}
	dataKey := make([]byte, 32)
	if _, err := rand.Read(dataKey); err != nil {
		return nil, err
	}
	for _, master := range group {
		if err := master.Encrypt(dataKey); err != nil {
			return nil, err
		}
	}
	cipher := aes.NewCipher()
	mac, err := tree.Encrypt(dataKey, cipher)
	if err != nil {
		return nil, err
	}
	tree.Metadata.LastModified = time.Now().UTC()
	tree.Metadata.MessageAuthenticationCode, err = cipher.Encrypt(mac, dataKey,
		tree.Metadata.LastModified.Format(time.RFC3339))
	if err != nil {
		return nil, err
	}
	return store().EmitEncryptedFile(tree)
}
