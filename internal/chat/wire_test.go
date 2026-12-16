package chat

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/cloudwego/eino/schema"
)

func TestWireStreamsEachProtocol(t *testing.T) {
	var gotPath, gotAuth, gotKey, gotVersion string
	var gotBody string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		gotPath = r.URL.RequestURI()
		gotAuth = r.Header.Get("Authorization")
		gotKey = r.Header.Get("x-api-key")
		if gotKey == "" {
			gotKey = r.Header.Get("x-goog-api-key")
		}
		gotVersion = r.Header.Get("anthropic-version")
		raw, _ := io.ReadAll(r.Body)
		gotBody = string(raw)
		w.Header().Set("Content-Type", "text/event-stream")
		switch {
		case strings.Contains(r.URL.Path, "messages"):
			io.WriteString(w, "event: content_block_delta\ndata: {\"delta\":{\"type\":\"text_delta\",\"text\":\"潮\"}}\n\n")
			io.WriteString(w, "event: content_block_delta\ndata: {\"delta\":{\"type\":\"text_delta\",\"text\":\"来了\"}}\n\n")
		case strings.Contains(r.URL.Path, "responses"):
			io.WriteString(w, "event: response.output_text.delta\ndata: {\"delta\":\"潮\"}\n\n")
			io.WriteString(w, "event: response.output_text.delta\ndata: {\"delta\":\"来了\"}\n\n")
		default:
			io.WriteString(w, "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"潮\"}]}}]}\n\n")
			io.WriteString(w, "data: {\"candidates\":[{\"content\":{\"parts\":[{\"text\":\"来了\"}]}}]}\n\n")
		}
	}))
	defer server.Close()

	cases := []struct {
		protocol string
		path     string
		header   string
	}{
		{ProtocolResponses, "/responses", "bearer"},
		{ProtocolAnthropic, "/v1/messages", "x-api-key"},
		{ProtocolGemini, "/models/gemini-2.5-flash:streamGenerateContent?alt=sse", "x-goog-api-key"},
	}
	for _, item := range cases {
		t.Run(item.protocol, func(t *testing.T) {
			gotPath, gotAuth, gotKey, gotVersion, gotBody = "", "", "", "", ""
			modelName := "demo"
			if item.protocol == ProtocolGemini {
				modelName = "gemini-2.5-flash"
			}
			text, err := Generate(context.Background(), Endpoint{
				Protocol: item.protocol,
				BaseURL:  server.URL,
				Model:    modelName,
				APIKey:   "sk-test-abcdefghijklmnopqrstuvwxyz123456",
			}, "往下写", &Image{MIMEType: "image/png", Data: "aGk="}, nil)
			if err != nil {
				t.Fatal(err)
			}
			if text != "潮来了" {
				t.Fatalf("text %q", text)
			}
			if gotPath != item.path {
				t.Fatalf("path %s", gotPath)
			}
			if strings.Contains(gotBody, "chat/completions") {
				t.Fatalf("sent as completions: %s", gotBody)
			}
			if !strings.Contains(gotBody, "aGk=") {
				t.Fatalf("image missing %s", gotBody)
			}
			switch item.header {
			case "bearer":
				if gotAuth != "Bearer sk-test-abcdefghijklmnopqrstuvwxyz123456" {
					t.Fatalf("auth %q", gotAuth)
				}
			default:
				if gotKey != "sk-test-abcdefghijklmnopqrstuvwxyz123456" {
					t.Fatalf("key header %q", gotKey)
				}
			}
			if item.protocol == ProtocolAnthropic && gotVersion != "2023-06-01" {
				t.Fatalf("version %q", gotVersion)
			}
		})
	}
}

func TestWireKeepsAPartialWhenCancelled(t *testing.T) {
	started := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		io.WriteString(w, "event: response.output_text.delta\ndata: {\"delta\":\"半截\"}\n\n")
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
		close(started)
		<-r.Context().Done()
	}))
	defer server.Close()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	result, err := Run(ctx, func(ctx context.Context, prompt string, image *Image, report func(string)) (string, error) {
		return Generate(ctx, Endpoint{
			Protocol: ProtocolResponses,
			BaseURL:  server.URL,
			Model:    "demo",
			APIKey:   "sk-test",
		}, prompt, image, func(text string) {
			report(text)
			cancel()
		})
	}, Turn{Kind: KindContinue, Before: "海边", Model: "gpt-4o"}, nil)
	<-started
	if err != nil {
		t.Fatal(err)
	}
	if !result.Stopped || result.Text != "半截" {
		t.Fatalf("result %+v", result)
	}
}

func TestOpenResponsesDoesNotPretendToBeCompletions(t *testing.T) {
	chatModel, err := Open(context.Background(), Endpoint{
		Protocol: ProtocolResponses,
		BaseURL:  "https://api.example.com/v1",
		Model:    "demo",
		APIKey:   "sk-test",
	})
	if err != nil || chatModel == nil {
		t.Fatal(err)
	}
	_, ok := chatModel.(*wireModel)
	if !ok {
		t.Fatalf("model %T", chatModel)
	}
	message := userMessage("看", nil)
	if message.Role != schema.User {
		t.Fatal(message.Role)
	}
}
