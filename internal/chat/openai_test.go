package chat

import (
	"context"
	"testing"
)

func TestOpenAICompatibleRejectsAMissingKey(t *testing.T) {
	_, err := OpenAICompatible(context.Background(), Endpoint{
		BaseURL: "https://api.example.com/v1",
		Model:   "demo",
	})
	if err == nil || err.Error() != "还没有接上模型。" {
		t.Fatalf("err %v", err)
	}
}

func TestOpenAICompatibleRejectsABadURL(t *testing.T) {
	_, err := OpenAICompatible(context.Background(), Endpoint{
		BaseURL: "http://user:secret@api.example.com/v1",
		Model:   "demo",
		APIKey:  "sk-test",
	})
	if err == nil || err.Error() != "地址里不要写密钥。" {
		t.Fatalf("err %v", err)
	}
}

func TestOpenRefusesResponsesInsteadOfSendingCompletions(t *testing.T) {
	_, err := Open(context.Background(), Endpoint{
		Protocol: ProtocolResponses,
		BaseURL:  "https://api.example.com/v1",
		Model:    "demo",
		APIKey:   "sk-test",
	})
	if err == nil || err.Error() != "这条协议认出来了，这一轮还不能发。" {
		t.Fatalf("err %v", err)
	}
}

func TestOpenAllowsLocalHTTP(t *testing.T) {
	chatModel, err := Open(context.Background(), Endpoint{
		BaseURL: "http://127.0.0.1:11434/v1/",
		Model:   "demo",
		APIKey:  "sk-test",
	})
	if err != nil || chatModel == nil {
		t.Fatal(err)
	}
}

func TestOpenAICompatibleBuildsWithoutARequest(t *testing.T) {
	chatModel, err := OpenAICompatible(context.Background(), Endpoint{
		BaseURL: "https://api.example.com/v1",
		Model:   "demo",
		APIKey:  "sk-test",
	})
	if err != nil || chatModel == nil {
		t.Fatal(err)
	}
}
