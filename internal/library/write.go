package library

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
)

const (
	cardLimit    = 40
	chapterLimit = 400
	nameLimit    = 40
	roleLimit    = 80
	motiveLimit  = 240
	voiceLimit   = 8000
	titleLimit   = 80
)

// Card is one person in characters.json.
type Card struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Role   string `json:"role"`
	Motive string `json:"motive"`
	Voice  string `json:"voice"`
}

// ChapterInfo is one row of book.json.
type ChapterInfo struct {
	ID        string
	Title     string
	UpdatedAt string
}

// Opened is a book with the chapter that is current.
type Opened struct {
	Book            Book
	Chapters        []ChapterInfo
	ActiveChapterID string
	Manuscript      string
	Outline         string
	Beat            string
	Characters      []Card
}

// Fields says which pieces of a book to write. Nil pointers are left alone.
type Fields struct {
	ID           string
	ChapterID    string
	Manuscript   *string
	Outline      *string
	Beat         *string
	ChapterTitle *string
	Title        *string
	Characters   *[]Card
}

type storedIndex struct {
	ActiveID string       `json:"activeId"`
	Books    []storedBook `json:"books"`
}

type storedBook struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	UpdatedAt string `json:"updatedAt"`
}

type storedMeta struct {
	ActiveChapterID string          `json:"activeChapterId"`
	Chapters        []storedChapter `json:"chapters"`
}

type storedChapter struct {
	ID        string `json:"id"`
	Title     string `json:"title"`
	UpdatedAt string `json:"updatedAt"`
}

// CreateBook writes a new book at the front of the catalog.
func CreateBook(root, title, manuscript, outline, characters string) (Opened, error) {
	id := uuid.NewString()
	now := time.Now().UTC().Format(time.RFC3339Nano)
	chapter := storedChapter{ID: uuid.NewString(), Title: "第一章", UpdatedAt: now}
	dir, err := bookPath(root, id)
	if err != nil {
		return Opened{}, err
	}
	if err := os.MkdirAll(chapterDir(dir), 0o755); err != nil {
		return Opened{}, errors.New("这本书写不了。")
	}
	body, err := cleanText(manuscript, "正文")
	if err != nil {
		return Opened{}, err
	}
	outline, err = cleanText(outline, "大纲")
	if err != nil {
		return Opened{}, err
	}
	cards, err := cardsFromText(characters)
	if err != nil {
		return Opened{}, err
	}
	if err := replaceFile(chapterPath(dir, chapter.ID), body); err != nil {
		return Opened{}, err
	}
	if err := replaceFile(filepath.Join(dir, "outline.md"), outline); err != nil {
		return Opened{}, err
	}
	if err := writeCards(dir, cards); err != nil {
		return Opened{}, err
	}
	meta := storedMeta{ActiveChapterID: chapter.ID, Chapters: []storedChapter{chapter}}
	if err := writeMeta(dir, meta); err != nil {
		return Opened{}, err
	}
	index, err := readStoredIndex(root)
	if err != nil {
		return Opened{}, err
	}
	book := storedBook{ID: id, Title: cleanTitle(title), UpdatedAt: now}
	index.Books = append([]storedBook{book}, index.Books...)
	index.ActiveID = id
	if err := writeIndex(root, index); err != nil {
		return Opened{}, err
	}
	return Open(root, id, "")
}

// Open reads a book and remembers it as the current one.
// An empty chapterID keeps the active chapter. Another id switches to it.
func Open(root, bookID, chapterID string) (Opened, error) {
	dir, err := bookDir(root, bookID)
	if err != nil {
		return Opened{}, err
	}
	index, err := readStoredIndex(root)
	if err != nil {
		return Opened{}, err
	}
	var book storedBook
	found := false
	for _, item := range index.Books {
		if item.ID == bookID {
			book = item
			found = true
			break
		}
	}
	if !found {
		return Opened{}, errors.New("没有这本书")
	}
	meta, err := readMeta(dir)
	if err != nil {
		return Opened{}, err
	}
	if chapterID != "" && chapterID != meta.ActiveChapterID {
		if _, ok := findChapter(meta, chapterID); !ok {
			return Opened{}, errors.New("没有这一章")
		}
		meta.ActiveChapterID = chapterID
		if err := writeMeta(dir, meta); err != nil {
			return Opened{}, err
		}
	}
	if index.ActiveID != bookID {
		index.ActiveID = bookID
		if err := writeIndex(root, index); err != nil {
			return Opened{}, err
		}
	}
	return loadOpened(dir, book, meta)
}

// Save writes only the fields that are set.
// A manuscript by itself does not rewrite index.json or book.json.
func Save(root string, fields Fields) error {
	dir, err := bookDir(root, fields.ID)
	if err != nil {
		return err
	}
	index, err := readStoredIndex(root)
	if err != nil {
		return err
	}
	bookAt := -1
	for i := range index.Books {
		if index.Books[i].ID == fields.ID {
			bookAt = i
			break
		}
	}
	if bookAt < 0 {
		return errors.New("没有这本书")
	}
	if fields.Manuscript != nil || fields.Beat != nil || fields.ChapterTitle != nil {
		meta, err := readMeta(dir)
		if err != nil {
			return err
		}
		chapterID := fields.ChapterID
		if chapterID == "" {
			chapterID = meta.ActiveChapterID
		}
		at, ok := findChapter(meta, chapterID)
		if !ok {
			return errors.New("没有这一章")
		}
		if err := os.MkdirAll(chapterDir(dir), 0o755); err != nil {
			return errors.New("这本书写不了。")
		}
		if fields.Manuscript != nil {
			body, err := cleanText(*fields.Manuscript, "正文")
			if err != nil {
				return err
			}
			if err := replaceFile(chapterPath(dir, chapterID), body); err != nil {
				return err
			}
		}
		if fields.Beat != nil {
			beat, err := cleanText(*fields.Beat, "章纲")
			if err != nil {
				return err
			}
			if err := replaceFile(beatPath(dir, chapterID), beat); err != nil {
				return err
			}
		}
		if fields.ChapterTitle != nil {
			meta.Chapters[at].Title = cleanTitle(*fields.ChapterTitle)
			meta.Chapters[at].UpdatedAt = time.Now().UTC().Format(time.RFC3339Nano)
			if err := writeMeta(dir, meta); err != nil {
				return err
			}
		}
	}
	if fields.Outline != nil {
		outline, err := cleanText(*fields.Outline, "大纲")
		if err != nil {
			return err
		}
		if err := replaceFile(filepath.Join(dir, "outline.md"), outline); err != nil {
			return err
		}
	}
	if fields.Characters != nil {
		cards := make([]Card, len(*fields.Characters))
		copy(cards, *fields.Characters)
		if err := writeCards(dir, cards); err != nil {
			return err
		}
	}
	if fields.Title == nil {
		return nil
	}
	index.Books[bookAt].Title = cleanTitle(*fields.Title)
	index.Books[bookAt].UpdatedAt = time.Now().UTC().Format(time.RFC3339Nano)
	index.ActiveID = fields.ID
	return writeIndex(root, index)
}

// CreateChapter appends an empty chapter and makes it current.
func CreateChapter(root, bookID string) (Opened, error) {
	dir, err := bookDir(root, bookID)
	if err != nil {
		return Opened{}, err
	}
	index, err := readStoredIndex(root)
	if err != nil {
		return Opened{}, err
	}
	if !indexHas(index, bookID) {
		return Opened{}, errors.New("没有这本书")
	}
	meta, err := readMeta(dir)
	if err != nil {
		return Opened{}, err
	}
	if len(meta.Chapters) >= chapterLimit {
		return Opened{}, errors.New("章节太多了。")
	}
	chapter := storedChapter{
		ID:        uuid.NewString(),
		Title:     chapterName(len(meta.Chapters) + 1),
		UpdatedAt: time.Now().UTC().Format(time.RFC3339Nano),
	}
	if err := os.MkdirAll(chapterDir(dir), 0o755); err != nil {
		return Opened{}, errors.New("这本书写不了。")
	}
	if err := replaceFile(chapterPath(dir, chapter.ID), ""); err != nil {
		return Opened{}, err
	}
	meta.Chapters = append(meta.Chapters, chapter)
	meta.ActiveChapterID = chapter.ID
	if err := writeMeta(dir, meta); err != nil {
		return Opened{}, err
	}
	return Open(root, bookID, chapter.ID)
}

// RemoveChapter deletes a chapter. The book keeps at least one.
func RemoveChapter(root, bookID, chapterID string) (Opened, error) {
	dir, err := bookDir(root, bookID)
	if err != nil {
		return Opened{}, err
	}
	index, err := readStoredIndex(root)
	if err != nil {
		return Opened{}, err
	}
	if !indexHas(index, bookID) {
		return Opened{}, errors.New("没有这本书")
	}
	meta, err := readMeta(dir)
	if err != nil {
		return Opened{}, err
	}
	if len(meta.Chapters) <= 1 {
		return Opened{}, errors.New("至少留一章。")
	}
	at, ok := findChapter(meta, chapterID)
	if !ok {
		return Opened{}, errors.New("没有这一章")
	}
	meta.Chapters = append(meta.Chapters[:at], meta.Chapters[at+1:]...)
	if meta.ActiveChapterID == chapterID {
		next := at
		if next >= len(meta.Chapters) {
			next = len(meta.Chapters) - 1
		}
		meta.ActiveChapterID = meta.Chapters[next].ID
	}
	if err := writeMeta(dir, meta); err != nil {
		return Opened{}, err
	}
	_ = os.Remove(chapterPath(dir, chapterID))
	_ = os.Remove(beatPath(dir, chapterID))
	return Open(root, bookID, "")
}

func loadOpened(dir string, book storedBook, meta storedMeta) (Opened, error) {
	at, ok := findChapter(meta, meta.ActiveChapterID)
	if !ok {
		return Opened{}, errors.New("这本书读不了。")
	}
	chapter := meta.Chapters[at]
	body, err := readText(chapterPath(dir, chapter.ID), "正文")
	if err != nil {
		return Opened{}, err
	}
	outline, err := readText(filepath.Join(dir, "outline.md"), "大纲")
	if err != nil {
		return Opened{}, err
	}
	beat, err := readText(beatPath(dir, chapter.ID), "章纲")
	if err != nil {
		return Opened{}, err
	}
	cards, err := readCards(dir)
	if err != nil {
		return Opened{}, err
	}
	opened := Opened{
		Book:            Book{ID: book.ID, Title: book.Title, UpdatedAt: book.UpdatedAt},
		ActiveChapterID: chapter.ID,
		Manuscript:      body,
		Outline:         outline,
		Beat:            beat,
		Characters:      cards,
	}
	for _, item := range meta.Chapters {
		opened.Chapters = append(opened.Chapters, ChapterInfo{ID: item.ID, Title: item.Title, UpdatedAt: item.UpdatedAt})
	}
	return opened, nil
}

func readMeta(dir string) (storedMeta, error) {
	text, err := os.ReadFile(filepath.Join(dir, "book.json"))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return migrateBook(dir)
		}
		return storedMeta{}, errors.New("这本书读不了。")
	}
	var parsed storedMeta
	if err := json.Unmarshal(text, &parsed); err != nil {
		return storedMeta{}, errors.New("这本书读不了。")
	}
	return parseMeta(parsed)
}

func parseMeta(parsed storedMeta) (storedMeta, error) {
	if len(parsed.Chapters) == 0 {
		return storedMeta{}, errors.New("这本书读不了。")
	}
	seen := map[string]bool{}
	chapters := make([]storedChapter, 0, len(parsed.Chapters))
	for _, chapter := range parsed.Chapters {
		if !uuidPattern.MatchString(chapter.ID) {
			return storedMeta{}, errors.New("这本书读不了。")
		}
		if seen[chapter.ID] {
			return storedMeta{}, errors.New("这本书读不了。")
		}
		seen[chapter.ID] = true
		chapters = append(chapters, storedChapter{
			ID:        chapter.ID,
			Title:     cleanTitle(chapter.Title),
			UpdatedAt: chapter.UpdatedAt,
		})
	}
	active := parsed.ActiveChapterID
	if !seen[active] {
		active = chapters[0].ID
	}
	return storedMeta{ActiveChapterID: active, Chapters: chapters}, nil
}

func migrateBook(dir string) (storedMeta, error) {
	manuscript, err := readText(filepath.Join(dir, "manuscript.md"), "正文")
	if err != nil {
		return storedMeta{}, err
	}
	legacy, err := readText(filepath.Join(dir, "characters.md"), "人物")
	if err != nil {
		return storedMeta{}, err
	}
	now := time.Now().UTC().Format(time.RFC3339Nano)
	chapter := storedChapter{ID: uuid.NewString(), Title: "第一章", UpdatedAt: now}
	if err := os.MkdirAll(chapterDir(dir), 0o755); err != nil {
		return storedMeta{}, errors.New("这本书写不了。")
	}
	if err := replaceFile(chapterPath(dir, chapter.ID), manuscript); err != nil {
		return storedMeta{}, err
	}
	cards, err := cardsFromText(legacy)
	if err != nil {
		return storedMeta{}, err
	}
	if err := writeCards(dir, cards); err != nil {
		return storedMeta{}, err
	}
	meta := storedMeta{ActiveChapterID: chapter.ID, Chapters: []storedChapter{chapter}}
	if err := writeMeta(dir, meta); err != nil {
		return storedMeta{}, err
	}
	return meta, nil
}

func readStoredIndex(root string) (storedIndex, error) {
	var index storedIndex
	text, err := os.ReadFile(filepath.Join(root, "index.json"))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return index, nil
		}
		return index, errors.New("书库读不了。")
	}
	if err := json.Unmarshal(text, &index); err != nil {
		return storedIndex{}, errors.New("书库读不了。")
	}
	kept := index.Books[:0]
	for _, book := range index.Books {
		if uuidPattern.MatchString(book.ID) {
			kept = append(kept, book)
		}
	}
	index.Books = kept
	return index, nil
}

func writeIndex(root string, index storedIndex) error {
	if index.Books == nil {
		index.Books = []storedBook{}
	}
	if err := os.MkdirAll(root, 0o755); err != nil {
		return errors.New("书库写不了。")
	}
	text, err := formatJSON(index)
	if err != nil {
		return err
	}
	return replaceFile(filepath.Join(root, "index.json"), text)
}

func writeMeta(dir string, meta storedMeta) error {
	text, err := formatJSON(meta)
	if err != nil {
		return err
	}
	return replaceFile(filepath.Join(dir, "book.json"), text)
}

func writeCards(dir string, cards []Card) error {
	if len(cards) > cardLimit {
		return errors.New("人物太多了。")
	}
	cleaned := make([]Card, 0, len(cards))
	for _, card := range cards {
		cleaned = append(cleaned, cleanCard(card))
	}
	text, err := formatJSON(cleaned)
	if err != nil {
		return err
	}
	return replaceFile(filepath.Join(dir, "characters.json"), text)
}

func readCards(dir string) ([]Card, error) {
	text, err := os.ReadFile(filepath.Join(dir, "characters.json"))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return nil, nil
		}
		return nil, errors.New("这本书读不了。")
	}
	var parsed []Card
	if err := json.Unmarshal(text, &parsed); err != nil {
		return nil, errors.New("这本书读不了。")
	}
	if len(parsed) > cardLimit {
		parsed = parsed[:cardLimit]
	}
	cards := make([]Card, 0, len(parsed))
	for _, card := range parsed {
		cards = append(cards, cleanCard(card))
	}
	return cards, nil
}

func cardsFromText(value string) ([]Card, error) {
	voice := clip(value, voiceLimit)
	if stringsTrim(voice) == "" {
		return []Card{}, nil
	}
	return []Card{{ID: uuid.NewString(), Name: "人物", Voice: voice}}, nil
}

func cleanCard(card Card) Card {
	id := card.ID
	if !uuidPattern.MatchString(id) {
		id = uuid.NewString()
	}
	return Card{
		ID:     id,
		Name:   clip(stringsTrim(card.Name), nameLimit),
		Role:   clip(stringsTrim(card.Role), roleLimit),
		Motive: clip(stringsTrim(card.Motive), motiveLimit),
		Voice:  clip(card.Voice, voiceLimit),
	}
}

func findChapter(meta storedMeta, id string) (int, bool) {
	for i, chapter := range meta.Chapters {
		if chapter.ID == id {
			return i, true
		}
	}
	return 0, false
}

func indexHas(index storedIndex, id string) bool {
	for _, book := range index.Books {
		if book.ID == id {
			return true
		}
	}
	return false
}

func readText(file, label string) (string, error) {
	text, err := os.ReadFile(file)
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return "", nil
		}
		return "", errors.New("这本书读不了。")
	}
	return cleanText(string(text), label)
}

func cleanText(value, label string) (string, error) {
	if utf8.RuneCountInString(value) > textLimit {
		return "", errors.New(label + "太长了。")
	}
	return value, nil
}

func cleanTitle(value string) string {
	value = stringsTrim(value)
	if value == "" {
		value = "未命名"
	}
	return clip(value, titleLimit)
}

func clip(value string, max int) string {
	runes := []rune(value)
	if len(runes) > max {
		return string(runes[:max])
	}
	return value
}

func stringsTrim(value string) string {
	return strings.TrimSpace(value)
}

func chapterName(n int) string {
	digit := []rune("零一二三四五六七八九")
	if n <= 0 || n >= 100 {
		return "第" + itoa(n) + "章"
	}
	if n < 10 {
		return "第" + string(digit[n]) + "章"
	}
	if n == 10 {
		return "第十章"
	}
	tens := n / 10
	ones := n % 10
	ten := "十"
	if tens > 1 {
		ten = string(digit[tens]) + "十"
	}
	if ones == 0 {
		return "第" + ten + "章"
	}
	return "第" + ten + string(digit[ones]) + "章"
}

func itoa(n int) string {
	if n == 0 {
		return "0"
	}
	var b [16]byte
	i := len(b)
	for n > 0 {
		i--
		b[i] = byte('0' + n%10)
		n /= 10
	}
	return string(b[i:])
}

func formatJSON(value any) (string, error) {
	text, err := json.MarshalIndent(value, "", "  ")
	if err != nil {
		return "", errors.New("这本书写不了。")
	}
	return string(text) + "\n", nil
}

func replaceFile(file, text string) error {
	tmp := file + ".tmp"
	if err := os.WriteFile(tmp, []byte(text), 0o644); err != nil {
		return errors.New("这本书写不了。")
	}
	if err := os.Rename(tmp, file); err != nil {
		return errors.New("这本书写不了。")
	}
	return nil
}

func chapterDir(dir string) string { return filepath.Join(dir, "chapters") }

func chapterPath(dir, id string) string { return filepath.Join(chapterDir(dir), id+".md") }

func beatPath(dir, id string) string { return filepath.Join(chapterDir(dir), id+".beat.md") }
