package chat

import (
	"errors"
	"net/url"
	"regexp"
	"strings"
)

const (
	// ProtocolCompletions is OpenAI Chat Completions.
	ProtocolCompletions = "openai-completions"
	// ProtocolResponses is OpenAI Responses. It is recognized and not sent yet.
	ProtocolResponses = "openai-responses"
	// ProtocolAnthropic is Anthropic Messages. It is recognized and not sent yet.
	ProtocolAnthropic = "anthropic-messages"
	// ProtocolGemini is Gemini generateContent. It is recognized and not sent yet.
	ProtocolGemini = "google-generative-ai"
)

// notSent is the note for a protocol this round does not call.
const notSent = "这条协议认出来了，这一轮还不能发。"

var modelID = regexp.MustCompile(`^[A-Za-z0-9_.\-:/]{1,128}$`)

// NormalizeProtocol accepts the four gateway protocols.
// An empty value is Chat Completions, so an old settings file stays valid.
func NormalizeProtocol(raw string) (string, error) {
	switch strings.TrimSpace(raw) {
	case "", ProtocolCompletions:
		return ProtocolCompletions, nil
	case ProtocolResponses, ProtocolAnthropic, ProtocolGemini:
		return strings.TrimSpace(raw), nil
	default:
		return "", errors.New("协议无法识别。")
	}
}

// NormalizeBaseURL keeps https, and http only for localhost or 127.0.0.1.
// The hash, query, and trailing slashes are dropped.
func NormalizeBaseURL(raw string) (string, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return "", errors.New("先填写网关地址。")
	}
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Host == "" || parsed.Scheme == "" {
		return "", errors.New("网关地址无法识别。")
	}
	if parsed.User != nil {
		return "", errors.New("地址里不要写密钥。")
	}
	host := parsed.Hostname()
	local := host == "localhost" || host == "127.0.0.1"
	if parsed.Scheme != "https" && !(parsed.Scheme == "http" && local) {
		return "", errors.New("地址要用 https。")
	}
	path := strings.TrimRight(parsed.EscapedPath(), "/")
	return strings.TrimRight(parsed.Scheme+"://"+parsed.Host+path, "/"), nil
}

// NormalizeModel checks a model id.
func NormalizeModel(raw string) (string, error) {
	if strings.TrimSpace(raw) == "" {
		return "", errors.New("先填写模型 ID。")
	}
	modelName := strings.TrimSpace(raw)
	if !modelID.MatchString(modelName) {
		return "", errors.New("模型 ID 只能用字母、数字、点、横线、下划线、冒号和斜线。")
	}
	return modelName, nil
}
