// Package run starts other programs: quietly when only the result matters, attached when the user should see them.
package run

import (
	"bytes"
	"os"
	"os/exec"
	"strings"
)

// Output runs a command and returns its combined output, trimmed.
func Output(dir string, name string, args ...string) (string, error) {
	cmd := exec.Command(name, args...)
	cmd.Dir = dir
	var out bytes.Buffer
	cmd.Stdout = &out
	cmd.Stderr = &out
	err := cmd.Run()
	return strings.TrimSpace(out.String()), err
}

// Attached runs a command with the user's terminal, for commands that print progress or ask questions.
func Attached(dir string, name string, args ...string) error {
	cmd := exec.Command(name, args...)
	cmd.Dir = dir
	cmd.Stdin = os.Stdin
	cmd.Stdout = os.Stdout
	cmd.Stderr = os.Stderr
	return cmd.Run()
}

func Exists(name string) bool {
	_, err := exec.LookPath(name)
	return err == nil
}
