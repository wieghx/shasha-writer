package chat

import "strings"

const (
	beforeLimit = 6000
	noteLimit   = 8000
)

// ContinuePrompt asks for the next passage after the manuscript.
func ContinuePrompt(manuscript, outline, beat, characters string) string {
	lines := []string{
		"接着往下写。没有选中文字，从插入点续。只输出要插入正文的文字。",
		"不要标题，不要解释，不要用引号把整段包起来。",
		"",
		"总纲：",
		orEmpty(cap(outline, noteLimit), "（还没有总纲）"),
		"",
		"章纲：",
		orEmpty(cap(beat, noteLimit), "（还没有章纲）"),
		"",
		"人物：",
		orEmpty(cap(characters, noteLimit), "（还没有人物）"),
		"",
		"插入点前：",
		orEmpty(capEnd(manuscript, beforeLimit), "（没有）"),
		"",
		"选中：",
		"（没有选中）",
		"",
		"插入点后：",
		"（没有）",
	}
	return strings.Join(lines, "\n")
}

// EditPrompt asks for text that replaces the selection.
func EditPrompt(ask, outline, beat, characters, before, selection, after string, hasImage bool) string {
	lines := []string{
		"用户选中了一段正文。按用户的话改它。只输出用来替换选段的文字。",
		"不要标题，不要解释，不要用引号把整段包起来。",
	}
	if hasImage {
		lines = append(lines, "用户附了一张参考图。只根据它写文字，不要输出图片。")
	}
	lines = append(lines,
		"",
		"用户说：",
		orEmpty(cap(ask, 1000), "改得更顺一点。"),
		"",
		"总纲：",
		orEmpty(cap(outline, noteLimit), "（还没有总纲）"),
		"",
		"章纲：",
		orEmpty(cap(beat, noteLimit), "（还没有章纲）"),
		"",
		"人物：",
		orEmpty(cap(characters, noteLimit), "（还没有人物）"),
		"",
		"插入点前：",
		orEmpty(capEnd(before, beforeLimit), "（没有）"),
		"",
		"选中：",
		orEmpty(cap(selection, 8000), "（没有选中）"),
		"",
		"插入点后：",
		orEmpty(cap(after, 2000), "（没有）"),
	)
	return strings.Join(lines, "\n")
}

func orEmpty(value, fallback string) string {
	if strings.TrimSpace(value) == "" {
		return fallback
	}
	return value
}

func cap(value string, max int) string {
	value = strings.TrimSpace(value)
	runes := []rune(value)
	if len(runes) <= max {
		return value
	}
	return string(runes[:max])
}

func capEnd(value string, max int) string {
	value = strings.TrimSpace(value)
	runes := []rune(value)
	if len(runes) <= max {
		return value
	}
	return string(runes[len(runes)-max:])
}
