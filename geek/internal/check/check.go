// Package check holds small validations that recipes run before doing something hard to undo.
package check

import (
	"regexp"
	"strings"

	"github.com/webgeeks-pl/fire-starter/geek/internal/ui"
)

var pascalCase = regexp.MustCompile(`^[A-Z][A-Za-z0-9]*$`)

// MigrationName keeps migration names readable in `just migrations` and in file names, years later.
func MigrationName(name string) error {
	if pascalCase.MatchString(name) && len(name) <= 80 {
		return nil
	}
	return ui.Errorf("%q isn't a good migration name. Use PascalCase that says what changes, like AddOrders or AddPriceToProduct.%s",
		name, suggestion(name))
}

func suggestion(name string) string {
	words := regexp.MustCompile(`[^A-Za-z0-9]+`).Split(name, -1)
	var out strings.Builder
	for _, word := range words {
		if word != "" {
			out.WriteString(strings.ToUpper(word[:1]) + word[1:])
		}
	}
	if s := out.String(); pascalCase.MatchString(s) {
		return "\nMaybe: " + s
	}
	return ""
}
