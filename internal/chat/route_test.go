package chat

import "testing"

func TestNormalizeProtocolDefaultsAndRejects(t *testing.T) {
	got, err := NormalizeProtocol("  ")
	if err != nil || got != ProtocolCompletions {
		t.Fatalf("empty %q %v", got, err)
	}
	for _, protocol := range []string{ProtocolCompletions, ProtocolResponses, ProtocolAnthropic, ProtocolGemini} {
		got, err = NormalizeProtocol(protocol)
		if err != nil || got != protocol {
			t.Fatalf("%s -> %q %v", protocol, got, err)
		}
	}
	if _, err = NormalizeProtocol("xml"); err == nil || err.Error() != "协议无法识别。" {
		t.Fatalf("err %v", err)
	}
}

func TestNormalizeBaseURL(t *testing.T) {
	got, err := NormalizeBaseURL("https://api.example.com/v1/?token=1#frag")
	if err != nil || got != "https://api.example.com/v1" {
		t.Fatalf("got %q err %v", got, err)
	}
	got, err = NormalizeBaseURL("http://127.0.0.1:11434/v1/")
	if err != nil || got != "http://127.0.0.1:11434/v1" {
		t.Fatalf("local %q err %v", got, err)
	}
	if _, err = NormalizeBaseURL("http://api.example.com/v1"); err == nil || err.Error() != "地址要用 https。" {
		t.Fatalf("http err %v", err)
	}
	if _, err = NormalizeBaseURL("https://user:secret@api.example.com/v1"); err == nil || err.Error() != "地址里不要写密钥。" {
		t.Fatalf("user err %v", err)
	}
	if _, err = NormalizeBaseURL("   "); err == nil || err.Error() != "先填写网关地址。" {
		t.Fatalf("empty err %v", err)
	}
}

func TestNormalizeModel(t *testing.T) {
	got, err := NormalizeModel(" deepseek-flash ")
	if err != nil || got != "deepseek-flash" {
		t.Fatalf("got %q err %v", got, err)
	}
	if _, err = NormalizeModel("bad model"); err == nil || err.Error() != "模型 ID 只能用字母、数字、点、横线、下划线、冒号和斜线。" {
		t.Fatalf("err %v", err)
	}
}
