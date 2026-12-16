package chat

import (
	"errors"
	"regexp"
	"strings"
	"unicode"
)

// visionName matches model ids that are not in a catalog.
var visionName = regexp.MustCompile(`(?i)(?:^|[^a-z0-9])(?:vl|vision|llava|pixtral|gpt-4o|gpt-4\.1|gemini|claude)(?:[^a-z0-9]|$)|-vl\b|qwen[a-z0-9_.-]*vl`)

var imageMIME = map[string]bool{
	"image/png":  true,
	"image/jpeg": true,
	"image/webp": true,
	"image/gif":  true,
}

// Image is a base64 picture the turn may attach.
type Image struct {
	MIMEType string
	Data     string
}

// SeesImages reports whether this routed model accepts an image.
// Official DeepSeek Flash can. Other official DeepSeek models cannot.
// Any other name uses the loose check.
func SeesImages(provider, modelName string) bool {
	switch provider {
	case "deepseek-official":
		return modelName == "deepseek-flash"
	case "catalog-vision":
		return true
	case "catalog-blind":
		return false
	default:
		return visionName.MatchString(modelName)
	}
}

// TakeImage checks one picture. A nil image is no image.
func TakeImage(image *Image) (*Image, error) {
	if image == nil {
		return nil, nil
	}
	data := strings.Map(func(r rune) rune {
		if unicode.IsSpace(r) {
			return -1
		}
		return r
	}, image.Data)
	if !imageMIME[image.MIMEType] || !base64Text(data) {
		return nil, errors.New("这张图读不了。")
	}
	if len(data) > 2_000_000 {
		return nil, errors.New("这张图太大。")
	}
	return &Image{MIMEType: image.MIMEType, Data: data}, nil
}

func base64Text(data string) bool {
	if data == "" {
		return false
	}
	for _, r := range data {
		switch {
		case r >= 'A' && r <= 'Z', r >= 'a' && r <= 'z', r >= '0' && r <= '9', r == '+', r == '/', r == '=':
		default:
			return false
		}
	}
	return true
}
