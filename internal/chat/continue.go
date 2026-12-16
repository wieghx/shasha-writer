package chat

import (
	"context"
	"errors"
	"strings"

	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
)

// Complete sends one prompt and returns the assistant text.
func Complete(ctx context.Context, chatModel model.BaseChatModel, prompt string) (string, error) {
	message, err := chatModel.Generate(ctx, []*schema.Message{{Role: schema.User, Content: prompt}})
	if err != nil {
		return "", err
	}
	if message == nil || strings.TrimSpace(message.Content) == "" {
		return "", errors.New("模型没有写出文字。")
	}
	return strings.TrimSpace(message.Content), nil
}

// ContinueFrom builds a chat model and asks it to continue the manuscript.
func ContinueFrom(ctx context.Context, endpoint Endpoint, manuscript, outline, beat, characters string) (string, error) {
	chatModel, err := OpenAICompatible(ctx, endpoint)
	if err != nil {
		return "", err
	}
	return Complete(ctx, chatModel, ContinuePrompt(manuscript, outline, beat, characters))
}
