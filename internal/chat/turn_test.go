package chat

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/cloudwego/eino/schema"
)

func TestRunRefusesABlindModelBeforeGenerating(t *testing.T) {
	called := false
	_, err := Run(context.Background(), func(context.Context, string, *Image, func(string)) (string, error) {
		called = true
		return "不该写。", nil
	}, Turn{
		Kind:  KindContinue,
		Model: "deepseek-chat",
		Image: &Image{MIMEType: "image/png", Data: "aGk="},
	}, nil)
	if called || err == nil || err.Error() != "这个角色不能读图。" {
		t.Fatalf("called %v err %v", called, err)
	}
}

func TestRunPassesAnImageTheModelCanSee(t *testing.T) {
	var got *Image
	var prompt string
	result, err := Run(context.Background(), func(_ context.Context, text string, image *Image, _ func(string)) (string, error) {
		prompt = text
		got = image
		return "看过了。", nil
	}, Turn{
		Kind:      KindEdit,
		Ask:       "按这张图改。",
		Selection: "海边",
		Model:     "gpt-4o",
		Image:     &Image{MIMEType: "image/jpeg", Data: "aGk="},
	}, nil)
	if err != nil || result.Text != "看过了。" || got == nil || got.MIMEType != "image/jpeg" {
		t.Fatalf("result %+v image %+v err %v", result, got, err)
	}
	if !strings.Contains(prompt, "海边") || !strings.Contains(prompt, "只输出用来替换选段的文字。") {
		t.Fatalf("prompt %s", prompt)
	}
}

func TestRunStopKeepsPartial(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	result, err := Run(ctx, func(ctx context.Context, _ string, _ *Image, report func(string)) (string, error) {
		report("半截")
		cancel()
		<-ctx.Done()
		return "全文", ctx.Err()
	}, Turn{Kind: KindContinue, Before: "海边"}, nil)
	if err != nil || !result.Stopped || result.Text != "半截" {
		t.Fatalf("result %+v err %v", result, err)
	}
}

func TestRunStopWithNothing(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	called := false
	_, err := Run(ctx, func(context.Context, string, *Image, func(string)) (string, error) {
		called = true
		return "全文", nil
	}, Turn{Kind: KindContinue}, nil)
	if called || err == nil || err.Error() != "已停下。" {
		t.Fatalf("called %v err %v", called, err)
	}
}

func TestRunRedactsAKeyInTheError(t *testing.T) {
	secret := "sk-test-abcdefghijklmnopqrstuvwxyz123456"
	_, err := Run(context.Background(), func(context.Context, string, *Image, func(string)) (string, error) {
		return "", errors.New("request failed " + secret)
	}, Turn{Kind: KindContinue}, []string{secret})
	if err == nil || strings.Contains(err.Error(), secret) || !strings.Contains(err.Error(), "•••") {
		t.Fatalf("err %v", err)
	}
	_, err = Run(context.Background(), func(context.Context, string, *Image, func(string)) (string, error) {
		return "", errors.New("MISSING_CREDENTIAL")
	}, Turn{Kind: KindContinue}, nil)
	if err == nil || err.Error() != "还没有接上模型。" {
		t.Fatalf("err %v", err)
	}
}

func TestEditNeedsASelection(t *testing.T) {
	_, err := Run(context.Background(), func(context.Context, string, *Image, func(string)) (string, error) {
		return "不该写。", nil
	}, Turn{Kind: KindEdit, Ask: "改一改"}, nil)
	if err == nil || err.Error() != "先在正文里选中要改的段落。" {
		t.Fatalf("err %v", err)
	}
}

func TestUserMessageUsesBase64(t *testing.T) {
	message := userMessage("看图", &Image{MIMEType: "image/png", Data: "aGk="})
	if message.Content != "" || len(message.UserInputMultiContent) != 2 {
		t.Fatalf("message %+v", message)
	}
	image := message.UserInputMultiContent[1].Image
	if image == nil || image.Base64Data == nil || *image.Base64Data != "aGk=" || image.MIMEType != "image/png" {
		t.Fatalf("image %+v", image)
	}
	if message.UserInputMultiContent[0].Type != schema.ChatMessagePartTypeText {
		t.Fatalf("part %+v", message.UserInputMultiContent[0])
	}
}
