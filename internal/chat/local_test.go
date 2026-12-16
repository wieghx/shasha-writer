package chat

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestListModelsReadsOpenAIAndOllama(t *testing.T) {
	mux := http.NewServeMux()
	mux.HandleFunc("/v1/models", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"data":[{"id":"qwen","name":"Qwen"}]}`))
	})
	mux.HandleFunc("/api/tags", func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"models":[{"name":"llama3"}]}`))
	})
	server := httptest.NewServer(mux)
	defer server.Close()
	listed, message, err := ListModels(context.Background(), server.URL+"/v1")
	if err != nil {
		t.Fatal(err)
	}
	if message != "读到模型了。" || len(listed) != 2 {
		t.Fatalf("listed %+v %s", listed, message)
	}
}

func TestListModelsReportsAMissingServer(t *testing.T) {
	_, message, err := ListModels(context.Background(), "http://127.0.0.1:1/v1")
	if err != nil || message != "没有连上。先在这台电脑运行 Ollama，或检查地址。" {
		t.Fatalf("message %q err %v", message, err)
	}
}

func TestListModelsRejectsAPublicHTTPAddress(t *testing.T) {
	_, _, err := ListModels(context.Background(), "http://example.com/v1")
	if err == nil || err.Error() != "地址要用 https。" {
		t.Fatalf("err %v", err)
	}
}
