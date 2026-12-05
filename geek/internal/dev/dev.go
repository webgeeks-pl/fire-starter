// Package dev implements `geek dev` (everything at once) and `geek wait` (until a URL answers).
package dev

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/webgeeks-pl/fire-starter/geek/internal/procs"
	"github.com/webgeeks-pl/fire-starter/geek/internal/project"
	"github.com/webgeeks-pl/fire-starter/geek/internal/ui"
)

type running struct {
	name string
	cmd  *exec.Cmd
	done chan error
}

func Run(p *project.Project) error {
	steps := p.Config.Dev
	if len(steps) == 0 {
		return ui.Errorf("geek.json has no \"dev\" steps.")
	}
	if missing := unsyncedSecrets(p); len(missing) > 0 {
		ui.Warn("Not synced yet: %s. Run  just secrets-sync  if something fails to start.", strings.Join(missing, ", "))
	}

	width := 0
	for _, step := range steps {
		width = max(width, len(step.Name))
	}
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer cancel()

	// Deferred first, so it runs last: the site's logs end before its containers are stopped.
	var stops []func()
	defer func() {
		for i := len(stops) - 1; i >= 0; i-- {
			stops[i]()
		}
	}()

	var started []*running
	var output sync.Mutex
	stopAll := func() {
		for i := len(started) - 1; i >= 0; i-- {
			procs.Stop(started[i].cmd)
		}
		deadline := time.After(10 * time.Second)
		for _, proc := range started {
			select {
			case <-proc.done:
			case <-deadline:
				procs.Kill(proc.cmd)
			}
		}
	}
	defer stopAll()

	for index, step := range steps {
		label := ui.Label(index, fmt.Sprintf("%-*s │ ", width, step.Name))
		if step.Stop != "" {
			// Registered before starting, so a start that fails halfway is cleaned up too.
			stops = append(stops, func() {
				ui.Info("%s%s", label, ui.Dim("stopping"))
				cmd := procs.Command(step.Stop)
				cmd.Dir = p.Path(step.Cwd)
				if out, err := cmd.CombinedOutput(); err != nil {
					printLines(label, string(out), &output)
				}
			})
		}
		if step.KeepRunning || step.Stop != "" {
			// Runs to completion (e.g. docker compose up -d --wait). Without a stop command it's left running:
			// restarting a database on every `just dev` is slow, and its data must survive Ctrl+C anyway.
			ui.Info("%s%s", label, ui.Dim("starting"))
			cmd := procs.Command(step.Run)
			cmd.Dir = p.Path(step.Cwd)
			out, err := cmd.CombinedOutput()
			if err != nil {
				printLines(label, string(out), &output)
				return ui.Errorf("%s didn't start. Run  just doctor  to find out why.", step.Name)
			}
			if step.Stop != "" {
				ui.Info("%s%s", label, ui.Green("ready"))
			} else {
				ui.Info("%s%s", label, ui.Green("ready (keeps running after Ctrl+C)"))
			}
			continue
		}

		proc, err := start(p, step, label, &output)
		if err != nil {
			return err
		}
		started = append(started, proc)
		if step.Ready == "" {
			continue
		}
		if err := waitReady(ctx, step.Ready, proc, 3*time.Minute); err != nil {
			if ctx.Err() != nil {
				return nil
			}
			return ui.Errorf("%s didn't become ready at %s: %v. See its output above, or run  just doctor", step.Name, step.Ready, err)
		}
		ui.Info("%s%s", label, ui.Green("ready at "+step.Ready))
	}

	ui.Info(ui.Dim("Everything is running. Ctrl+C stops it."))
	exited := make(chan string, len(started))
	for _, proc := range started {
		go func() {
			<-proc.done
			exited <- proc.name
		}()
	}
	select {
	case <-ctx.Done():
		ui.Info("\nStopping…")
		return nil
	case name := <-exited:
		return ui.Errorf("%s stopped, so everything else was stopped too. See its output above.", name)
	}
}

func start(p *project.Project, step project.DevStep, label string, output *sync.Mutex) (*running, error) {
	cmd := procs.Command(step.Run)
	cmd.Dir = p.Path(step.Cwd)
	// Colours survive the pipe; without this most tools turn them off when not writing to a terminal.
	cmd.Env = append(os.Environ(), "FORCE_COLOR=1", "DOTNET_SYSTEM_CONSOLE_ALLOW_ANSI_COLOR_REDIRECTION=1")
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return nil, err
	}
	cmd.Stderr = cmd.Stdout
	if err := cmd.Start(); err != nil {
		return nil, ui.Errorf("Couldn't start %s (%s): %v", step.Name, step.Run, err)
	}
	proc := &running{name: step.Name, cmd: cmd, done: make(chan error, 1)}
	go func() {
		pipe(label, stdout, output)
		proc.done <- cmd.Wait()
		close(proc.done)
	}()
	return proc, nil
}

func pipe(label string, reader io.Reader, output *sync.Mutex) {
	scanner := bufio.NewScanner(reader)
	scanner.Buffer(make([]byte, 64*1024), 1024*1024)
	for scanner.Scan() {
		output.Lock()
		fmt.Println(label + scanner.Text())
		output.Unlock()
	}
}

func printLines(label, text string, output *sync.Mutex) {
	for _, line := range strings.Split(strings.TrimRight(text, "\n"), "\n") {
		output.Lock()
		fmt.Println(label + line)
		output.Unlock()
	}
}

func waitReady(ctx context.Context, url string, proc *running, timeout time.Duration) error {
	deadline := time.After(timeout)
	client := http.Client{Timeout: 2 * time.Second}
	for {
		if responds(client, url) {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-deadline:
			return fmt.Errorf("no answer after %s", timeout)
		case <-proc.done:
			return fmt.Errorf("it exited")
		case <-time.After(500 * time.Millisecond):
		}
	}
}

// responds treats any non-5xx answer as up: a 404 still proves the server is listening.
func responds(client http.Client, url string) bool {
	resp, err := client.Get(url)
	if err != nil {
		return false
	}
	resp.Body.Close()
	return resp.StatusCode < 500
}

func Wait(url string, timeout time.Duration) error {
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
	defer cancel()
	proc := &running{done: make(chan error)}
	if err := waitReady(ctx, url, proc, timeout); err != nil {
		return ui.Errorf("%s: %v", url, err)
	}
	return nil
}

func unsyncedSecrets(p *project.Project) []string {
	var missing []string
	for _, target := range p.Config.Secrets.Targets {
		if target.Path != "" && !p.Exists(target.Path) {
			missing = append(missing, target.Path)
		}
	}
	return missing
}
