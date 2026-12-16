package main

import (
	"context"
	"log"
	"strings"

	"github.com/egoist/mygo"
	s "github.com/egoist/mygo/style"
	"github.com/egoist/mygo/ui"
	"github.com/egoist/mygo/ui/markdown"
	"github.com/egoist/mygo/ui/richtext"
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
	selected     *ui.Signal[string]
	section      *ui.Signal[string]
	doc          *richtext.Document
	draft        *ui.Signal[string]
	writing      *ui.Signal[bool]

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
		selected:     ui.NewSignal(""),
		section:      ui.NewSignal("模型"),
		doc:          richtext.NewDocument(richtext.NewText("")),
		draft:        ui.NewSignal(""),
		writing:      ui.NewSignal(false),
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
	if d.selected != nil {
		d.selected.Set(opened.ActiveChapterID)
	}
	d.setManuscript(opened.Manuscript)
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
	manuscript := d.manuscript()
	if d.bookID == "" || d.chapterID == "" || manuscript == d.saved {
		return nil
	}
	if err := library.Save(d.root, library.Fields{ID: d.bookID, ChapterID: d.chapterID, Manuscript: &manuscript}); err != nil {
		return err
	}
	d.saved = manuscript
	return nil
}

// setManuscript shows text in the editor and the body signal.
// PlainText is what the chapter file stores. Markdown() would insert blank lines.
func (d *desk) setManuscript(text string) {
	if d.body.Peek() != text {
		d.body.Set(text)
	}
	if d.doc == nil {
		return
	}
	if d.plain() == text {
		return
	}
	d.doc.SetText(richtext.NewText(text))
}

func (d *desk) plain() string {
	if d.doc == nil {
		return d.body.Peek()
	}
	return ui.Untrack(func() string { return d.doc.Text().PlainText() })
}

// manuscript is the editor's text, which is what gets saved.
func (d *desk) manuscript() string {
	text := d.plain()
	if d.body.Peek() != text {
		d.body.Set(text)
	}
	return text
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
	if d.writing != nil {
		d.writing.Set(false)
	}
	if d.draft != nil {
		d.draft.Set("")
	}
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
	body := d.manuscript()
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
		selection, start, end, ok := d.selection(body)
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
	d.draft.Set("")
	d.writing.Set(true)
	d.proposal.Set("")
	d.note.Set("在写。")
	host := ui.Current()
	go func() {
		result, err := chat.Run(ctx, func(ctx context.Context, prompt string, image *chat.Image, report func(string)) (string, error) {
			return d.generate(ctx, endpoint, prompt, image, func(text string) {
				if report != nil {
					report(text)
				}
				arrived := text
				host.Post(func() {
					if token != d.gen {
						return
					}
					d.draft.Set(arrived)
				})
			})
		}, turn, []string{endpoint.APIKey})
		host.Post(func() {
			if token != d.gen {
				return
			}
			d.running = false
			d.cancel = nil
			d.writing.Set(false)
			if err != nil {
				d.editing = false
				d.draft.Set("")
				d.note.Set(err.Error())
				return
			}
			d.draft.Set(result.Text)
			d.proposal.Set(result.Text)
			if result.Stopped {
				d.note.Set("停在半截。还没写进正文。")
				return
			}
			d.note.Set("看过再采用。还没写进正文。")
		})
	}()
}

func (d *desk) selection(body string) (string, int, int, bool) {
	if d.doc == nil {
		return "", 0, 0, false
	}
	span := ui.Untrack(func() [2]int {
		anchor, caret := d.doc.Selection()
		if anchor > caret {
			return [2]int{caret, anchor}
		}
		return [2]int{anchor, caret}
	})
	start, end := span[0], span[1]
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
	body := d.manuscript()
	if d.editing {
		runes := []rune(body)
		if d.editStart < 0 || d.editEnd > len(runes) || d.editStart > d.editEnd || string(runes[d.editStart:d.editEnd]) != d.editWas {
			d.note.Set("正文已经变了，这段没有换。")
			return
		}
		d.setManuscript(string(runes[:d.editStart]) + addition + string(runes[d.editEnd:]))
		d.clearProposal()
		d.editing = false
		d.note.Set("已放进正文。还没存盘。")
		return
	}
	if body != "" && !strings.HasSuffix(body, "\n") {
		body += "\n"
	}
	d.setManuscript(body + addition + "\n")
	d.clearProposal()
	d.note.Set("已放进正文。还没存盘。")
}

func (d *desk) clearProposal() {
	d.proposal.Set("")
	d.draft.Set("")
	d.writing.Set(false)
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
	page   = s.Of(s.Width(s.Fill), s.Height(s.Fill), s.Align(s.Stretch))
	column = s.Of(s.Width(232), s.NoShrink(true), s.Height(s.Fill), s.Padding(12, 0), s.Gap(8), s.Background(s.Palette.Surface))
	sheet  = s.Of(s.Grow(1), s.MinWidth(0), s.Height(s.Fill), s.Padding(16, 28, 12, 28), s.Gap(10))
	title  = s.Of(s.FontSize(22), s.FontWeight(s.Semibold))
	muted  = s.Of(s.FontSize(12), s.TextColor(s.Palette.TextMuted))
)

var settingSections = []string{"模型", "外观", "语言"}

var proseMarkdown = &markdown.Options{
	PreserveLineBreaks: true,
	Theme: &markdown.Theme{
		Font:       "Songti SC",
		FontSize:   15,
		LineHeight: 1.6,
	},
}

func init() {
	light, dark := ui.LightTheme(), ui.DarkTheme()
	light.Background = s.Hex("#f7f3ea")
	light.Surface = s.Hex("#efe6d6")
	light.SurfaceHover = s.Hex("#e6dcc8")
	light.SurfacePressed = s.Hex("#ddd2ba")
	light.Border = s.Hex("#e0d5c3")
	light.Text = s.Hex("#2a241c")
	light.TextMuted = s.Hex("#8a7b68")
	light.Accent = s.Hex("#8f3d2b")
	light.AccentHover = s.Hex("#7a3324")
	light.AccentPressed = s.Hex("#662a1e")
	light.AccentText = s.Hex("#fffaf3")
	light.Selection = s.RGBA(143, 61, 43, 0.22)
	light.Focus = s.RGBA(143, 61, 43, 0.45)
	dark.Background = s.Hex("#1c1916")
	dark.Surface = s.Hex("#26211c")
	dark.SurfaceHover = s.Hex("#322c25")
	dark.SurfacePressed = s.Hex("#3c352c")
	dark.Border = s.Hex("#3a332b")
	dark.Text = s.Hex("#f4efe6")
	dark.TextMuted = s.Hex("#b3a898")
	dark.Accent = s.Hex("#e08a6d")
	dark.AccentHover = s.Hex("#e8a08a")
	dark.AccentPressed = s.Hex("#c56d52")
	dark.AccentText = s.Hex("#1c1916")
	dark.Selection = s.RGBA(224, 138, 109, 0.28)
	dark.Focus = s.RGBA(224, 138, 109, 0.5)
	paperLight, paperDark = light, dark
}

var paperLight, paperDark *ui.Theme

func (d *desk) view() {
	ui.Current().SetThemes(paperLight, paperDark)
	d.followSelection()
	ui.Row().Style(page).Children(func() {
		ui.Column().Style(column).Children(func() {
			ui.Row().Style(s.Padding(0, 12), s.Gap(6), s.Align(s.Center)).Children(func() {
				ui.Text("沙沙").Style(s.FontWeight(s.Semibold), s.Grow(1))
				ui.Button("新书").OnClick(d.newBook)
				ui.Button("设置").OnClick(func() {
					d.showSettings.Update(func(open bool) bool { return !open })
				})
			})
			d.bookList()
		})
		ui.Column().Style(sheet).Children(func() {
			ui.Show(d.showSettings, d.settingsPage, d.manuscriptPage)
		})
	})
}

func (d *desk) manuscriptPage() {
	ui.Text(d.heading).Style(title)
	ui.Toolbar(func() {
		ui.Button("保存").OnClick(d.saveClick)
		ui.Button("新章").OnClick(d.newChapter)
		ui.Spacer()
		ui.Button("改这一段").OnClick(d.rewriteSelection)
		ui.Button("停下").OnClick(d.stop)
		ui.Button("采用").OnClick(d.adopt)
		ui.PrimaryButton("接着写").OnClick(d.continueDraft)
	}).Label("改稿").Style(s.Width(s.Fill))
	richtext.EditorBase(d.doc, richtext.EditorOptions{
		Label:       "正文",
		Placeholder: "从这里写",
		Font:        "Songti SC",
		FontSize:    17,
		LineHeight:  1.75,
		// Typed marks are not stored. The chapter file stays plain text.
		NoMarkdown: true,
		OnChange: func() {
			text := d.plain()
			if d.body.Peek() != text {
				d.body.Set(text)
			}
		},
	}).Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill))
	d.proposalCard()
	ui.Text(d.note).Style(muted)
}

func (d *desk) proposalCard() {
	ui.Show(func() bool {
		return strings.TrimSpace(d.draft.Get()) != "" || strings.TrimSpace(d.proposal.Get()) != ""
	}, func() {
		ui.Column().Style(s.Padding(10, 12), s.Gap(4), s.Radius(8), s.Background(s.Palette.Surface), s.MaxHeight(200)).Children(func() {
			ui.Text("对照").Style(muted)
			ui.ScrollView().Style(s.MaxHeight(160), s.MinHeight(0)).Children(func() {
				markdown.Stream(d.draft, func() bool { return !d.writing.Get() }, proseMarkdown)
			})
		})
	})
}

func (d *desk) followSelection() {
	ui.Watch(d.selected.Get, func(id, prev string) {
		if id == "" || id == prev || id == d.chapterID {
			return
		}
		if d.hasChapter(id) {
			d.openChapter(id)
			return
		}
		if id != d.bookID {
			d.open(id)
		}
	})
}

func (d *desk) hasChapter(id string) bool {
	current := d.books.Peek()
	if current == nil {
		return false
	}
	for _, chapter := range current.chapters {
		if chapter.ID == id {
			return true
		}
	}
	return false
}

func (d *desk) bookList() {
	ui.Show(func() bool {
		current := d.books.Get()
		return current == nil || len(current.books) == 0
	}, func() {
		ui.Text("还没有书。").Style(s.Of(muted, s.Padding(0, 12)))
	})
	ui.Sidebar(d.selected, func() {
		ui.SidebarSection("书", nil, func() {
			ui.For(func() []library.Book {
				current := d.books.Get()
				if current == nil {
					return nil
				}
				return current.books
			}, func(book library.Book) string { return book.ID }, func(book library.Book) {
				ui.SidebarItem(book.ID, nil, book.Title)
			})
		})
		ui.SidebarSection("章节", nil, func() {
			ui.For(func() []library.ChapterInfo {
				current := d.books.Get()
				if current == nil {
					return nil
				}
				return current.chapters
			}, func(chapter library.ChapterInfo) string { return chapter.ID }, func(chapter library.ChapterInfo) {
				ui.SidebarItem(chapter.ID, nil, chapter.Title)
			})
		})
	}).Style(s.Grow(1), s.MinHeight(0)).Label("书目")
}

func (d *desk) settingsPage() {
	ui.Text("设置").Style(title)
	ui.Row().Style(s.Grow(1), s.MinHeight(0), s.Gap(20), s.Align(s.Stretch)).Children(func() {
		ui.Column().Style(s.Width(132), s.NoShrink(true), s.Gap(4)).Children(func() {
			for _, name := range settingSections {
				d.sectionButton(name)
			}
		})
		ui.Column().Style(s.Grow(1), s.MinWidth(0), s.Gap(8)).Children(func() {
			for _, name := range settingSections {
				d.sectionBody(name)
			}
		})
	})
	ui.Text(d.note).Style(muted)
}

func (d *desk) sectionButton(name string) {
	ui.Show(func() bool { return d.section.Get() == name }, func() {
		ui.PrimaryButton(name).Style(s.Width(s.Fill)).OnClick(func() { d.section.Set(name) })
	}, func() {
		ui.Button(name).Style(s.Width(s.Fill)).OnClick(func() { d.section.Set(name) })
	})
}

func (d *desk) sectionBody(name string) {
	ui.Show(func() bool { return d.section.Get() == name }, func() {
		switch name {
		case "模型":
			d.modelSettings()
		case "外观":
			d.lookSettings()
		case "语言":
			d.languageSettings()
		}
	})
}

func (d *desk) modelSettings() {
	ui.Text("模型").Style(s.FontWeight(s.Semibold))
	ui.Text(func() string { return "协议 " + protocolLabel(d.protocol.Get()) }).Style(muted)
	ui.Text("更多接口以后再接。").Style(muted)
	ui.Row().Style(s.Gap(6)).Children(func() {
		for _, item := range protocolChoices {
			id := item.id
			ui.Button(item.label).OnClick(func() { d.protocol.Set(id) })
		}
	})
	ui.TextInput(d.baseURL).Placeholder("https://").Label("地址").Style(s.Width(s.Fill))
	ui.TextInput(d.modelName).Placeholder("模型").Label("模型").Style(s.Width(s.Fill))
	ui.Text(d.keyMasked).Style(muted)
	ui.TextInput(d.keyInput).Placeholder("贴上新密钥").Label("密钥").Style(s.Width(s.Fill))
	ui.Row().Style(s.Gap(8)).Children(func() {
		ui.Button("记下").OnClick(func() { d.saveSettings(false) })
		ui.Button("清除密钥").OnClick(func() { d.saveSettings(true) })
	})
}

func (d *desk) lookSettings() {
	ui.Text("外观").Style(s.FontWeight(s.Semibold))
	ui.Text("壁纸以后从这里选。").Style(muted)
}

func (d *desk) languageSettings() {
	ui.Text("语言").Style(s.FontWeight(s.Semibold))
	ui.Text("界面语言以后从这里换。").Style(muted)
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
