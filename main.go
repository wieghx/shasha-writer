package main

import (
	"context"
	"log"
	"os"
	"strconv"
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

// roleBox and modelBox keep slices in a signal. A slice is not comparable.
type roleBox struct {
	roles []chat.Role
}

type modelBox struct {
	models []chat.ListedModel
}

// talkItem is one line in the right-hand conversation.
type talkItem struct {
	ID       string
	From     string
	Text     string
	Quote    string
	Kind     string
	Note     string
	Pending  bool
	Stopped  bool
	Error    bool
	HasImage bool
}

// talkBox keeps the conversation in a signal. A slice is not comparable.
type talkBox struct {
	items []talkItem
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

	books          *ui.Signal[*shelf]
	showSettings   *ui.Signal[bool]
	heading        *ui.Signal[string]
	body           *ui.Signal[string]
	proposal       *ui.Signal[string]
	note           *ui.Signal[string]
	baseURL        *ui.Signal[string]
	modelName      *ui.Signal[string]
	protocol       *ui.Signal[string]
	keyInput       *ui.Signal[string]
	keyMasked      *ui.Signal[string]
	selected       *ui.Signal[string]
	section        *ui.Signal[string]
	doc            *richtext.Document
	draft          *ui.Signal[string]
	writing        *ui.Signal[bool]
	ask            *ui.Signal[string]
	showNotes      *ui.Signal[bool]
	outlineText    *ui.Signal[string]
	beatText       *ui.Signal[string]
	peopleText     *ui.Signal[string]
	pictureNote    *ui.Signal[string]
	roles          *ui.Signal[*roleBox]
	localModels    *ui.Signal[*modelBox]
	localNote      *ui.Signal[string]
	mention        *ui.Signal[string]
	brief          *ui.Signal[string]
	roleModel      *ui.Signal[string]
	catalogNote    *ui.Signal[string]
	chosenProvider *ui.Signal[string]
	showTalk       *ui.Signal[bool]
	talk           *ui.Signal[*talkBox]
	picture        *chat.Image

	running   bool
	liveTalk  string
	talkSeq   int
	cancel    context.CancelFunc
	gen       int
	editing   bool
	editStart int
	editEnd   int
	editWas   string
}

func newDesk(root, home string) *desk {
	d := &desk{
		root:           root,
		home:           home,
		generate:       chat.Generate,
		books:          ui.NewSignal[*shelf](nil),
		showSettings:   ui.NewSignal(false),
		heading:        ui.NewSignal("Shasha Writer"),
		body:           ui.NewSignal(""),
		proposal:       ui.NewSignal(""),
		note:           ui.NewSignal("改稿先看过，采用后才进正文。"),
		baseURL:        ui.NewSignal(""),
		modelName:      ui.NewSignal(""),
		protocol:       ui.NewSignal(chat.ProtocolCompletions),
		keyInput:       ui.NewSignal(""),
		keyMasked:      ui.NewSignal("还没有密钥。"),
		selected:       ui.NewSignal(""),
		section:        ui.NewSignal("模型"),
		doc:            richtext.NewDocument(richtext.NewText("")),
		draft:          ui.NewSignal(""),
		writing:        ui.NewSignal(false),
		ask:            ui.NewSignal(""),
		showNotes:      ui.NewSignal(false),
		outlineText:    ui.NewSignal(""),
		beatText:       ui.NewSignal(""),
		peopleText:     ui.NewSignal(""),
		pictureNote:    ui.NewSignal(""),
		roles:          ui.NewSignal[*roleBox](nil),
		localModels:    ui.NewSignal[*modelBox](nil),
		localNote:      ui.NewSignal(""),
		mention:        ui.NewSignal(""),
		brief:          ui.NewSignal(""),
		roleModel:      ui.NewSignal(""),
		catalogNote:    ui.NewSignal(""),
		chosenProvider: ui.NewSignal(""),
		showTalk:       ui.NewSignal(true),
		talk:           ui.NewSignal[*talkBox](nil),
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
		d.roles.Set(&roleBox{roles: append([]chat.Role(nil), view.Roles...)})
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
	if d.outlineText != nil {
		d.outlineText.Set(opened.Outline)
		d.beatText.Set(opened.Beat)
		d.peopleText.Set(d.people)
	}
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
	if d.bookID == "" || d.chapterID == "" {
		return nil
	}
	manuscript := d.manuscript()
	if manuscript != d.saved {
		if err := library.Save(d.root, library.Fields{ID: d.bookID, ChapterID: d.chapterID, Manuscript: &manuscript}); err != nil {
			return err
		}
		d.saved = manuscript
	}
	return d.saveNotes()
}

// saveNotes writes the outline and the chapter beat when they differ from disk.
// It does not write the manuscript, the catalog, or the character cards.
func (d *desk) saveNotes() error {
	if d.bookID == "" || d.outlineText == nil {
		return nil
	}
	outline := d.outlineText.Peek()
	beat := d.beatText.Peek()
	if outline == d.outline && beat == d.beat {
		return nil
	}
	fields := library.Fields{ID: d.bookID, ChapterID: d.chapterID}
	if outline != d.outline {
		fields.Outline = &outline
	}
	if beat != d.beat {
		fields.Beat = &beat
	}
	if err := library.Save(d.root, fields); err != nil {
		return err
	}
	d.outline = outline
	d.beat = beat
	return nil
}

func (d *desk) saveNotesClick() {
	if err := d.saveNotes(); err != nil {
		d.note.Set(err.Error())
		return
	}
	d.note.Set("大纲记下了。")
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
	if id := d.liveTalk; id != "" {
		d.patchTalk(id, func(item *talkItem) {
			if !item.Pending {
				return
			}
			item.Pending = false
			item.Stopped = true
			if strings.TrimSpace(item.Text) == "" {
				item.Text = "已停下。"
			}
		})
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
	outline, beat, people := d.outline, d.beat, d.people
	if d.outlineText != nil {
		outline = d.outlineText.Peek()
		beat = d.beatText.Peek()
		people = d.peopleText.Peek()
	}
	ask := ""
	if d.ask != nil {
		ask = d.ask.Peek()
	}
	var roles []chat.Role
	if d.roles != nil {
		if box := d.roles.Peek(); box != nil {
			roles = box.roles
		}
	}
	rest, brief, roleModel := chat.ApplyMention(ask, roles)
	rest = strings.TrimSpace(rest)
	if brief != "" {
		if strings.TrimSpace(people) != "" {
			people += "\n"
		}
		people += brief
	}
	turn := chat.Turn{
		Kind:       kind,
		Outline:    outline,
		Beat:       beat,
		Characters: people,
		Before:     body,
		Ask:        rest,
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
		if strings.TrimSpace(rest) == "" {
			rest = "改得更顺一点。"
		}
		turn.Ask = rest
		turn.Image = d.picture
		editing = true
		editStart, editEnd, editWas = start, end, selection
	}
	endpoint, err := settings.Endpoint(d.home)
	if err != nil {
		d.note.Set(err.Error())
		return
	}
	if roleModel != "" {
		endpoint.Model = roleModel
	}
	turn.Model = endpoint.Model
	turn.Provider = chat.ProviderForModel(endpoint.Model)
	shown := strings.TrimSpace(turn.Ask)
	quote := ""
	hasImage := false
	if kind == chat.KindEdit {
		quote = compactQuote(turn.Selection)
		if shown == "" {
			shown = "改得更顺一点。"
		}
		if d.picture != nil {
			hasImage = true
			d.picture = nil
			if d.pictureNote != nil {
				d.pictureNote.Set("")
			}
		}
	} else if shown == "" {
		shown = "接着写。"
	}
	if d.ask != nil {
		d.ask.Set("")
	}
	modelID := d.beginTalk(kind, shown, quote, hasImage)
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
					d.patchTalk(modelID, func(item *talkItem) { item.Text = arrived })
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
				d.finishTalk(modelID, err.Error(), true, false)
				return
			}
			d.draft.Set(result.Text)
			d.proposal.Set(result.Text)
			d.finishTalk(modelID, result.Text, false, result.Stopped)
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
			d.markTalk("这段已经不在了。")
			return
		}
		d.setManuscript(string(runes[:d.editStart]) + addition + string(runes[d.editEnd:]))
		d.clearProposal()
		d.editing = false
		d.markTalk("已放进正文。")
		d.note.Set("已放进正文。还没存盘。")
		return
	}
	if body != "" && !strings.HasSuffix(body, "\n") {
		body += "\n"
	}
	d.setManuscript(body + addition + "\n")
	d.clearProposal()
	d.markTalk("已放进正文。")
	d.note.Set("已放进正文。还没存盘。")
}

func (d *desk) clearProposal() {
	d.proposal.Set("")
	d.draft.Set("")
	d.writing.Set(false)
}

func (d *desk) sendTalk() {
	if d.running {
		d.stop()
		return
	}
	if _, _, _, ok := d.selection(d.manuscript()); ok {
		d.rewriteSelection()
		return
	}
	d.continueDraft()
}

func (d *desk) retryLast() {
	items := d.talkItems()
	if len(items) < 2 {
		return
	}
	model := items[len(items)-1]
	user := items[len(items)-2]
	if model.From != "model" || model.Pending || user.From != "user" {
		return
	}
	ask := user.Text
	if ask == "接着写。" || ask == "改得更顺一点。" {
		ask = ""
	}
	if d.ask != nil {
		d.ask.Set(ask)
	}
	kind := model.Kind
	if kind == "" {
		kind = chat.KindContinue
	}
	d.start(kind)
}

func (d *desk) talkItems() []talkItem {
	if d.talk == nil {
		return nil
	}
	box := d.talk.Peek()
	if box == nil {
		return nil
	}
	return append([]talkItem(nil), box.items...)
}

func (d *desk) beginTalk(kind, text, quote string, hasImage bool) string {
	d.talkSeq++
	userID := "u" + strconv.Itoa(d.talkSeq)
	d.talkSeq++
	modelID := "m" + strconv.Itoa(d.talkSeq)
	items := d.talkItems()
	items = append(items,
		talkItem{ID: userID, From: "user", Text: text, Quote: quote, HasImage: hasImage},
		talkItem{ID: modelID, From: "model", Kind: kind, Pending: true},
	)
	if d.talk != nil {
		d.talk.Set(&talkBox{items: items})
	}
	d.liveTalk = modelID
	return modelID
}

func (d *desk) patchTalk(id string, fn func(*talkItem)) {
	if d.talk == nil || id == "" || fn == nil {
		return
	}
	items := d.talkItems()
	for i := range items {
		if items[i].ID != id {
			continue
		}
		fn(&items[i])
		d.talk.Set(&talkBox{items: items})
		return
	}
}

func (d *desk) finishTalk(id, text string, failed, stopped bool) {
	d.patchTalk(id, func(item *talkItem) {
		item.Pending = false
		item.Error = failed
		item.Stopped = stopped
		item.Text = text
	})
}

func (d *desk) markTalk(note string) {
	d.patchTalk(d.liveTalk, func(item *talkItem) { item.Note = note })
}

func compactQuote(text string) string {
	text = strings.Join(strings.Fields(text), " ")
	runes := []rune(text)
	if len(runes) > 48 {
		return string(runes[:48]) + "…"
	}
	return text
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

// pickImage uses the clipboard when it holds a picture, and otherwise asks
// for a file. Dialog.Open blocks, so the work stays off the UI callback.
// Tests set desk.picture and do not click 贴图.
func (d *desk) pickImage() {
	host := ui.Current()
	go func() {
		if png := mygo.Clipboard.ReadImage(); len(png) > 0 {
			host.Post(func() { d.attachPicture(png) })
			return
		}
		paths, err := mygo.Dialog.Open(mygo.OpenDialogOptions{
			Title: "选一张参考图",
			Filters: []mygo.FileFilter{{
				Name:       "图片",
				Extensions: []string{"png", "jpg", "jpeg", "gif", "webp"},
			}},
		})
		host.Post(func() {
			if err != nil {
				d.note.Set("这张图读不了。")
				return
			}
			if len(paths) == 0 {
				return
			}
			data, err := os.ReadFile(paths[0])
			if err != nil {
				d.note.Set("这张图读不了。")
				return
			}
			d.attachPicture(data)
		})
	}()
}

func (d *desk) attachPicture(data []byte) {
	image, err := chat.DecodePicture(data)
	if err != nil {
		d.note.Set(err.Error())
		return
	}
	d.picture = image
	d.pictureNote.Set("已贴上一张图。")
	d.note.Set("已贴上一张图。")
}

func (d *desk) clearImage() {
	d.picture = nil
	d.pictureNote.Set("")
	d.note.Set("参考图撤下了。")
}

func (d *desk) useProvider(item chat.Provider) {
	d.protocol.Set(item.Protocol)
	d.baseURL.Set(item.BaseURL)
	d.chosenProvider.Set(item.ID)
	if len(item.Models) > 0 {
		d.modelName.Set(item.Models[0].ID)
		d.catalogNote.Set("填进表单了。再到模型页记下。")
		d.note.Set("填进表单了。再到模型页记下。")
		return
	}
	note := item.Note
	if note == "" {
		note = "这家的模型 ID 要自己填。"
	}
	d.catalogNote.Set(note)
	d.note.Set(note)
}

func (d *desk) addRole() {
	var roles []chat.Role
	if box := d.roles.Peek(); box != nil {
		roles = append([]chat.Role(nil), box.roles...)
	}
	roles = append(roles, chat.Role{
		Mention: d.mention.Peek(),
		Brief:   d.brief.Peek(),
		Model:   d.roleModel.Peek(),
	})
	d.writeRoles(roles, true)
}

func (d *desk) removeRole(mention string) {
	var roles []chat.Role
	if box := d.roles.Peek(); box != nil {
		for _, role := range box.roles {
			if role.Mention != mention {
				roles = append(roles, role)
			}
		}
	}
	d.writeRoles(roles, false)
}

func (d *desk) writeRoles(roles []chat.Role, clear bool) {
	view, err := settings.Save(d.home, settings.Patch{Roles: &roles})
	if err != nil {
		d.note.Set(err.Error())
		return
	}
	d.roles.Set(&roleBox{roles: append([]chat.Role(nil), view.Roles...)})
	if clear {
		d.mention.Set("")
		d.brief.Set("")
		d.roleModel.Set("")
	}
	d.note.Set("角色记下了。")
}

func (d *desk) readLocalModels() {
	base := d.baseURL.Peek()
	d.localNote.Set("在读本机模型。")
	host := ui.Current()
	go func() {
		models, message, err := chat.ListModels(context.Background(), base)
		host.Post(func() {
			if err != nil {
				d.localModels.Set(&modelBox{})
				d.localNote.Set(err.Error())
				return
			}
			if len(models) > 24 {
				models = models[:24]
			}
			d.localModels.Set(&modelBox{models: models})
			d.localNote.Set(message)
		})
	}()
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

var settingSections = []string{"模型", "目录", "角色", "外观", "语言"}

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
	bar := ui.Current().TitleBar()
	d.followSelection()
	ui.Row().Style(page).Children(func() {
		ui.Column().Style(column).Children(func() {
			// The hidden title bar leaves the traffic lights over the sidebar.
			dragRoom(bar, func() bool { return bar.Get().Left > 0 })
			ui.Row().DragWindow().Style(s.Padding(0, 12), s.Gap(6), s.Align(s.Center)).Children(func() {
				ui.Text("沙沙").Style(s.FontWeight(s.Semibold), s.Grow(1))
				ui.Button("新书").OnClick(d.newBook)
				ui.Button("设置").OnClick(func() {
					d.showSettings.Update(func(open bool) bool { return !open })
				})
			})
			d.bookList()
		})
		ui.Column().Style(sheet).Children(func() {
			dragRoom(bar, func() bool { return d.showSettings.Get() && bar.Get().Right > 0 })
			ui.Show(d.showSettings, d.settingsPage, d.manuscriptPage)
		})
		ui.Show(func() bool { return !d.showSettings.Get() }, func() { d.talkColumn(bar) })
	})
}

// dragRoom keeps a strip clear of the window controls and drags the window from it.
func dragRoom(bar ui.Reader[ui.TitleBar], when func() bool) {
	ui.Show(when, func() {
		ui.Box().DragWindow().Style(s.Dynamic(func() s.Attr {
			return s.Of(s.Height(bar.Get().Bottom), s.Width(s.Fill))
		}))
	})
}

func (d *desk) manuscriptPage() {
	ui.Text(d.heading).DragWindow().Style(title)
	ui.Toolbar(func() {
		ui.Button("保存").OnClick(d.saveClick)
		ui.Button("新章").OnClick(d.newChapter)
		ui.Spacer()
		ui.Button("改这一段").OnClick(d.rewriteSelection)
		ui.Button("停下").OnClick(d.stop)
		ui.Button("采用").OnClick(d.adopt)
		ui.PrimaryButton("接着写").OnClick(d.continueDraft)
	}).Label("改稿").Style(s.Width(s.Fill))
	ui.Button("大纲").OnClick(func() {
		d.showNotes.Update(func(open bool) bool { return !open })
	})
	d.notesPanel()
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

func (d *desk) notesPanel() {
	ui.Show(func() bool { return d.showNotes.Get() }, func() {
		ui.TextArea(d.outlineText).Lines(2, 3).Placeholder("这本书要往哪写").Label("总纲").Style(s.Width(s.Fill), s.MaxHeight(96))
		ui.TextArea(d.beatText).Lines(2, 3).Placeholder("这一章的拍子").Label("章纲").Style(s.Width(s.Fill), s.MaxHeight(96))
		ui.Text("人物").Style(muted)
		ui.Text(func() string {
			text := strings.TrimSpace(d.peopleText.Get())
			if text == "" {
				return "还没有人物。"
			}
			return text
		}).Style(muted)
		ui.Button("存大纲").OnClick(d.saveNotesClick)
	})
}

func (d *desk) talkColumn(bar ui.Reader[ui.TitleBar]) {
	clearRight := func() bool { return bar.Get().Right > 0 }
	ui.Show(func() bool { return !d.showTalk.Get() }, func() {
		ui.Column().Style(s.Width(48), s.NoShrink(true), s.Height(s.Fill), s.Padding(12, 4), s.Background(s.Palette.Surface)).Children(func() {
			dragRoom(bar, clearRight)
			ui.Button("对话").OnClick(func() { d.showTalk.Set(true) })
		})
	})
	ui.Show(d.showTalk, func() {
		ui.Column().Style(s.Width(240), s.NoShrink(true), s.Height(s.Fill), s.Padding(12, 10), s.Gap(8), s.Background(s.Palette.Surface)).Children(func() {
			dragRoom(bar, clearRight)
			ui.Row().DragWindow().Style(s.Gap(8), s.Align(s.Center)).Children(func() {
				ui.Text("对话").Style(s.FontWeight(s.Semibold), s.Grow(1))
				ui.Button("收起").OnClick(func() { d.showTalk.Set(false) })
			})
			ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
				ui.Show(func() bool {
					box := d.talk.Get()
					return box == nil || len(box.items) == 0
				}, func() {
					ui.Text("选中一段，在下面说怎么改。可以用 @称呼，也可以贴一张图。").Style(muted)
				})
				ui.Column().Style(s.Gap(8), s.Width(s.Fill)).Children(func() {
					d.talkLog()
				})
			})
			d.talkCompose()
		})
	})
}

func (d *desk) talkLog() {
	ui.For(func() []talkItem {
		box := d.talk.Get()
		if box == nil {
			return nil
		}
		return box.items
	}, func(item talkItem) string { return item.ID }, func(item talkItem) {
		if item.From == "user" {
			ui.Column().Style(s.Padding(8, 10), s.Gap(4), s.Radius(8), s.Background(s.Palette.Background), s.Width(s.Fill)).Children(func() {
				if item.Quote != "" {
					ui.Text(item.Quote).Style(muted)
				}
				if item.HasImage {
					ui.Text("附了一张图。").Style(muted)
				}
				ui.Text(item.Text)
			})
			return
		}
		ui.Column().Style(s.Padding(8, 10), s.Gap(4), s.Radius(8), s.Width(s.Fill)).Children(func() {
			text := item.Text
			if item.Pending && strings.TrimSpace(text) == "" {
				text = "正在写…"
			}
			ui.Text(text)
			if item.Stopped {
				ui.Text("未写完。").Style(muted)
			}
			if item.Note != "" {
				ui.Text(item.Note).Style(muted)
			}
			if item.Error {
				ui.Button("打开设置").OnClick(func() { d.showSettings.Set(true) })
			}
			d.talkActions(item)
		})
	})
}

func (d *desk) talkActions(item talkItem) {
	if item.Pending || item.Error || strings.TrimSpace(item.Text) == "" {
		return
	}
	ui.Row().Style(s.Gap(6)).Children(func() {
		text := item.Text
		id := item.ID
		ui.Button("复制").OnClick(func() {
			mygo.Clipboard.WriteText(text)
			d.patchTalk(id, func(item *talkItem) { item.Note = "已复制。" })
		})
		ui.Show(func() bool {
			if d.writing.Get() {
				return false
			}
			box := d.talk.Get()
			return box != nil && len(box.items) > 0 && box.items[len(box.items)-1].ID == id
		}, func() {
			ui.Button("再写一次").OnClick(d.retryLast)
		})
		ui.Show(func() bool {
			return id == d.liveTalk && strings.TrimSpace(d.proposal.Get()) != ""
		}, func() {
			ui.Button("采用").OnClick(d.adopt)
		})
	})
}

func (d *desk) talkCompose() {
	ui.For(func() []chat.Role {
		box := d.roles.Get()
		if box == nil {
			return nil
		}
		return box.roles
	}, func(role chat.Role) string { return role.ID }, func(role chat.Role) {
		mention := role.Mention
		ui.Button("@" + mention).OnClick(func() {
			current := strings.TrimSpace(d.ask.Peek())
			if current == "" {
				d.ask.Set("@" + mention + " ")
				return
			}
			d.ask.Set(current + " @" + mention + " ")
		})
	})
	ui.TextArea(d.ask).Lines(2, 4).Placeholder("@编辑 把这段改得更冷一点").Label("对这段说").Style(s.Width(s.Fill), s.MaxHeight(96))
	ui.Show(func() bool { return d.pictureNote.Get() != "" }, func() {
		ui.Text(d.pictureNote).Style(muted)
	})
	ui.Row().Style(s.Gap(6)).Children(func() {
		ui.Button("贴图").OnClick(d.pickImage)
		ui.Button("撤下").OnClick(d.clearImage)
		ui.Show(d.writing, func() {
			ui.Button("停下").OnClick(d.stop)
		}, func() {
			ui.PrimaryButton("发送").OnClick(d.sendTalk)
		})
	})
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
		case "目录":
			d.catalogSettings()
		case "角色":
			d.roleSettings()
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
		ui.Button("读取本机模型").OnClick(d.readLocalModels)
	})
	ui.Show(func() bool { return d.localNote.Get() != "" }, func() {
		ui.Text(d.localNote).Style(muted)
	})
	ui.Show(func() bool {
		box := d.localModels.Get()
		return box != nil && len(box.models) > 0
	}, func() {
		ui.ScrollView().Style(s.MaxHeight(140), s.MinHeight(0), s.Width(s.Fill)).Children(func() {
			ui.For(func() []chat.ListedModel {
				box := d.localModels.Get()
				if box == nil {
					return nil
				}
				return box.models
			}, func(item chat.ListedModel) string { return item.ID }, func(item chat.ListedModel) {
				id := item.ID
				ui.Button(id).OnClick(func() {
					d.modelName.Set(id)
					d.note.Set("模型填上了。记下之后才保存。")
				})
			})
		})
	})
}

func (d *desk) catalogSettings() {
	ui.Text("目录").Style(s.FontWeight(s.Semibold))
	ui.Text("点一家，表单会填上。再到模型页记下。").Style(muted)
	ui.Show(func() bool { return d.catalogNote.Get() != "" }, func() {
		ui.Text(d.catalogNote).Style(muted)
	})
	ui.ScrollView().Style(s.Grow(1), s.MinHeight(0), s.MaxHeight(420), s.Width(s.Fill)).Children(func() {
		ui.For(func() []chat.Provider { return chat.Catalog() }, func(item chat.Provider) string { return item.ID }, func(item chat.Provider) {
			provider := item
			ui.Button(provider.Name).Style(s.Width(s.Fill)).OnClick(func() { d.useProvider(provider) })
		})
		ui.For(func() []chat.Model {
			id := d.chosenProvider.Get()
			for _, item := range chat.Catalog() {
				if item.ID == id {
					return item.Models
				}
			}
			return nil
		}, func(item chat.Model) string { return item.ID }, func(item chat.Model) {
			id := item.ID
			ui.Button(item.Name).OnClick(func() { d.modelName.Set(id) })
		})
	})
}

func (d *desk) roleSettings() {
	ui.Text("角色").Style(s.FontWeight(s.Semibold))
	ui.Text("写 @称呼 时带上这个角色的交代。称呼里不要空格。").Style(muted)
	ui.TextInput(d.mention).Placeholder("林夏").Label("称呼").Style(s.Width(s.Fill))
	ui.TextInput(d.brief).Placeholder("这个人怎么说话").Label("交代").Style(s.Width(s.Fill))
	ui.TextInput(d.roleModel).Placeholder("不填就用当前模型").Label("角色模型").Style(s.Width(s.Fill))
	ui.Button("加上").OnClick(d.addRole)
	ui.For(func() []chat.Role {
		box := d.roles.Get()
		if box == nil {
			return nil
		}
		return box.roles
	}, func(role chat.Role) string { return role.ID }, func(role chat.Role) {
		mention := role.Mention
		ui.Button("去掉" + mention).OnClick(func() { d.removeRole(mention) })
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
			Title:         "Shasha Writer",
			Width:         960,
			Height:        720,
			MinWidth:      640,
			MinHeight:     480,
			StateKey:      "main",
			TitleBarStyle: mygo.TitleBarHidden,
			Content:       ui.View(d.view),
		})
	})
	if err := mygo.App.Run(); err != nil {
		log.Fatal(err)
	}
}
