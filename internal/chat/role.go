package chat

import (
	"strings"
	"unicode"
	"unicode/utf8"
)

// Role is a voice the desk can call with @称呼.
type Role struct {
	ID      string `json:"id,omitempty"`
	Mention string `json:"mention"`
	Brief   string `json:"brief,omitempty"`
	Model   string `json:"model,omitempty"`
}

// ApplyMention takes the first @称呼 that names a role.
// The mention is removed from the ask. The brief and model go with the turn.
func ApplyMention(ask string, roles []Role) (rest, brief, model string) {
	bestAt := -1
	var best Role
	for _, role := range roles {
		if role.Mention == "" {
			continue
		}
		token := "@" + role.Mention
		at := strings.Index(ask, token)
		if at < 0 {
			continue
		}
		end := at + len(token)
		if end < len(ask) {
			r, _ := utf8.DecodeRuneInString(ask[end:])
			if mentionRune(r) {
				continue
			}
		}
		if bestAt < 0 || at < bestAt || (at == bestAt && len(role.Mention) > len(best.Mention)) {
			bestAt = at
			best = role
		}
	}
	if bestAt < 0 {
		return strings.TrimSpace(ask), "", ""
	}
	token := "@" + best.Mention
	rest = strings.TrimSpace(strings.TrimSpace(ask[:bestAt]) + " " + strings.TrimSpace(ask[bestAt+len(token):]))
	return rest, best.Brief, best.Model
}

func mentionRune(r rune) bool {
	return unicode.IsLetter(r) || unicode.IsNumber(r) || r == '_' || r == '-'
}
