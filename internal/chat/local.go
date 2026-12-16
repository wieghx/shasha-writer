package chat

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const localDefaultBase = "http://127.0.0.1:11434/v1"

// ListedModel is one model a local or compatible server reported.
type ListedModel struct {
	ID   string
	Name string
}

// ListModels asks the server at rawBase which models it has.
// An empty address uses the local Ollama default.
// A bad address is an error. A server that does not answer returns a message and no error.
func ListModels(ctx context.Context, rawBase string) ([]ListedModel, string, error) {
	base := strings.TrimSpace(rawBase)
	if base == "" {
		base = localDefaultBase
	}
	base, err := NormalizeBaseURL(base)
	if err != nil {
		return nil, "", err
	}
	ctx, cancel := context.WithTimeout(ctx, 4*time.Second)
	defer cancel()
	models := map[string]string{}
	reached := false
	if body, ok := getJSON(ctx, base+"/models"); ok {
		reached = true
		rows, _ := body["data"].([]any)
		for _, row := range rows {
			item, _ := row.(map[string]any)
			addListed(models, item["id"], item["name"])
		}
	}
	if localHost(base) {
		if body, ok := getJSON(ctx, originOf(base)+"/api/tags"); ok {
			reached = true
			rows, _ := body["models"].([]any)
			for _, row := range rows {
				item, _ := row.(map[string]any)
				name, _ := item["name"].(string)
				id, _ := item["model"].(string)
				if name == "" {
					name = id
				}
				addListed(models, name, name)
			}
		}
	}
	if !reached {
		return nil, "没有连上。先在这台电脑运行 Ollama，或检查地址。", nil
	}
	listed := make([]ListedModel, 0, len(models))
	for id, name := range models {
		if len(listed) >= 200 {
			break
		}
		listed = append(listed, ListedModel{ID: id, Name: name})
	}
	sortListed(listed)
	if len(listed) == 0 {
		return nil, "连上了，但这里还没有模型。", nil
	}
	return listed, "读到模型了。", nil
}

func addListed(models map[string]string, id, name any) {
	text, _ := id.(string)
	text = strings.TrimSpace(text)
	if text == "" || len(text) > 128 || models[text] != "" {
		return
	}
	label, _ := name.(string)
	label = strings.TrimSpace(label)
	if label == "" {
		label = text
	}
	models[text] = label
}

func sortListed(listed []ListedModel) {
	for i := 1; i < len(listed); i++ {
		item := listed[i]
		j := i
		for j > 0 && listed[j-1].ID > item.ID {
			listed[j] = listed[j-1]
			j--
		}
		listed[j] = item
	}
}

func localHost(base string) bool {
	return strings.Contains(base, "://127.0.0.1") || strings.Contains(base, "://localhost")
}

func originOf(base string) string {
	parsed, err := url.Parse(base)
	if err != nil || parsed.Host == "" {
		return base
	}
	return parsed.Scheme + "://" + parsed.Host
}

func getJSON(ctx context.Context, url string) (map[string]any, bool) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, false
	}
	resp, err := wireClient.Do(req)
	if err != nil {
		return nil, false
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, false
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1_000_000))
	if err != nil {
		return nil, false
	}
	var body map[string]any
	if json.Unmarshal(raw, &body) != nil {
		return nil, false
	}
	return body, true
}
