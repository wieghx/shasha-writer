package chat

import (
	"strings"
	"testing"
)

func TestRedactHidesTheKeyAndTokens(t *testing.T) {
	secret := "sk-test-abcdefghijklmnopqrstuvwxyz123456"
	text := "failed " + secret + " then sk-abcdefgh and Bearer abc.def"
	out := Redact(text, []string{"short", secret})
	if strings.Contains(out, secret) || strings.Contains(out, "abcdefgh") || strings.Contains(out, "abc.def") {
		t.Fatalf("leaked %q", out)
	}
	if !strings.Contains(out, "•••") || !strings.Contains(out, "sk-•••") || !strings.Contains(out, "Bearer •••") {
		t.Fatalf("out %q", out)
	}
	if len([]rune(Redact(strings.Repeat("a", 600), nil))) != 500 {
		t.Fatal("redact did not keep 500 runes")
	}
}
