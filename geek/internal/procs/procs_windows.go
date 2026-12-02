//go:build windows

package procs

import (
	"os/exec"
	"strconv"
)

func Command(line string) *exec.Cmd {
	return exec.Command("cmd", "/C", line)
}

// Windows can't send Ctrl+C to another console's process tree, and a polite taskkill is ignored by console
// programs, so stopping is forceful straight away.
func Stop(cmd *exec.Cmd) {
	Kill(cmd)
}

func Kill(cmd *exec.Cmd) {
	if cmd.Process == nil {
		return
	}
	_ = exec.Command("taskkill", "/T", "/F", "/PID", strconv.Itoa(cmd.Process.Pid)).Run()
}
