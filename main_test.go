package main

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/egoist/mygo/ui"
	"github.com/wieghx/shasha-writer/internal/chat"
	"github.com/wieghx/shasha-writer/internal/settings"
)

const (
	bookID    = "dd6c40c5-40c8-4345-92e5-0b8c055f57b7"
	chapterID = "aaa0fd85-004b-4066-8825-99e0b1aa5729"
	otherID   = "0d44ea20-ba1a-4349-bb25-9f2da74a507b"
	otherChap = "11111111-1111-4111-8111-111111111111"
)

func TestDeskOpensTheActiveBook(t *testing.T) {
	d := newDesk(writeFixture(t), t.TempDir())
	tt := ui.NewTester(d.view, 960, 720)
	if d.heading.Peek() != "灯塔 · 第一章" || d.body.Peek() != "海边有灯。\n" {
		t.Fatalf("heading %q body %q", d.heading.Peek(), d.body.Peek())
	}
	if !tt.HasText("灯塔 · 第一章") || !tt.HasText("另一本") {
		t.Fatalf("texts %q", tt.Texts())
	}
	if err := tt.Click("另一本"); err != nil {
		t.Fatal(err)
	}
	if d.heading.Peek() != "另一本 · 第二章" || d.body.Peek() != "第二本。\n" {
		t.Fatalf("after click heading %q body %q", d.heading.Peek(), d.body.Peek())
	}
	if u := tt.Untracked(); len(u) > 0 {
		t.Errorf("signals read once, outside any binding, at %v", u)
	}
}

func TestDeskSavesManuscriptWithoutTheCatalog(t *testing.T) {
	root := writeFixture(t)
	indexPath := filepath.Join(root, "index.json")
	before, err := os.ReadFile(indexPath)
	if err != nil {
		t.Fatal(err)
	}
	d := newDesk(root, t.TempDir())
	tt := ui.NewTester(d.view, 960, 720)
	d.setManuscript("第三章")
	if err := tt.Click("保存"); err != nil {
		t.Fatal(err)
	}
	body, err := os.ReadFile(filepath.Join(root, bookID, "chapters", chapterID+".md"))
	if err != nil {
		t.Fatal(err)
	}
	after, err := os.ReadFile(indexPath)
	if err != nil {
		t.Fatal(err)
	}
	if string(body) != "第三章" || string(after) != string(before) {
		t.Fatalf("body %q catalog changed %v", body, string(after) != string(before))
	}
}

func TestDeskContinuesIntoTheManuscriptOnlyAfterAdopt(t *testing.T) {
	root := writeFixture(t)
	home := t.TempDir()
	if _, err := settings.Save(home, settings.Patch{
		BaseURL: str("https://api.example.com/v1"),
		Model:   str("demo"),
		Key:     str("sk-test-abcdefghijklmnopqrstuvwxyz123456"),
	}); err != nil {
		t.Fatal(err)
	}
	d := newDesk(root, home)
	d.generate = func(context.Context, chat.Endpoint, string, *chat.Image, func(string)) (string, error) {
		return "潮来了。", nil
	}
	tt := ui.NewTester(d.view, 960, 720)
	if err := tt.Click("接着写"); err != nil {
		t.Fatal(err)
	}
	waitUntil(t, tt, d, func() bool { return d.proposal.Peek() == "潮来了。" })
	file := filepath.Join(root, bookID, "chapters", chapterID+".md")
	if text, err := os.ReadFile(file); err != nil || strings.Contains(string(text), "潮来了") {
		t.Fatalf("file changed before adopt %q err %v", text, err)
	}
	if err := tt.Click("采用"); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(d.body.Peek(), "潮来了。") || plain(d) != d.body.Peek() {
		t.Fatalf("body %q editor %q", d.body.Peek(), plain(d))
	}
	if text, err := os.ReadFile(file); err != nil || strings.Contains(string(text), "潮来了") {
		t.Fatalf("file changed before save %q err %v", text, err)
	}
	if err := tt.Click("保存"); err != nil {
		t.Fatal(err)
	}
	text, err := os.ReadFile(file)
	if err != nil || !strings.Contains(string(text), "潮来了。") {
		t.Fatalf("saved %q err %v", text, err)
	}
}

func TestDeskRewritesTheSelection(t *testing.T) {
	root := writeFixture(t)
	home := t.TempDir()
	saveDemo(t, home)
	d := newDesk(root, home)
	var prompt string
	d.generate = func(_ context.Context, _ chat.Endpoint, text string, _ *chat.Image, _ func(string)) (string, error) {
		prompt = text
		return "岸", nil
	}
	tt := ui.NewTester(d.view, 960, 720)
	d.doc.SetSelection(0, 2)
	if err := tt.Click("改这一段"); err != nil {
		t.Fatal(err)
	}
	waitUntil(t, tt, d, func() bool { return d.proposal.Peek() == "岸" })
	if !strings.Contains(prompt, "海边") || !strings.Contains(prompt, "只输出用来替换选段的文字。") {
		t.Fatalf("prompt %s", prompt)
	}
	if err := tt.Click("采用"); err != nil {
		t.Fatal(err)
	}
	if d.body.Peek() != "岸有灯。\n" || plain(d) != d.body.Peek() {
		t.Fatalf("body %q editor %q", d.body.Peek(), plain(d))
	}
	file := filepath.Join(root, bookID, "chapters", chapterID+".md")
	if text, err := os.ReadFile(file); err != nil || strings.Contains(string(text), "岸") {
		t.Fatalf("file changed before save %q err %v", text, err)
	}
}

func TestDeskLeavesAChangedSelection(t *testing.T) {
	root := writeFixture(t)
	home := t.TempDir()
	saveDemo(t, home)
	d := newDesk(root, home)
	d.generate = func(context.Context, chat.Endpoint, string, *chat.Image, func(string)) (string, error) {
		return "岸", nil
	}
	tt := ui.NewTester(d.view, 960, 720)
	d.doc.SetSelection(0, 2)
	if err := tt.Click("改这一段"); err != nil {
		t.Fatal(err)
	}
	waitUntil(t, tt, d, func() bool { return d.proposal.Peek() == "岸" })
	d.setManuscript("别的。")
	if err := tt.Click("采用"); err != nil {
		t.Fatal(err)
	}
	if d.note.Peek() != "正文已经变了，这段没有换。" || d.body.Peek() != "别的。" {
		t.Fatalf("note %q body %q", d.note.Peek(), d.body.Peek())
	}
}

func TestDeskStopKeepsAPartial(t *testing.T) {
	root := writeFixture(t)
	home := t.TempDir()
	saveDemo(t, home)
	d := newDesk(root, home)
	started := make(chan struct{})
	d.generate = func(ctx context.Context, _ chat.Endpoint, _ string, _ *chat.Image, report func(string)) (string, error) {
		report("半截")
		close(started)
		<-ctx.Done()
		return "", ctx.Err()
	}
	tt := ui.NewTester(d.view, 960, 720)
	if err := tt.Click("接着写"); err != nil {
		t.Fatal(err)
	}
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("did not start")
	}
	waitUntil(t, tt, d, func() bool { return d.draft.Peek() == "半截" })
	if err := tt.Click("停下"); err != nil {
		t.Fatal(err)
	}
	waitUntil(t, tt, d, func() bool { return d.note.Peek() == "停在半截。还没写进正文。" })
	if d.proposal.Peek() != "半截" {
		t.Fatalf("proposal %q", d.proposal.Peek())
	}
	file := filepath.Join(root, bookID, "chapters", chapterID+".md")
	if text, err := os.ReadFile(file); err != nil || strings.Contains(string(text), "半截") {
		t.Fatalf("file %q err %v", text, err)
	}
}

func TestDeskStopWithNothing(t *testing.T) {
	home := t.TempDir()
	saveDemo(t, home)
	d := newDesk(writeFixture(t), home)
	started := make(chan struct{})
	d.generate = func(ctx context.Context, _ chat.Endpoint, _ string, _ *chat.Image, _ func(string)) (string, error) {
		close(started)
		<-ctx.Done()
		return "", ctx.Err()
	}
	tt := ui.NewTester(d.view, 960, 720)
	if err := tt.Click("停下"); err != nil {
		t.Fatal(err)
	}
	if d.note.Peek() != "没有在写。" {
		t.Fatalf("note %q", d.note.Peek())
	}
	if err := tt.Click("接着写"); err != nil {
		t.Fatal(err)
	}
	select {
	case <-started:
	case <-time.After(2 * time.Second):
		t.Fatal("did not start")
	}
	if err := tt.Click("接着写"); err != nil {
		t.Fatal(err)
	}
	if d.note.Peek() != "还在写。" {
		t.Fatalf("note %q", d.note.Peek())
	}
	if err := tt.Click("停下"); err != nil {
		t.Fatal(err)
	}
	waitUntil(t, tt, d, func() bool { return d.note.Peek() == "已停下。" })
	if d.proposal.Peek() != "" {
		t.Fatalf("proposal %q", d.proposal.Peek())
	}
}

func TestDeskStoresTheProtocol(t *testing.T) {
	home := t.TempDir()
	saveDemo(t, home)
	d := newDesk(writeFixture(t), home)
	tt := ui.NewTester(d.view, 960, 720)
	if err := tt.Click("设置"); err != nil {
		t.Fatal(err)
	}
	if err := tt.Click("Claude"); err != nil {
		t.Fatal(err)
	}
	if err := tt.Click("记下"); err != nil {
		t.Fatal(err)
	}
	if d.note.Peek() != "模型记下了。" {
		t.Fatalf("note %q", d.note.Peek())
	}
	text := mustRead(t, filepath.Join(home, "shasha-settings.json"))
	if !strings.Contains(text, "anthropic-messages") || strings.Contains(text, "sk-test") {
		t.Fatalf("settings %s", text)
	}
	if !strings.Contains(mustRead(t, filepath.Join(home, ".credentials.yaml")), "sk-test-abcdefghijklmnopqrstuvwxyz123456") {
		t.Fatal("protocol change dropped the key")
	}
}

func TestDeskSettingsLeavesRoom(t *testing.T) {
	d := newDesk(writeFixture(t), t.TempDir())
	tt := ui.NewTester(d.view, 960, 720)
	if err := tt.Click("设置"); err != nil {
		t.Fatal(err)
	}
	if !tt.HasText("更多接口以后再接。") {
		t.Fatalf("texts %q", tt.Texts())
	}
	if err := tt.Click("外观"); err != nil {
		t.Fatal(err)
	}
	if !tt.HasText("壁纸以后从这里选。") {
		t.Fatalf("texts %q", tt.Texts())
	}
	if err := tt.Click("语言"); err != nil {
		t.Fatal(err)
	}
	if !tt.HasText("界面语言以后从这里换。") {
		t.Fatalf("texts %q", tt.Texts())
	}
	if err := tt.Click("模型"); err != nil {
		t.Fatal(err)
	}
	if err := tt.Click("Claude"); err != nil {
		t.Fatal(err)
	}
	if d.protocol.Peek() != chat.ProtocolAnthropic {
		t.Fatalf("protocol %q", d.protocol.Peek())
	}
}

func TestDeskRefusesToContinueWithoutAKey(t *testing.T) {
	d := newDesk(writeFixture(t), t.TempDir())
	tt := ui.NewTester(d.view, 960, 720)
	if err := tt.Click("接着写"); err != nil {
		t.Fatal(err)
	}
	if d.note.Peek() != "还没有接上模型。" {
		t.Fatalf("note %q", d.note.Peek())
	}
}

func plain(d *desk) string {
	return ui.Untrack(func() string { return d.doc.Text().PlainText() })
}

func saveDemo(t *testing.T, home string) {
	t.Helper()
	if _, err := settings.Save(home, settings.Patch{
		BaseURL: str("https://api.example.com/v1"),
		Model:   str("demo"),
		Key:     str("sk-test-abcdefghijklmnopqrstuvwxyz123456"),
	}); err != nil {
		t.Fatal(err)
	}
}

func waitUntil(t *testing.T, tt *ui.Tester, d *desk, ready func() bool) {
	t.Helper()
	deadline := time.Now().Add(2 * time.Second)
	for !ready() {
		if time.Now().After(deadline) {
			t.Fatalf("timed out, note %q proposal %q", d.note.Peek(), d.proposal.Peek())
		}
		tt.Frame()
		time.Sleep(5 * time.Millisecond)
	}
}

func mustRead(t *testing.T, file string) string {
	t.Helper()
	text, err := os.ReadFile(file)
	if err != nil {
		t.Fatal(err)
	}
	return string(text)
}

func writeFixture(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	index := `{
  "activeId": "` + bookID + `",
  "books": [
    {"id": "` + bookID + `", "title": "灯塔", "updatedAt": "2026-12-10T00:00:00Z"},
    {"id": "` + otherID + `", "title": "另一本", "updatedAt": "2026-12-09T00:00:00Z"}
  ]
}
`
	if err := os.WriteFile(filepath.Join(root, "index.json"), []byte(index), 0o644); err != nil {
		t.Fatal(err)
	}
	putChapter(t, root, bookID, chapterID, "第一章", "海边有灯。\n")
	putChapter(t, root, otherID, otherChap, "第二章", "第二本。\n")
	return root
}

func putChapter(t *testing.T, root, book, chapter, title, body string) {
	t.Helper()
	dir := filepath.Join(root, book, "chapters")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	meta := `{
  "activeChapterId": "` + chapter + `",
  "chapters": [{"id": "` + chapter + `", "title": "` + title + `", "updatedAt": "2026-12-10T00:00:00Z"}]
}
`
	if err := os.WriteFile(filepath.Join(root, book, "book.json"), []byte(meta), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, chapter+".md"), []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}
