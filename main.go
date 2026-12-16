package main

import (
	"context"
	"log"
	"strings"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/wieghx/shasha-writer/internal/chat"
	"github.com/wieghx/shasha-writer/internal/library"
	"github.com/wieghx/shasha-writer/internal/settings"
)

// generator writes one answer. Tests replace it. The real one calls Eino.
type generator func(ctx context.Context, endpoint chat.Endpoint, prompt string, image *chat.Image, report func(string)) (string, error)

type shelf struct {
	books    []library.Book
	chapters []library.ChapterInfo
}

// desk is one window: the shelf, the chapter, and one continuation.
type desk struct {
	root     string
	home     string
	generate generator

	bookID    string
	chapterID string
	saved     string
	outline   string
	beat      string
	people    string

	books        *ui.Signal[*shelf]
	showSettings *ui.Signal[bool]
	heading      *ui.Signal[string]
	body         *ui.Signal[string]
	proposal     *ui.Signal[string]
	note         *ui.Signal[string]
	baseURL      *ui.Signal[string]
	modelName    *ui.Signal[string]
	protocol     *ui.Signal[string]
	keyInput     *ui.Signal[string]
	keyMasked    *ui.Signal[string]
	paper        *ui.TextAreaElement

	running   bool
	cancel    context.CancelFunc
	gen       int
	editing   bool
	editStart int
	editEnd   int
	editWas   string
}

func newDesk(root, home string) *desk {
	d := &desk{
		root:         root,
		home:         home,
		generate:     chat.Generate,
		books:        ui.NewSignal[*shelf](nil),
		showSettings: ui.NewSignal(false),
		heading:      ui.NewSignal("Shasha Writer"),
		body:         ui.NewSignal(""),
		proposal:     ui.NewSignal(""),
		note:         ui.NewSignal("改稿先看过，采用后才进正文。"),
		baseURL:      ui.NewSignal(""),
		modelName:    ui.NewSignal(""),
		protocol:     ui.NewSignal(chat.ProtocolCompletions),
		keyInput:     ui.NewSignal(""),
		keyMasked:    ui.NewSignal("还没有密钥。"),
	}
	if view, err := settings.Public(home); err != nil {
		d.note.Set(err.Error())
	} else {
		d.baseURL.Set(view.BaseURL)
		d.modelName.Set(view.Model)
		if view.Protocol != "" {
			d.protocol.Set(view.Protocol)
		}
		if view.Key.Configured {
			d.keyMasked.Set("密钥 " + view.Key.Masked)
		}
	}
	index, err := library.List(root)
	if err != nil {
		d.note.Set(err.Error())
		return d
	}
	d.books.Set(&shelf{books: index.Books})
	if len(index.Books) == 0 {
		d.heading.Set("还没有书。")
		return d
	}
	id := index.ActiveID
	if !hasBook(index.Books, id) {
		id = index.Books[0].ID
	}
	d.open(id)
	return d
}

func hasBook(books []library.Book, id string) bool {
	for _, book := range books {
		if book.ID == id {
			return true
		}
	}
	return false
}

func (d *desk) open(id string) {
	if err := d.saveCurrent(); err != nil {
		d.note.Set(err.Error())
		return
	}
	opened, err := library.Open(d.root, id, "")
	if err != nil {
		d.note.Set(err.Error())
		return
	}
	d.show(opened)
}

func (d *desk) show(opened library.Opened) {
	d.dropTurn()
	d.bookID = opened.Book.ID
	d.chapterID = opened.ActiveChapterID
	d.saved = opened.Manuscript
	d.outline = opened.Outline
	d.beat = opened.Beat
	d.people = formatCards(opened.Characters)
	title := opened.Book.Title
	chapter := "未命名"
	for _, item := range opened.Chapters {
		if item.ID == opened.ActiveChapterID {
			chapter = item.Title
			break
		}
	}
	d.heading.Set(title + " · " + chapter)
	d.body.Set(opened.Manuscript)
	d.proposal.Set("")
	index, err := library.List(d.root)
	books := []library.Book{}
	if err == nil {
		books = index.Books
	}
	d.books.Set(&shelf{books: books, chapters: opened.Chapters})
	d.note.Set("改稿先看过，采用后才进正文。")
}

func (d *desk) saveCurrent() error {
	if d.bookID == "" || d.chapterID == "" || d.body.Peek() == d.saved {
		return nil
	}
	manuscript := d.body.Peek()
	if err := library.Save(d.root, library.Fields{ID: d.bookID, ChapterID: d.chapterID, Manuscript: &manuscript}); err != nil {
		return err
	}
	d.saved = manuscript
	return nil
}

func (d *desk) saveClick() {
	if err := d.saveCurrent(); err != nil {
		d.note.Set(err.Error())
		return
	}
	d.note.Set("已存好。")
}

func (d *desk) newBook() {
	if err := d.saveCurrent(); err != nil {
		d.note.Set(err.Error())
		return
	}
	opened, err := library.CreateBook(d.root, "", "", "", "")
	if err != nil {
		d.note.Set(err.Error())
		return
	}
	d.show(opened)
}

func (d *desk) newChapter() {
	if d.bookID == "" {
		d.note.Set("还没有书。")
		return
	}
	if err := d.saveCurrent(); err != nil {
		d.note.Set(err.Error())
		return
	}
	opened, err := library.CreateChapter(d.root, d.bookID)
	if err != nil {
		d.note.Set(err.Error())
		return
	}
	d.show(opened)
}

func (d *desk) openChapter(id string) {
	if err := d.saveCurrent(); err != nil {
		d.note.Set(err.Error())
		return
	}
	opened, err := library.Open(d.root, d.bookID, id)
	if err != nil {
		d.note.Set(err.Error())
		return
	}
	d.show(opened)
}

func (d *desk) dropTurn() {
	d.gen++
	if d.cancel != nil {
		d.cancel()
		d.cancel = nil
	}
	d.running = false
	d.editing = false
}

func (d *desk) continueDraft() { d.start(chat.KindContinue) }

func (d *desk) rewriteSelection() { d.start(chat.KindEdit) }

func (d *desk) start(kind string) {
	if d.bookID == "" {
		d.note.Set("还没有书。")
		return
	}
	if d.running {
		d.note.Set("还在写。")
		return
	}
	if err := d.saveCurrent(); err != nil {
		d.note.Set(err.Error())
		return
	}
	body := d.body.Peek()
	turn := chat.Turn{
		Kind:       kind,
		Outline:    d.outline,
		Beat:       d.beat,
		Characters: d.people,
		Before:     body,
	}
	editing := false
	editStart, editEnd := 0, 0
	editWas := ""
	if kind == chat.KindEdit {
		selection, start, end, ok := selected(d.paper, body)
		if !ok {
			d.note.Set("先在正文里选中要改的段落。")
			return
		}
		runes := []rune(body)
		turn.Before = string(runes[:start])
		turn.Selection = selection
		turn.After = string(runes[end:])
		turn.Ask = "改得更顺一点。"
		editing = true
		editStart, editEnd, editWas = start, end, selection
	}
	endpoint, err := settings.Endpoint(d.home)
	if err != nil {
		d.note.Set(err.Error())
		return
	}
	turn.Model = endpoint.Model
	ctx, cancel := context.WithCancel(context.Background())
	token := d.gen
	d.cancel = cancel
	d.running = true
	d.editing = editing
	d.editStart, d.editEnd, d.editWas = editStart, editEnd, editWas
	d.proposal.Set("")
	d.note.Set("在写。")
	host := ui.Current()
	go func() {
		result, err := chat.Run(ctx, func(ctx context.Context, prompt string, image *chat.Image, report func(string)) (string, error) {
			return d.generate(ctx, endpoint, prompt, image, report)
		}, turn, []string{endpoint.APIKey})
		host.Post(func() {
			if token != d.gen {
				return
			}
			d.running = false
			d.cancel = nil
			if err != nil {
				d.editing = false
				d.note.Set(err.Error())
				return
			}
			d.proposal.Set(result.Text)
			if result.Stopped {
				d.note.Set("停在半截。还没写进正文。")
				return
			}
			d.note.Set("看过再采用。还没写进正文。")
		})
	}()
}

func selected(paper *ui.TextAreaElement, body string) (string, int, int, bool) {
	if paper == nil {
		return "", 0, 0, false
	}
	start, end := paper.TextSelection()
	runes := []rune(body)
	if start < 0 || end > len(runes) || start >= end {
		return "", 0, 0, false
	}
	text := string(runes[start:end])
	if strings.TrimSpace(text) == "" {
		return "", 0, 0, false
	}
	return text, start, end, true
}

func (d *desk) stop() {
	if !d.running || d.cancel == nil {
		d.note.Set("没有在写。")
		return
	}
	d.cancel()
}

func (d *desk) adopt() {
	addition := strings.TrimSpace(d.proposal.Peek())
	if addition == "" {
		d.note.Set("还没有新文字。")
		return
	}
	body := d.body.Peek()
	if d.editing {
		runes := []rune(body)
		if d.editStart < 0 || d.editEnd > len(runes) || d.editStart > d.editEnd || string(runes[d.editStart:d.editEnd]) != d.editWas {
			d.note.Set("正文已经变了，这段没有换。")
			return
		}
		d.body.Set(string(runes[:d.editStart]) + addition + string(runes[d.editEnd:]))
		d.proposal.Set("")
		d.editing = false
		d.note.Set("已放进正文。还没存盘。")
		return
	}
	if body != "" && !strings.HasSuffix(body, "\n") {
		body += "\n"
	}
	d.body.Set(body + addition + "\n")
	d.proposal.Set("")
	d.note.Set("已放进正文。还没存盘。")
}

func (d *desk) saveSettings(clear bool) {
	patch := settings.Patch{
		Protocol: str(d.protocol.Peek()),
		BaseURL:  str(d.baseURL.Peek()),
		Model:    str(d.modelName.Peek()),
		ClearKey: clear,
	}
	if !clear {
		if key := strings.TrimSpace(d.keyInput.Peek()); key != "" {
			patch.Key = str(key)
		}
	}
	view, err := settings.Save(d.home, patch)
	if err != nil {
		d.note.Set(err.Error())
		return
	}
	d.keyInput.Set("")
	if view.Key.Configured {
		d.keyMasked.Set("密钥 " + view.Key.Masked)
	} else {
		d.keyMasked.Set("还没有密钥。")
	}
	d.note.Set("模型记下了。")
}

func str(value string) *string { return &value }

var protocolChoices = []struct {
	id    string
	label string
}{
	{chat.ProtocolCompletions, "补全"},
	{chat.ProtocolResponses, "响应"},
	{chat.ProtocolAnthropic, "Claude"},
	{chat.ProtocolGemini, "Gemini"},
}

func protocolLabel(id string) string {
	for _, item := range protocolChoices {
		if item.id == id {
			return item.label
		}
	}
	if id == "" {
		return "补全"
	}
	return id
}

func formatCards(cards []library.Card) string {
	var b strings.Builder
	for _, card := range cards {
		if card.Name == "" && card.Voice == "" {
			continue
		}
		b.WriteString(card.Name)
		if card.Role != "" {
			b.WriteString("，")
			b.WriteString(card.Role)
		}
		if card.Motive != "" {
			b.WriteString("。")
			b.WriteString(card.Motive)
		}
		if card.Voice != "" {
			b.WriteString("\n口气：")
			b.WriteString(card.Voice)
		}
		b.WriteString("\n")
	}
	return strings.TrimSpace(b.String())
}

var (
	page   = s.Of(s.Width(s.Fill), s.Height(s.Fill))
	column = s.Of(s.Width(280), s.Height(s.Fill), s.Padding(12), s.Gap(8))
	sheet  = s.Of(s.Width(s.Fill), s.Height(s.Fill), s.Padding(16), s.Gap(8))
	title  = s.Of(s.FontSize(18), s.FontWeight(s.Bold))
	muted  = s.TextColor(s.Palette.TextMuted)
)

func (d *desk) view() {
	ui.Row().Style(page).Children(func() {
		ui.Column().Style(column).Children(func() {
			ui.Row().Style(s.Gap(8)).Children(func() {
				ui.Text("书").Style(title)
				ui.Button("新书").OnClick(d.newBook)
				ui.Button("设置").OnClick(func() {
					d.showSettings.Update(func(open bool) bool { return !open })
				})
			})
			ui.Show(d.showSettings, d.settingsForm, d.bookList)
		})
		ui.Column().Style(sheet).Children(func() {
			ui.Text(d.heading).Style(title)
			ui.Row().Style(s.Gap(8)).Children(func() {
				ui.Button("保存").OnClick(d.saveClick)
				ui.Button("新章").OnClick(d.newChapter)
				ui.PrimaryButton("接着写").OnClick(d.continueDraft)
			})
			ui.Row().Style(s.Gap(8)).Children(func() {
				ui.Button("改这一段").OnClick(d.rewriteSelection)
				ui.Button("停下").OnClick(d.stop)
				ui.Button("采用").OnClick(d.adopt)
			})
			d.paper = ui.TextArea(d.body).Placeholder("正文")
			d.paper.Style(s.Width(s.Fill), s.Height(s.Fill))
			ui.Text(d.proposal).Style(muted)
			ui.Text(d.note).Style(muted)
		})
	})
}

func (d *desk) bookList() {
	ui.ScrollView().Style(s.Width(s.Fill), s.Height(s.Fill)).Children(func() {
		ui.Show(func() bool {
			current := d.books.Get()
			return current == nil || len(current.books) == 0
		}, func() {
			ui.Text("还没有书。").Style(muted)
		})
		ui.For(func() []library.Book {
			current := d.books.Get()
			if current == nil {
				return nil
			}
			return current.books
		}, func(book library.Book) string { return book.ID }, func(book library.Book) {
			id := book.ID
			ui.Button(book.Title).Style(s.Width(s.Fill)).OnClick(func() { d.open(id) })
		})
		ui.Text("章节").Style(muted)
		ui.For(func() []library.ChapterInfo {
			current := d.books.Get()
			if current == nil {
				return nil
			}
			return current.chapters
		}, func(chapter library.ChapterInfo) string { return chapter.ID }, func(chapter library.ChapterInfo) {
			id := chapter.ID
			ui.Button(chapter.Title).Style(s.Width(s.Fill)).OnClick(func() { d.openChapter(id) })
		})
	})
}

func (d *desk) settingsForm() {
	ui.Text("模型").Style(title)
	ui.Text(func() string { return "协议 " + protocolLabel(d.protocol.Get()) }).Style(muted)
	ui.Row().Style(s.Gap(4)).Children(func() {
		for _, item := range protocolChoices {
			id := item.id
			ui.Button(item.label).OnClick(func() { d.protocol.Set(id) })
		}
	})
	ui.TextInput(d.baseURL).Placeholder("https://").Label("地址").Style(s.Width(s.Fill))
	ui.TextInput(d.modelName).Placeholder("模型").Label("模型").Style(s.Width(s.Fill))
	ui.Text(d.keyMasked).Style(muted)
	ui.TextInput(d.keyInput).Placeholder("贴上新密钥").Label("密钥").Style(s.Width(s.Fill))
	ui.Button("记下").OnClick(func() { d.saveSettings(false) })
	ui.Button("清除密钥").OnClick(func() { d.saveSettings(true) })
}

func main() {
	root, err := library.DefaultRoot()
	if err != nil {
		log.Fatal(err)
	}
	home, err := settings.DefaultHome()
	if err != nil {
		log.Fatal(err)
	}
	d := newDesk(root, home)
	mygo.App.WhenReady(func() {
		mygo.NewWindow(mygo.WindowOptions{
			Title:     "Shasha Writer",
			Width:     960,
			Height:    720,
			MinWidth:  640,
			MinHeight: 480,
			StateKey:  "main",
			Content:   ui.View(d.view),
		})
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
