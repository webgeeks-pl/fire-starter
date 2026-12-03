package project

import (
	"slices"
	"testing"
)

func TestExecUsesTheProjectsPackageManager(t *testing.T) {
	cases := map[string][]string{
		"":     {"pnpm", "exec", "prettier", "x"},
		"pnpm": {"pnpm", "exec", "prettier", "x"},
		"npm":  {"npm", "exec", "--no", "--", "prettier", "x"},
		"yarn": {"yarn", "exec", "prettier", "x"},
		"bun":  {"bun", "run", "prettier", "x"},
	}
	for pm, want := range cases {
		p := &Project{Config: Config{PackageManager: pm}}
		if got := p.Exec("prettier", "x"); !slices.Equal(got, want) {
			t.Errorf("%q: got %v, want %v", pm, got, want)
		}
	}
}
