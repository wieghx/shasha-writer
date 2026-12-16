package chat

import "strings"
import "testing"

func TestSeesImages(t *testing.T) {
	if !SeesImages("deepseek-official", "deepseek-flash") {
		t.Fatal("flash should see images")
	}
	if SeesImages("deepseek-official", "deepseek-chat") || SeesImages("", "deepseek-chat") {
		t.Fatal("chat should not see images")
	}
	if !SeesImages("", "gpt-4o") || !SeesImages("", "qwen2-vl") || !SeesImages("", "claude-3") {
		t.Fatal("named vision models should see images")
	}
}

func TestTakeImage(t *testing.T) {
	got, err := TakeImage(&Image{MIMEType: "image/png", Data: "a Gk=\n"})
	if err != nil || got.Data != "aGk=" || got.MIMEType != "image/png" {
		t.Fatalf("got %+v err %v", got, err)
	}
	if _, err = TakeImage(nil); err != nil {
		t.Fatal(err)
	}
	if _, err = TakeImage(&Image{MIMEType: "image/bmp", Data: "aGk="}); err == nil || err.Error() != "这张图读不了。" {
		t.Fatalf("err %v", err)
	}
	if _, err = TakeImage(&Image{MIMEType: "image/png", Data: strings.Repeat("A", 2_000_001)}); err == nil || err.Error() != "这张图太大。" {
		t.Fatalf("err %v", err)
	}
}
