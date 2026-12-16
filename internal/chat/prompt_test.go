package chat

import (
	"context"
	"strings"
	"testing"

	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
)

func TestContinuePromptUsesTheManuscriptAsWhatCameBefore(t *testing.T) {
	prompt := ContinuePrompt("海边有灯。", "总纲", "", "")
	if !strings.Contains(prompt, "海边有灯。") || !strings.Contains(prompt, "总纲") || !strings.Contains(prompt, "（还没有章纲）") {
		t.Fatalf("prompt %s", prompt)
	}
}

type stub struct {
	got string
}

func (s *stub) Generate(_ context.Context, in []*schema.Message, _ ...model.Option) (*schema.Message, error) {
	s.got = in[0].Content
	return &schema.Message{Role: schema.Assistant, Content: "潮来了。"}, nil
}

func (s *stub) Stream(context.Context, []*schema.Message, ...model.Option) (*schema.StreamReader[*schema.Message], error) {
	return nil, nil
}

func TestCompleteReturnsAssistantText(t *testing.T) {
	modelStub := &stub{}
	text, err := Complete(context.Background(), modelStub, "写下去")
	if err != nil || text != "潮来了。" || modelStub.got != "写下去" {
		t.Fatalf("text %q err %v got %q", text, err, modelStub.got)
	}
}
