package chat

import "testing"

func TestApplyMentionPicksTheRole(t *testing.T) {
	roles := []Role{{Mention: "林", Brief: "短"}, {Mention: "林夏", Brief: "海边的人", Model: "gpt-4o"}}
	rest, brief, model := ApplyMention("请 @林夏 写轻一点", roles)
	if rest != "请 写轻一点" {
		t.Fatalf("rest %q", rest)
	}
	if brief != "海边的人" || model != "gpt-4o" {
		t.Fatalf("brief %q model %q", brief, model)
	}
	rest, brief, model = ApplyMention("不用角色", roles)
	if rest != "不用角色" || brief != "" || model != "" {
		t.Fatalf("rest %q brief %q model %q", rest, brief, model)
	}
}
