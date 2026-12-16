package chat

import "testing"

func TestDecodePicture(t *testing.T) {
	png := []byte{0x89, 'P', 'N', 'G', '\r', '\n', 0x1a, '\n', 1, 2, 3}
	got, err := DecodePicture(png)
	if err != nil || got.MIMEType != "image/png" || got.Data == "" {
		t.Fatalf("got %+v err %v", got, err)
	}
	if _, err = DecodePicture([]byte("hello")); err == nil || err.Error() != "这张图读不了。" {
		t.Fatalf("err %v", err)
	}
}
