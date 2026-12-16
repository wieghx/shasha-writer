package chat

import (
	"bytes"
	"encoding/base64"
	"errors"
)

// DecodePicture turns a file or clipboard image into the form a turn can carry.
func DecodePicture(data []byte) (*Image, error) {
	kind := sniffPicture(data)
	if kind == "" {
		return nil, errors.New("这张图读不了。")
	}
	encoded := base64.StdEncoding.EncodeToString(data)
	return TakeImage(&Image{MIMEType: kind, Data: encoded})
}

func sniffPicture(data []byte) string {
	switch {
	case bytes.HasPrefix(data, []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n'}):
		return "image/png"
	case len(data) >= 3 && data[0] == 0xff && data[1] == 0xd8 && data[2] == 0xff:
		return "image/jpeg"
	case bytes.HasPrefix(data, []byte("GIF87a")), bytes.HasPrefix(data, []byte("GIF89a")):
		return "image/gif"
	case len(data) >= 12 && bytes.HasPrefix(data, []byte("RIFF")) && bytes.Equal(data[8:12], []byte("WEBP")):
		return "image/webp"
	default:
		return ""
	}
}
