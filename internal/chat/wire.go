package chat

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/cloudwego/eino/components/model"
	"github.com/cloudwego/eino/schema"
)

// wireClient does not follow redirects, so a gateway cannot move the key to another host.
var wireClient = &http.Client{CheckRedirect: func(*http.Request, []*http.Request) error {
	return http.ErrUseLastResponse
}}

// wireModel speaks one of the three protocols other than Chat Completions.
type wireModel struct {
	protocol string
	base     string
	model    string
	key      string
}

func openWire(protocol, base, modelName, key string) model.ToolCallingChatModel {
	return &wireModel{protocol: protocol, base: base, model: modelName, key: key}
}

func (m *wireModel) WithTools([]*schema.ToolInfo) (model.ToolCallingChatModel, error) {
	return m, nil
}

func (m *wireModel) Generate(ctx context.Context, input []*schema.Message, opts ...model.Option) (*schema.Message, error) {
	stream, err := m.Stream(ctx, input, opts...)
	if err != nil {
		return nil, err
	}
	defer stream.Close()
	var built strings.Builder
	for {
		chunk, err := stream.Recv()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			if built.Len() == 0 {
				return nil, err
			}
			return &schema.Message{Role: schema.Assistant, Content: built.String()}, err
		}
		if chunk != nil {
			built.WriteString(chunk.Content)
		}
	}
	return &schema.Message{Role: schema.Assistant, Content: built.String()}, nil
}

func (m *wireModel) Stream(ctx context.Context, input []*schema.Message, _ ...model.Option) (*schema.StreamReader[*schema.Message], error) {
	prompt, image := textAndImage(input)
	reader, writer := schema.Pipe[*schema.Message](8)
	go func() {
		defer writer.Close()
		err := m.pull(ctx, prompt, image, func(delta string) {
			if delta == "" {
				return
			}
			_ = writer.Send(&schema.Message{Role: schema.Assistant, Content: delta}, nil)
		})
		if err != nil && ctx.Err() == nil {
			_ = writer.Send(nil, err)
		}
	}()
	return reader, nil
}

func textAndImage(input []*schema.Message) (string, *Image) {
	var prompt string
	var image *Image
	for _, message := range input {
		if message == nil || message.Role != schema.User {
			continue
		}
		if message.Content != "" {
			prompt = message.Content
		}
		for _, part := range message.UserInputMultiContent {
			if part.Type == schema.ChatMessagePartTypeText && part.Text != "" {
				prompt = part.Text
			}
			if part.Type == schema.ChatMessagePartTypeImageURL && part.Image != nil && part.Image.Base64Data != nil {
				image = &Image{MIMEType: part.Image.MIMEType, Data: *part.Image.Base64Data}
			}
		}
	}
	return prompt, image
}

func (m *wireModel) pull(ctx context.Context, prompt string, image *Image, emit func(string)) error {
	url, header, body, err := m.request(prompt, image)
	if err != nil {
		return err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewReader(body))
	if err != nil {
		return errors.New("模型没有写完。")
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "text/event-stream")
	for key, value := range header {
		req.Header.Set(key, value)
	}
	resp, err := wireClient.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return ctx.Err()
		}
		return errors.New("没有连上模型。")
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return statusError(resp)
	}
	if strings.Contains(strings.ToLower(resp.Header.Get("Content-Type")), "text/event-stream") {
		return readSSE(resp.Body, func(event, data string) error {
			emit(deltaOf(m.protocol, event, data))
			return nil
		})
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return errors.New("模型没有写完。")
	}
	emit(textOf(m.protocol, raw))
	return nil
}

func (m *wireModel) request(prompt string, image *Image) (string, map[string]string, []byte, error) {
	switch m.protocol {
	case ProtocolResponses:
		body, err := json.Marshal(responsesBody(m.model, prompt, image))
		return joinURL(m.base, "responses"), map[string]string{"Authorization": "Bearer " + m.key}, body, err
	case ProtocolAnthropic:
		body, err := json.Marshal(anthropicBody(m.model, prompt, image))
		path := "v1/messages"
		if strings.HasSuffix(strings.TrimRight(m.base, "/"), "/v1") {
			path = "messages"
		}
		return joinURL(m.base, path), map[string]string{
			"x-api-key":         m.key,
			"anthropic-version": "2023-06-01",
		}, body, err
	case ProtocolGemini:
		body, err := json.Marshal(geminiBody(prompt, image))
		name := strings.TrimPrefix(m.model, "models/")
		path := "models/" + name + ":streamGenerateContent?alt=sse"
		return joinURL(m.base, path), map[string]string{"x-goog-api-key": m.key}, body, err
	default:
		return "", nil, nil, errors.New("协议无法识别。")
	}
}

func joinURL(base, path string) string {
	return strings.TrimRight(base, "/") + "/" + strings.TrimLeft(path, "/")
}

func responsesBody(modelName, prompt string, image *Image) any {
	body := map[string]any{
		"model":             modelName,
		"max_output_tokens": maxTokens,
		"stream":            true,
	}
	if image == nil {
		body["input"] = prompt
		return body
	}
	body["input"] = []any{map[string]any{
		"role": "user",
		"content": []any{
			map[string]any{"type": "input_text", "text": prompt},
			map[string]any{"type": "input_image", "image_url": "data:" + image.MIMEType + ";base64," + image.Data},
		},
	}}
	return body
}

func anthropicBody(modelName, prompt string, image *Image) any {
	var content any = prompt
	if image != nil {
		content = []any{
			map[string]any{"type": "text", "text": prompt},
			map[string]any{"type": "image", "source": map[string]any{
				"type": "base64", "media_type": image.MIMEType, "data": image.Data,
			}},
		}
	}
	return map[string]any{
		"model":      modelName,
		"max_tokens": maxTokens,
		"stream":     true,
		"messages":   []any{map[string]any{"role": "user", "content": content}},
	}
}

func geminiBody(prompt string, image *Image) any {
	parts := []any{map[string]any{"text": prompt}}
	if image != nil {
		parts = append(parts, map[string]any{"inline_data": map[string]any{
			"mime_type": image.MIMEType, "data": image.Data,
		}})
	}
	return map[string]any{
		"contents":         []any{map[string]any{"role": "user", "parts": parts}},
		"generationConfig": map[string]any{"maxOutputTokens": maxTokens},
	}
}

func statusError(resp *http.Response) error {
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 512))
	snippet := strings.TrimSpace(string(raw))
	if snippet == "" {
		return errors.New("模型没有写完。")
	}
	runes := []rune(snippet)
	if len(runes) > 180 {
		snippet = string(runes[:180])
	}
	if !utf8.ValidString(snippet) {
		return errors.New("模型没有写完。")
	}
	return errors.New("模型没有写完。" + snippet)
}

func readSSE(r io.Reader, emit func(event, data string) error) error {
	scanner := bufio.NewScanner(r)
	scanner.Buffer(make([]byte, 64*1024), 1<<20)
	var event, data strings.Builder
	flush := func() error {
		if data.Len() == 0 && event.Len() == 0 {
			return nil
		}
		err := emit(event.String(), data.String())
		event.Reset()
		data.Reset()
		return err
	}
	for scanner.Scan() {
		line := scanner.Text()
		if line == "" {
			if err := flush(); err != nil {
				return err
			}
			continue
		}
		if strings.HasPrefix(line, ":") {
			continue
		}
		field, value, _ := strings.Cut(line, ":")
		value = strings.TrimPrefix(value, " ")
		switch field {
		case "event":
			event.WriteString(value)
		case "data":
			if data.Len() > 0 {
				data.WriteByte('\n')
			}
			data.WriteString(value)
		}
	}
	if err := scanner.Err(); err != nil {
		return errors.New("模型没有写完。")
	}
	return flush()
}

func deltaOf(protocol, event, data string) string {
	if data == "" || data == "[DONE]" {
		return ""
	}
	var payload map[string]any
	if json.Unmarshal([]byte(data), &payload) != nil {
		return ""
	}
	switch protocol {
	case ProtocolAnthropic:
		if event != "" && event != "content_block_delta" {
			return ""
		}
		delta, _ := payload["delta"].(map[string]any)
		text, _ := delta["text"].(string)
		return text
	case ProtocolResponses:
		if event != "" && event != "response.output_text.delta" {
			return ""
		}
		text, _ := payload["delta"].(string)
		return text
	case ProtocolGemini:
		return geminiText(payload)
	default:
		return ""
	}
}

func textOf(protocol string, raw []byte) string {
	var payload map[string]any
	if json.Unmarshal(raw, &payload) != nil {
		return ""
	}
	switch protocol {
	case ProtocolGemini:
		return geminiText(payload)
	case ProtocolResponses:
		if text, _ := payload["output_text"].(string); text != "" {
			return text
		}
	case ProtocolAnthropic:
		blocks, _ := payload["content"].([]any)
		var built strings.Builder
		for _, block := range blocks {
			item, _ := block.(map[string]any)
			text, _ := item["text"].(string)
			built.WriteString(text)
		}
		return built.String()
	}
	return ""
}

func geminiText(payload map[string]any) string {
	candidates, _ := payload["candidates"].([]any)
	var built strings.Builder
	for _, candidate := range candidates {
		item, _ := candidate.(map[string]any)
		content, _ := item["content"].(map[string]any)
		parts, _ := content["parts"].([]any)
		for _, part := range parts {
			row, _ := part.(map[string]any)
			text, _ := row["text"].(string)
			built.WriteString(text)
		}
	}
	return built.String()
}
