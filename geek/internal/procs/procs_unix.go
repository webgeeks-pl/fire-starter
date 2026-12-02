//go:build !windows

// Package procs starts shell commands so that they, and everything they start, can be stopped together.
package procs

import (
	"os/exec"
	"syscall"
)

func Command(line string) *exec.Cmd {
	cmd := exec.Command("sh", "-c", line)
	// Own process group: pnpm, dotnet watch and ng each start children, and Ctrl+C must stop all of them.
	cmd.SysProcAttr = &syscall.SysProcAttr{Setpgid: true}
	return cmd
}

// Stop sends what Ctrl+C would: dev servers like dotnet watch only shut down cleanly on SIGINT.
func Stop(cmd *exec.Cmd) {
	if cmd.Process == nil {
		return
	}
	_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGINT)
}

func Kill(cmd *exec.Cmd) {
	if cmd.Process == nil {
		return
	}
	_ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL)
}
