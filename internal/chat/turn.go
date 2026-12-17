package chat

import (
	"context"
	"errors"
	"io"
	"strings"

	"github.com/cloudwego/eino/schema"
)

const (
	// KindContinue asks for text after the insertion point.
	KindContinue = "continue"
	// KindEdit asks for text that replaces the selection.
	KindEdit = "edit"
)

// Turn is one rewrite. Before, Selection, and After are the manuscript
// around the insertion point.
type Turn struct {
	Kind       string
	Outline    string
	Beat       string
	Characters string
	Before     string
	Selection  string
	After      string
	Ask        string
	Image      *Image
	Model      string
	Provider   string
}

// Result is the text to show. Stopped means the user cancelled and the
// text is only what had arrived.
type Result struct {
	Text    string
	Stopped bool
}

// Generator writes one answer. report receives the text so far.
type Generator func(ctx context.Context, prompt string, image *Image, report func(string)) (string, error)

// Run checks the picture and the selection, then calls gen once.
// Cancelling ctx keeps a partial answer, or returns 已停下。 when none arrived.
// Errors pass through Redact. A blind model is refused before gen runs.
func Run(ctx context.Context, gen Generator, turn Turn, secrets []string) (Result, error) {
	prompt, image, err := prepare(turn)
	if err != nil {
		return Result{}, err
	}
	if ctx.Err() != nil {
		return Result{}, errors.New("已停下。")
	}
	var partial string
	report := func(text string) {
		if text == "" || text == partial {
			return
		}
		partial = text
	}
	text, err := gen(ctx, prompt, image, report)
	if ctx.Err() != nil {
		if trimmed := strings.TrimSpace(partial); trimmed != "" {
			return Result{Text: trimmed, Stopped: true}, nil
		}
		return Result{}, errors.New("已停下。")
	}
	if err != nil {
		return Result{}, cleanError(err, secrets)
	}
	text = strings.TrimSpace(text)
	if text == "" {
		text = strings.TrimSpace(partial)
	}
	if text == "" {
		return Result{}, errors.New(Redact("模型没有写出文字。", secrets))
	}
	return Result{Text: text}, nil
}

func prepare(turn Turn) (string, *Image, error) {
	image, err := TakeImage(turn.Image)
	if err != nil {
		return "", nil, err
	}
	var prompt string
	switch turn.Kind {
	case KindContinue:
		prompt = ContinuePrompt(turn.Before, turn.Outline, turn.Beat, turn.Characters)
		if ask := strings.TrimSpace(turn.Ask); ask != "" {
			prompt = "用户说：\n" + ask + "\n\n" + prompt
		}
	case KindEdit:
		if strings.TrimSpace(turn.Ask) == "" {
			return "", nil, errors.New("先写一句要它怎么改。")
		}
		if strings.TrimSpace(turn.Selection) == "" {
			return "", nil, errors.New("先在正文里选中要改的段落。")
		}
		prompt = EditPrompt(turn.Ask, turn.Outline, turn.Beat, turn.Characters, turn.Before, turn.Selection, turn.After, image != nil)
	default:
		return "", nil, errors.New("不知道要续写还是润色。")
	}
	if image != nil && !SeesImages(turn.Provider, turn.Model) {
		return "", nil, errors.New("这个角色不能读图。")
	}
	return prompt, image, nil
}

func cleanError(err error, secrets []string) error {
	message := Redact(err.Error(), secrets)
	if missing.MatchString(message) {
		return errors.New("还没有接上模型。")
	}
	if message == "" {
		message = "模型没有写完。"
	}
	return errors.New(message)
}

// Generate streams one answer in the endpoint's protocol.
func Generate(ctx context.Context, endpoint Endpoint, prompt string, image *Image, report func(string)) (string, error) {
	chatModel, err := Open(ctx, endpoint)
	if err != nil {
		return "", err
	}
	stream, err := chatModel.Stream(ctx, []*schema.Message{userMessage(prompt, image)})
	if err != nil {
		return "", err
	}
	defer stream.Close()
	var built strings.Builder
	for {
		chunk, err := stream.Recv()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return built.String(), err
		}
		if chunk == nil || chunk.Content == "" {
			continue
		}
		built.WriteString(chunk.Content)
		if report != nil {
			report(built.String())
		}
	}
	return built.String(), nil
}

func userMessage(prompt string, image *Image) *schema.Message {
	if image == nil {
		return &schema.Message{Role: schema.User, Content: prompt}
	}
	data := image.Data
	return &schema.Message{
		Role: schema.User,
		UserInputMultiContent: []schema.MessageInputPart{
			{Type: schema.ChatMessagePartTypeText, Text: prompt},
			{Type: schema.ChatMessagePartTypeImageURL, Image: &schema.MessageInputImage{
				MessagePartCommon: schema.MessagePartCommon{Base64Data: &data, MIMEType: image.MIMEType},
			}},
		},
	}
}
