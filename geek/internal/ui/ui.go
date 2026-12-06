// Package ui prints geek's messages consistently and asks simple questions.
package ui

import (
	"bufio"
	"fmt"
	"os"
	"strings"

	"golang.org/x/term"
)

var color = os.Getenv("NO_COLOR") == "" && isTerminal(os.Stdout)

// isTerminal asks the OS, since a character device isn't always a terminal: /dev/null and NUL are ones too, and
// a script giving geek no input would otherwise be asked questions.
func isTerminal(f *os.File) bool {
	return term.IsTerminal(int(f.Fd()))
}

func paint(code, text string) string {
	if !color {
		return text
	}
	return "\033[" + code + "m" + text + "\033[0m"
}

func Red(text string) string    { return paint("31", text) }
func Green(text string) string  { return paint("32", text) }
func Yellow(text string) string { return paint("33", text) }
func Cyan(text string) string   { return paint("36", text) }
func Dim(text string) string    { return paint("2", text) }
func Bold(text string) string   { return paint("1", text) }

// Palette for labelled output; picked to stay readable on both dark and light terminals.
var labelColors = []string{"36", "35", "33", "32", "34", "91"}

func Label(index int, text string) string {
	return paint(labelColors[index%len(labelColors)], text)
}

func Info(format string, args ...any) { fmt.Printf(format+"\n", args...) }
func Ok(format string, args ...any)   { fmt.Printf(Green("✓ ")+format+"\n", args...) }
func Warn(format string, args ...any) {
	fmt.Fprintf(os.Stderr, Yellow("! ")+format+"\n", args...)
}

// Error is an error whose message is already written for the user, with what to do next.
type Error struct{ Message string }

func (e *Error) Error() string { return e.Message }

func Errorf(format string, args ...any) error {
	return &Error{Message: fmt.Sprintf(format, args...)}
}

// Interactive reports whether someone can answer questions; installs and other side effects need a person.
func Interactive() bool { return isTerminal(os.Stdin) }

var stdin = bufio.NewReader(os.Stdin)

// Confirm asks a yes/no question. Without a terminal it returns the default, so scripts and CI never hang.
func Confirm(question string, defaultYes bool) bool {
	if !isTerminal(os.Stdin) {
		return defaultYes
	}
	hint := "[y/N]"
	if defaultYes {
		hint = "[Y/n]"
	}
	fmt.Printf("%s %s ", question, Dim(hint))
	answer, _ := stdin.ReadString('\n')
	answer = strings.ToLower(strings.TrimSpace(answer))
	if answer == "" {
		return defaultYes
	}
	return answer == "y" || answer == "yes"
}

func Ask(question, defaultValue string) string {
	if !isTerminal(os.Stdin) {
		return defaultValue
	}
	if defaultValue != "" {
		fmt.Printf("%s %s ", question, Dim("("+defaultValue+")"))
	} else {
		fmt.Printf("%s ", question)
	}
	answer, _ := stdin.ReadString('\n')
	answer = strings.TrimSpace(answer)
	if answer == "" {
		return defaultValue
	}
	return answer
}
