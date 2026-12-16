package settings

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const secret = "sk-test-abcdefghijklmnopqrstuvwxyz123456"

func TestSaveHidesTheKey(t *testing.T) {
	home := t.TempDir()
	model := "deepseek-flash"
	saved, err := Save(home, Patch{Key: str(secret), Model: &model, BaseURL: str("https://api.example.com/v1")})
	if err != nil {
		t.Fatal(err)
	}
	if !saved.Key.Configured || !saved.Ready || saved.Model != model {
		t.Fatalf("view %+v", saved)
	}
	if strings.Contains(saved.Key.Masked, secret) || strings.Contains(mustRead(t, filepath.Join(home, "shasha-settings.json")), secret) {
		t.Fatal("the key leaked into the settings view or file")
	}
	creds := mustRead(t, filepath.Join(home, ".credentials.yaml"))
	if !strings.Contains(creds, secret) {
		t.Fatal("credentials file lost the key")
	}
	info, err := os.Stat(filepath.Join(home, ".credentials.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	if info.Mode()&0o777 != 0o600 {
		t.Fatalf("mode %o", info.Mode()&0o777)
	}
	again, err := Public(home)
	if err != nil || again.Key.Masked != saved.Key.Masked {
		t.Fatalf("again %+v err %v", again, err)
	}
}

func TestSavingOneFieldKeepsTheKey(t *testing.T) {
	home := t.TempDir()
	if _, err := Save(home, Patch{Key: str(secret), Model: str("demo"), BaseURL: str("https://api.example.com/v1")}); err != nil {
		t.Fatal(err)
	}
	if _, err := Save(home, Patch{Model: str("other")}); err != nil {
		t.Fatal(err)
	}
	creds := mustRead(t, filepath.Join(home, ".credentials.yaml"))
	if !strings.Contains(creds, secret) {
		t.Fatal("a model change dropped the key")
	}
	endpoint, err := Endpoint(home)
	if err != nil || endpoint.APIKey != secret || endpoint.Model != "other" {
		t.Fatalf("endpoint %+v err %v", endpoint.Model, err)
	}
}

func TestSavingProtocolKeepsTheKey(t *testing.T) {
	home := t.TempDir()
	if _, err := Save(home, Patch{Key: str(secret), Model: str("demo"), BaseURL: str("https://api.example.com/v1/")}); err != nil {
		t.Fatal(err)
	}
	saved, err := Save(home, Patch{Protocol: str("anthropic-messages")})
	if err != nil {
		t.Fatal(err)
	}
	if saved.Protocol != "anthropic-messages" || !strings.Contains(mustRead(t, filepath.Join(home, ".credentials.yaml")), secret) {
		t.Fatalf("view %+v", saved)
	}
	if strings.Contains(mustRead(t, filepath.Join(home, "shasha-settings.json")), secret) {
		t.Fatal("the key leaked into settings")
	}
	endpoint, err := Endpoint(home)
	if err != nil || endpoint.Protocol != "anthropic-messages" || endpoint.APIKey != secret || endpoint.BaseURL != "https://api.example.com/v1" {
		t.Fatalf("endpoint %+v err %v", endpoint, err)
	}
	if _, err := Save(home, Patch{Protocol: str("xml")}); err == nil || err.Error() != "协议无法识别。" {
		t.Fatalf("err %v", err)
	}
	if _, err := Save(home, Patch{BaseURL: str("http://example.com/v1")}); err == nil || err.Error() != "地址要用 https。" {
		t.Fatalf("err %v", err)
	}
}

func TestEmptyProtocolStaysCompletions(t *testing.T) {
	home := t.TempDir()
	if _, err := Save(home, Patch{Key: str(secret), Model: str("demo"), BaseURL: str("https://api.example.com/v1")}); err != nil {
		t.Fatal(err)
	}
	endpoint, err := Endpoint(home)
	if err != nil || endpoint.Protocol != "openai-completions" {
		t.Fatalf("endpoint %+v err %v", endpoint, err)
	}
}

func TestClearKey(t *testing.T) {
	home := t.TempDir()
	if _, err := Save(home, Patch{Key: str(secret), Model: str("demo"), BaseURL: str("https://api.example.com/v1")}); err != nil {
		t.Fatal(err)
	}
	cleared, err := Save(home, Patch{ClearKey: true})
	if err != nil {
		t.Fatal(err)
	}
	if cleared.Key.Configured || cleared.Ready {
		t.Fatalf("cleared %+v", cleared)
	}
	if strings.Contains(mustRead(t, filepath.Join(home, ".credentials.yaml")), secret) {
		t.Fatal("cleared key is still on disk")
	}
}

func str(value string) *string { return &value }

func mustRead(t *testing.T, file string) string {
	t.Helper()
	text, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	return string(text)
}
