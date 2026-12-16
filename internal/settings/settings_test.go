package settings

import (
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/wieghx/shasha-writer/internal/chat"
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

func TestRolesStayWhenTheModelChanges(t *testing.T) {
	home := t.TempDir()
	roles := []chat.Role{{Mention: "林夏", Brief: "海边的人", Model: "gpt-4o"}}
	saved, err := Save(home, Patch{
		Key: str(secret), Model: str("demo"), BaseURL: str("https://api.example.com/v1"), Roles: &roles,
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(saved.Roles) != 1 || saved.Roles[0].Mention != "林夏" || saved.Roles[0].Brief != "海边的人" || saved.Roles[0].Model != "gpt-4o" || saved.Roles[0].ID == "" {
		t.Fatalf("roles %+v", saved.Roles)
	}
	text := mustRead(t, filepath.Join(home, "shasha-settings.json"))
	if strings.Contains(text, secret) || !strings.Contains(text, "林夏") {
		t.Fatalf("settings %s", text)
	}
	again, err := Save(home, Patch{Model: str("other")})
	if err != nil {
		t.Fatal(err)
	}
	if len(again.Roles) != 1 || again.Roles[0].Mention != "林夏" || again.Model != "other" {
		t.Fatalf("again %+v", again)
	}
	if !strings.Contains(mustRead(t, filepath.Join(home, ".credentials.yaml")), secret) {
		t.Fatal("saving roles dropped the key")
	}
}

func TestOldSettingsWithoutRolesStillLoad(t *testing.T) {
	home := t.TempDir()
	if err := os.WriteFile(filepath.Join(home, "shasha-settings.json"), []byte("{\"baseURL\":\"https://api.example.com/v1\",\"model\":\"demo\"}\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(home, ".credentials.yaml"), []byte("version: 1\nrefs:\n    MODEL_API_KEY: "+secret+"\n"), 0o600); err != nil {
		t.Fatal(err)
	}
	view, err := Public(home)
	if err != nil || !view.Ready || len(view.Roles) != 0 || view.Model != "demo" {
		t.Fatalf("view %+v err %v", view, err)
	}
}

func TestRoleMentionRules(t *testing.T) {
	home := t.TempDir()
	cases := []struct {
		mention string
		want    string
	}{
		{mention: "林 夏", want: "称呼用文字或数字，不要空格。"},
		{mention: "  ", want: "给角色起一个称呼。"},
	}
	for _, item := range cases {
		roles := []chat.Role{{Mention: item.mention}}
		_, err := Save(home, Patch{Roles: &roles})
		if err == nil || err.Error() != item.want {
			t.Fatalf("mention %q err %v", item.mention, err)
		}
	}
	dup := []chat.Role{{Mention: "林夏"}, {Mention: "林夏"}}
	if _, err := Save(home, Patch{Roles: &dup}); err == nil || err.Error() != "两个角色不要用同一个称呼。" {
		t.Fatalf("dup %v", err)
	}
	many := make([]chat.Role, 9)
	for i := range many {
		many[i].Mention = string(rune('a' + i))
	}
	if _, err := Save(home, Patch{Roles: &many}); err == nil || err.Error() != "角色最多八个。" {
		t.Fatalf("many %v", err)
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
