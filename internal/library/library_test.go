package library

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

const (
	bookID    = "dd6c40c5-40c8-4345-92e5-0b8c055f57b7"
	chapterID = "aaa0fd85-004b-4066-8825-99e0b1aa5729"
	otherID   = "0d44ea20-ba1a-4349-bb25-9f2da74a507b"
	otherChap = "11111111-1111-4111-8111-111111111111"
)

func writeFixture(t *testing.T) string {
	t.Helper()
	root := t.TempDir()
	index := `{
  "activeId": "` + bookID + `",
  "books": [
    {"id": "` + bookID + `", "title": "灯塔", "updatedAt": "2026-12-10T00:00:00Z"},
    {"id": "not-a-book", "title": "跳过", "updatedAt": ""},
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

func TestListSkipsBadIDs(t *testing.T) {
	index, err := List(writeFixture(t))
	if err != nil {
		t.Fatal(err)
	}
	if index.ActiveID != bookID || len(index.Books) != 2 {
		t.Fatalf("index %+v", index)
	}
	if index.Books[0].Title != "灯塔" || index.Books[1].Title != "另一本" {
		t.Fatalf("titles %+v", index.Books)
	}
}

func TestListMissingIsEmpty(t *testing.T) {
	index, err := List(filepath.Join(t.TempDir(), "missing"))
	if err != nil || len(index.Books) != 0 {
		t.Fatalf("index %+v err %v", index, err)
	}
}

func TestReadActiveChapter(t *testing.T) {
	root := writeFixture(t)
	chapter, err := ReadChapter(root, bookID, "")
	if err != nil {
		t.Fatal(err)
	}
	if chapter.ID != chapterID || chapter.Title != "第一章" || chapter.Body != "海边有灯。\n" {
		t.Fatalf("chapter %+v", chapter)
	}
}

func TestRoundTripKeepsTheManuscriptApart(t *testing.T) {
	root := t.TempDir()
	created, err := CreateBook(root, "  海边  ", "第一章", "总纲", "阿海")
	if err != nil {
		t.Fatal(err)
	}
	if created.Book.Title != "海边" || created.Manuscript != "第一章" || len(created.Chapters) != 1 {
		t.Fatalf("created %+v", created)
	}
	if created.Chapters[0].Title != "第一章" || len(created.Characters) != 1 || created.Characters[0].Name != "人物" || created.Characters[0].Voice != "阿海" {
		t.Fatalf("cards %+v chapters %+v", created.Characters, created.Chapters)
	}
	listed, err := List(root)
	if err != nil || listed.ActiveID != created.Book.ID || len(listed.Books) != 1 {
		t.Fatalf("listed %+v err %v", listed, err)
	}
	cardID := "22222222-2222-4222-8222-222222222222"
	cards := []Card{{ID: cardID, Name: "阿海", Role: "渔人", Motive: "要出海", Voice: "少话"}}
	manuscript, outline, beat := "第二章", "新纲", "码头"
	if err := Save(root, Fields{
		ID: created.Book.ID, ChapterID: created.ActiveChapterID,
		Manuscript: &manuscript, Outline: &outline, Beat: &beat, Characters: &cards,
	}); err != nil {
		t.Fatal(err)
	}
	opened, err := Open(root, created.Book.ID, "")
	if err != nil {
		t.Fatal(err)
	}
	if opened.Manuscript != "第二章" || opened.Outline != "新纲" || opened.Beat != "码头" {
		t.Fatalf("opened %+v", opened)
	}
	if opened.Characters[0].ID != cardID || opened.Characters[0].Role != "渔人" {
		t.Fatalf("card %+v", opened.Characters[0])
	}
	chapterFile := filepath.Join(root, created.Book.ID, "chapters", created.ActiveChapterID+".md")
	body, err := os.ReadFile(chapterFile)
	if err != nil || string(body) != "第二章" || strings.Contains(string(body), "新纲") {
		t.Fatalf("body %q err %v", body, err)
	}
	if _, err := os.ReadFile(filepath.Join(root, created.Book.ID, "manuscript.md")); !os.IsNotExist(err) {
		t.Fatalf("legacy manuscript err %v", err)
	}
	indexFile := filepath.Join(root, "index.json")
	metaFile := filepath.Join(root, created.Book.ID, "book.json")
	beforeIndex, _ := os.ReadFile(indexFile)
	beforeMeta, _ := os.ReadFile(metaFile)
	only := "第三章"
	if err := Save(root, Fields{ID: created.Book.ID, ChapterID: created.ActiveChapterID, Manuscript: &only}); err != nil {
		t.Fatal(err)
	}
	afterIndex, _ := os.ReadFile(indexFile)
	afterMeta, _ := os.ReadFile(metaFile)
	if string(afterIndex) != string(beforeIndex) || string(afterMeta) != string(beforeMeta) {
		t.Fatal("manuscript save rewrote the catalog")
	}
	title := "远海"
	if err := Save(root, Fields{ID: created.Book.ID, Title: &title}); err != nil {
		t.Fatal(err)
	}
	renamed, err := List(root)
	if err != nil || renamed.Books[0].Title != "远海" {
		t.Fatalf("renamed %+v err %v", renamed, err)
	}
}

func TestCreateChapterLeavesTheFirstFile(t *testing.T) {
	root := t.TempDir()
	created, err := CreateBook(root, "海边", "旧正文", "", "")
	if err != nil {
		t.Fatal(err)
	}
	firstFile := filepath.Join(root, created.Book.ID, "chapters", created.ActiveChapterID+".md")
	added, err := CreateChapter(root, created.Book.ID)
	if err != nil {
		t.Fatal(err)
	}
	if len(added.Chapters) != 2 || added.Chapters[1].Title != "第二章" || added.ActiveChapterID != added.Chapters[1].ID || added.Manuscript != "" {
		t.Fatalf("added %+v", added)
	}
	body, err := os.ReadFile(firstFile)
	if err != nil || string(body) != "旧正文" {
		t.Fatalf("first file %q err %v", body, err)
	}
	removed, err := RemoveChapter(root, created.Book.ID, added.ActiveChapterID)
	if err != nil {
		t.Fatal(err)
	}
	if len(removed.Chapters) != 1 || removed.Manuscript != "旧正文" {
		t.Fatalf("removed %+v", removed)
	}
	if _, err := RemoveChapter(root, created.Book.ID, removed.ActiveChapterID); err == nil || err.Error() != "至少留一章。" {
		t.Fatalf("err %v", err)
	}
}

func TestOldManuscriptOpensAsTheFirstChapter(t *testing.T) {
	root := t.TempDir()
	id := "11111111-1111-4111-8111-111111111111"
	if err := os.MkdirAll(filepath.Join(root, id), 0o755); err != nil {
		t.Fatal(err)
	}
	index := `{
  "activeId": "",
  "books": [{"id": "` + id + `", "title": "旧书", "updatedAt": "2020-01-01T00:00:00.000Z"}]
}
`
	if err := os.WriteFile(filepath.Join(root, "index.json"), []byte(index), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, id, "manuscript.md"), []byte("旧正文"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, id, "outline.md"), []byte("旧纲"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(root, id, "characters.md"), []byte("旧人物"), 0o644); err != nil {
		t.Fatal(err)
	}
	opened, err := Open(root, id, "")
	if err != nil {
		t.Fatal(err)
	}
	if opened.Manuscript != "旧正文" || opened.Outline != "旧纲" || len(opened.Chapters) != 1 || opened.Chapters[0].Title != "第一章" {
		t.Fatalf("opened %+v", opened)
	}
	if len(opened.Characters) != 1 || opened.Characters[0].Name != "人物" || opened.Characters[0].Voice != "旧人物" {
		t.Fatalf("cards %+v", opened.Characters)
	}
	legacy, err := os.ReadFile(filepath.Join(root, id, "manuscript.md"))
	if err != nil || string(legacy) != "旧正文" {
		t.Fatalf("legacy %q err %v", legacy, err)
	}
	again, err := Open(root, id, "")
	if err != nil || len(again.Chapters) != 1 || again.Chapters[0].ID != opened.Chapters[0].ID {
		t.Fatalf("again %+v err %v", again, err)
	}
	if err := os.WriteFile(filepath.Join(root, id, "book.json"), []byte("{"), 0o644); err != nil {
		t.Fatal(err)
	}
	if _, err := Open(root, id, ""); err == nil || !strings.Contains(err.Error(), "读不了") {
		t.Fatalf("err %v", err)
	}
}

func TestReadRejectsEscape(t *testing.T) {
	root := writeFixture(t)
	if _, err := ReadChapter(root, "..", ""); err == nil || err.Error() != "没有这本书" {
		t.Fatalf("err %v", err)
	}
	if _, err := ReadChapter(root, bookID, "../"+chapterID); err == nil {
		t.Fatal("chapter id with a slash was accepted")
	}
}
