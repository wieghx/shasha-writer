// Package library reads and writes the book directory shared with the Electron desk.
package library

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
)

const textLimit = 2_000_000

var uuidPattern = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// Book is one entry in index.json.
type Book struct {
	ID        string
	Title     string
	UpdatedAt string
}

// Index is the catalog at the root of the books directory.
type Index struct {
	ActiveID string
	Books    []Book
}

// Chapter is one chapter's title and manuscript.
type Chapter struct {
	ID    string
	Title string
	Body  string
}

type indexFile struct {
	ActiveID string `json:"activeId"`
	Books    []struct {
		ID        string `json:"id"`
		Title     string `json:"title"`
		UpdatedAt string `json:"updatedAt"`
	} `json:"books"`
}

// DefaultRoot is the books directory of the Electron app on this computer.
// SHASHA_BOOKS_ROOT overrides it.
func DefaultRoot() (string, error) {
	if root := os.Getenv("SHASHA_BOOKS_ROOT"); root != "" {
		return root, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	switch runtime.GOOS {
	case "darwin":
		return filepath.Join(home, "Library", "Application Support", "shasha-writer", "books"), nil
	case "windows":
		return filepath.Join(os.Getenv("APPDATA"), "shasha-writer", "books"), nil
	default:
		base := os.Getenv("XDG_CONFIG_HOME")
		if base == "" {
			base = filepath.Join(home, ".config")
		}
		return filepath.Join(base, "shasha-writer", "books"), nil
	}
}

// List reads index.json. A missing directory or index is an empty catalog.
func List(root string) (Index, error) {
	var index Index
	text, err := os.ReadFile(filepath.Join(root, "index.json"))
	if err != nil {
		if errors.Is(err, os.ErrNotExist) {
			return index, nil
		}
		return index, errors.New("书库读不了。")
	}
	var parsed indexFile
	if err := json.Unmarshal(text, &parsed); err != nil {
		return index, errors.New("书库读不了。")
	}
	index.ActiveID = parsed.ActiveID
	for _, book := range parsed.Books {
		if !uuidPattern.MatchString(book.ID) || book.Title == "" {
			continue
		}
		index.Books = append(index.Books, Book{ID: book.ID, Title: book.Title, UpdatedAt: book.UpdatedAt})
	}
	return index, nil
}

// ReadChapter reads one chapter. An empty chapterID reads the active chapter.
// A book that still has only manuscript.md is migrated once.
func ReadChapter(root, bookID, chapterID string) (Chapter, error) {
	dir, err := bookDir(root, bookID)
	if err != nil {
		return Chapter{}, err
	}
	meta, err := readMeta(dir)
	if err != nil {
		return Chapter{}, err
	}
	if chapterID == "" {
		chapterID = meta.ActiveChapterID
	}
	at, ok := findChapter(meta, chapterID)
	if !ok {
		return Chapter{}, errors.New("没有这一章")
	}
	body, err := readText(chapterPath(dir, chapterID), "正文")
	if err != nil {
		return Chapter{}, err
	}
	return Chapter{ID: chapterID, Title: meta.Chapters[at].Title, Body: body}, nil
}

func bookPath(root, id string) (string, error) {
	if !uuidPattern.MatchString(id) {
		return "", errors.New("没有这本书")
	}
	base, err := filepath.Abs(root)
	if err != nil {
		return "", errors.New("没有这本书")
	}
	dir := filepath.Join(base, id)
	rel, err := filepath.Rel(base, dir)
	if err != nil || escapes(rel) {
		return "", errors.New("没有这本书")
	}
	return dir, nil
}

func bookDir(root, id string) (string, error) {
	dir, err := bookPath(root, id)
	if err != nil {
		return "", err
	}
	info, err := os.Stat(dir)
	if err != nil || !info.IsDir() {
		return "", errors.New("没有这本书")
	}
	return dir, nil
}

func escapes(rel string) bool {
	return rel == ".." || strings.HasPrefix(rel, ".."+string(filepath.Separator))
}
