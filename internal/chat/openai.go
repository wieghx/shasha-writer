// Package chat builds an Eino chat model for one rewrite turn.
package chat

import (
	"context"
	"errors"
	"strings"

	"github.com/cloudwego/eino-ext/components/model/openai"
	"github.com/cloudwego/eino/components/model"
)

// maxTokens matches the limit the Electron desk sent on one rewrite.
const maxTokens = 4096

// Endpoint is one model route. An empty Protocol is Chat Completions.
type Endpoint struct {
	Protocol string
	BaseURL  string
	Model    string
	APIKey   string
}

// Open returns a chat model for Chat Completions.
// The other three protocols are checked and then refused, so they are not sent as completions.
// It does not call the network.
func Open(ctx context.Context, endpoint Endpoint) (model.ToolCallingChatModel, error) {
	if strings.TrimSpace(endpoint.APIKey) == "" {
		return nil, errors.New("还没有接上模型。")
	}
	if strings.TrimSpace(endpoint.Model) == "" {
		return nil, errors.New("还没有选择模型。")
	}
	protocol, err := NormalizeProtocol(endpoint.Protocol)
	if err != nil {
		return nil, err
	}
	base, err := NormalizeBaseURL(endpoint.BaseURL)
	if err != nil {
		return nil, err
	}
	modelName, err := NormalizeModel(endpoint.Model)
	if err != nil {
		return nil, err
	}
	if protocol != ProtocolCompletions {
		return nil, errors.New(notSent)
	}
	limit := maxTokens
	chatModel, err := openai.NewChatModel(ctx, &openai.ChatModelConfig{
		APIKey:    endpoint.APIKey,
		BaseURL:   base,
		Model:     modelName,
		MaxTokens: &limit,
	})
	if err != nil {
		return nil, err
	}
	return chatModel, nil
}

// OpenAICompatible returns a Chat Completions model. It does not call the network.
func OpenAICompatible(ctx context.Context, endpoint Endpoint) (model.ToolCallingChatModel, error) {
	endpoint.Protocol = ProtocolCompletions
	return Open(ctx, endpoint)
}
