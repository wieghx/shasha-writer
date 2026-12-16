// Package settings stores the model route. The key stays in a credentials file.
package settings

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/wieghx/shasha-writer/internal/chat"
	"github.com/wieghx/shasha-writer/internal/library"
	"gopkg.in/yaml.v3"
)

const keyName = "MODEL_API_KEY"

// View is what the window may show. It never includes the key.
type View struct {
	Protocol string
	BaseURL  string
	Model    string
	Key      KeyView
	Roles    []chat.Role
	Ready    bool
}

// KeyView is a masked preview of the stored key.
type KeyView struct {
	Configured bool
	Masked     string
}

// Patch changes the fields that are set. An empty key is left as it is.
// ClearKey removes it.
type Patch struct {
	Protocol *string
	BaseURL  *string
	Model    *string
	Key      *string
	Roles    *[]chat.Role
	ClearKey bool
}

type stored struct {
	Protocol string      `json:"protocol,omitempty"`
	BaseURL  string      `json:"baseURL"`
	Model    string      `json:"model"`
	Roles    []chat.Role `json:"roles,omitempty"`
}

var (
	mentionPattern = regexp.MustCompile(`^[\p{L}\p{N}_-]{1,16}$`)
	uuidPattern    = regexp.MustCompile(`(?i)^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
)

type credentials struct {
	Version int               `yaml:"version"`
	Refs    map[string]string `yaml:"refs"`
}

// DefaultHome is the settings directory beside the books directory.
// SHASHA_HOME overrides it.
func DefaultHome() (string, error) {
	if home := os.Getenv("SHASHA_HOME"); home != "" {
		return home, nil
	}
	books, err := library.DefaultRoot()
	if err != nil {
		return "", err
	}
	return filepath.Join(filepath.Dir(books), "home"), nil
}

// Public reads the route without the key.
func Public(home string) (View, error) {
	settings, creds, err := readBoth(home)
	if err != nil {
		return View{}, err
	}
	return viewOf(settings, creds), nil
}

// Save applies a patch and returns the redacted view.
func Save(home string, patch Patch) (View, error) {
	settings, creds, err := readBoth(home)
	if err != nil {
		return View{}, err
	}
	if patch.Protocol != nil {
		protocol, err := chat.NormalizeProtocol(*patch.Protocol)
		if err != nil {
			return View{}, err
		}
		settings.Protocol = protocol
	}
	if patch.BaseURL != nil {
		base := strings.TrimSpace(*patch.BaseURL)
		if base != "" {
			base, err = chat.NormalizeBaseURL(base)
			if err != nil {
				return View{}, err
			}
		}
		settings.BaseURL = base
	}
	if patch.Model != nil {
		modelName := strings.TrimSpace(*patch.Model)
		if modelName != "" {
			modelName, err = chat.NormalizeModel(modelName)
			if err != nil {
				return View{}, err
			}
		}
		settings.Model = modelName
	}
	if patch.Roles != nil {
		roles, err := normalizeRoles(*patch.Roles)
		if err != nil {
			return View{}, err
		}
		settings.Roles = roles
	}
	if creds.Refs == nil {
		creds.Refs = map[string]string{}
	}
	if patch.ClearKey {
		delete(creds.Refs, keyName)
	} else if patch.Key != nil {
		key := strings.TrimSpace(*patch.Key)
		if key != "" {
			if strings.ContainsAny(key, "\r\n") || len(key) > 4000 {
				return View{}, errors.New("密钥格式不对。")
			}
			creds.Refs[keyName] = key
		}
	}
	if err := writeBoth(home, settings, creds); err != nil {
		return View{}, err
	}
	return viewOf(settings, creds), nil
}

// Endpoint is the route with the raw key, for a model call. Do not show it.
func Endpoint(home string) (chat.Endpoint, error) {
	settings, creds, err := readBoth(home)
	if err != nil {
		return chat.Endpoint{}, err
	}
	view := viewOf(settings, creds)
	if _, err := chat.NormalizeProtocol(settings.Protocol); err != nil {
		return chat.Endpoint{}, err
	}
	if !view.Ready {
		return chat.Endpoint{}, errors.New("还没有接上模型。")
	}
	return chat.Endpoint{Protocol: view.Protocol, BaseURL: settings.BaseURL, Model: settings.Model, APIKey: creds.Refs[keyName]}, nil
}

func viewOf(settings stored, creds credentials) View {
	key := creds.Refs[keyName]
	protocol, err := chat.NormalizeProtocol(settings.Protocol)
	view := View{
		Protocol: protocol,
		BaseURL:  settings.BaseURL,
		Model:    settings.Model,
		Key:      KeyView{Configured: key != "", Masked: maskSecret(key)},
		Roles:    append([]chat.Role(nil), settings.Roles...),
	}
	view.Ready = err == nil && view.Key.Configured && view.Model != "" && checkBase(view.BaseURL) == nil
	return view
}

func readBoth(home string) (stored, credentials, error) {
	var settings stored
	var creds credentials
	text, err := os.ReadFile(filepath.Join(home, "shasha-settings.json"))
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return settings, creds, errors.New("设置读不了。")
	}
	if err == nil {
		if err := json.Unmarshal(text, &settings); err != nil {
			return settings, creds, errors.New("设置读不了。")
		}
	}
	raw, err := os.ReadFile(filepath.Join(home, ".credentials.yaml"))
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return settings, creds, errors.New("凭据文件读不了，没有改动。")
	}
	if err == nil {
		if err := yaml.Unmarshal(raw, &creds); err != nil || creds.Refs == nil && len(raw) > 0 && !bytesEmpty(raw) {
			if err != nil {
				return settings, creds, errors.New("凭据文件读不了，没有改动。")
			}
		}
	}
	if creds.Refs == nil {
		creds.Refs = map[string]string{}
	}
	return settings, creds, nil
}

func bytesEmpty(raw []byte) bool {
	return strings.TrimSpace(string(raw)) == ""
}

func writeBoth(home string, settings stored, creds credentials) error {
	if err := os.MkdirAll(home, 0o700); err != nil {
		return errors.New("设置写不了。")
	}
	text, err := json.MarshalIndent(settings, "", "  ")
	if err != nil {
		return errors.New("设置写不了。")
	}
	if err := replace(filepath.Join(home, "shasha-settings.json"), append(text, '\n'), 0o644); err != nil {
		return err
	}
	creds.Version = 1
	raw, err := yaml.Marshal(creds)
	if err != nil {
		return errors.New("凭据文件写不了。")
	}
	return replace(filepath.Join(home, ".credentials.yaml"), raw, 0o600)
}

func replace(file string, text []byte, mode os.FileMode) error {
	tmp := file + ".tmp"
	if err := os.WriteFile(tmp, text, mode); err != nil {
		return errors.New("设置写不了。")
	}
	if err := os.Chmod(tmp, mode); err != nil {
		return errors.New("设置写不了。")
	}
	if err := os.Rename(tmp, file); err != nil {
		return errors.New("设置写不了。")
	}
	return os.Chmod(file, mode)
}

func normalizeRoles(raw []chat.Role) ([]chat.Role, error) {
	if len(raw) > 8 {
		return nil, errors.New("角色最多八个。")
	}
	roles := make([]chat.Role, 0, len(raw))
	seen := map[string]bool{}
	for _, item := range raw {
		mention := strings.TrimSpace(item.Mention)
		if !mentionPattern.MatchString(mention) {
			if mention == "" {
				return nil, errors.New("给角色起一个称呼。")
			}
			return nil, errors.New("称呼用文字或数字，不要空格。")
		}
		if seen[mention] {
			return nil, errors.New("两个角色不要用同一个称呼。")
		}
		seen[mention] = true
		brief := strings.TrimSpace(item.Brief)
		if utf8.RuneCountInString(brief) > 400 {
			brief = string([]rune(brief)[:400])
		}
		modelName := strings.TrimSpace(item.Model)
		if modelName != "" {
			var err error
			modelName, err = chat.NormalizeModel(modelName)
			if err != nil {
				return nil, err
			}
		}
		id := strings.TrimSpace(item.ID)
		if !uuidPattern.MatchString(id) {
			id = uuid.NewString()
		}
		roles = append(roles, chat.Role{ID: id, Mention: mention, Brief: brief, Model: modelName})
	}
	return roles, nil
}

func checkBase(value string) error {
	_, err := chat.NormalizeBaseURL(value)
	return err
}

// maskSecret keeps the mark before the first hyphen or underscore, plus five
// and four code points, only when eight stay hidden.
func maskSecret(value string) string {
	if value == "" {
		return ""
	}
	chars := []rune(value)
	split := -1
	for i, char := range chars {
		if char == '-' || char == '_' {
			split = i
			break
		}
	}
	providerEnd := split + 1
	hidden := len(chars) - providerEnd - 5 - 4
	if hidden < 8 {
		return strings.Repeat("•", len(chars))
	}
	return string(chars[:providerEnd+5]) + strings.Repeat("•", hidden) + string(chars[len(chars)-4:])
}
