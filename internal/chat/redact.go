package chat

import (
	"regexp"
	"sort"
	"strings"
)

var (
	skToken = regexp.MustCompile(`sk-[A-Za-z0-9_-]{8,}`)
	bearer  = regexp.MustCompile(`(?i)Bearer\s+\S+`)
	missing = regexp.MustCompile(`(?i)MISSING_CREDENTIAL|no API key`)
)

// Redact hides secrets, sk- tokens, and bearer tokens, then keeps 500 runes.
func Redact(text string, secrets []string) string {
	ranked := make([]string, 0, len(secrets))
	for _, secret := range secrets {
		if len(secret) >= 6 {
			ranked = append(ranked, secret)
		}
	}
	sort.Slice(ranked, func(i, j int) bool { return len(ranked[i]) > len(ranked[j]) })
	for _, secret := range ranked {
		text = strings.ReplaceAll(text, secret, "•••")
	}
	text = skToken.ReplaceAllString(text, "sk-•••")
	text = bearer.ReplaceAllString(text, "Bearer •••")
	runes := []rune(text)
	if len(runes) > 500 {
		text = string(runes[:500])
	}
	return text
}
