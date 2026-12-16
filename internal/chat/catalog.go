package chat

// Model is one model a catalog provider offers.
type Model struct {
	ID         string
	Name       string
	SeesImages bool
}

// Provider is one official route. The model id can be changed before it is saved.
type Provider struct {
	ID       string
	Name     string
	Protocol string
	BaseURL  string
	Models   []Model
	// Note is shown when the provider does not choose a model id.
	Note string
}

// Catalog is the desk's own list of gateways. It is not a live directory.
func Catalog() []Provider {
	return []Provider{
		{ID: "deepseek", Name: "DeepSeek", Protocol: ProtocolCompletions, BaseURL: "https://api.deepseek.com/v1", Models: []Model{
			{ID: "deepseek-chat", Name: "DeepSeek Chat"},
			{ID: "deepseek-reasoner", Name: "DeepSeek Reasoner"},
			{ID: "deepseek-flash", Name: "DeepSeek Flash", SeesImages: true},
		}},
		{ID: "moonshot", Name: "Kimi", Protocol: ProtocolCompletions, BaseURL: "https://api.moonshot.cn/v1", Models: []Model{
			{ID: "moonshot-v1-auto", Name: "Kimi auto"},
			{ID: "moonshot-v1-128k", Name: "Kimi 128k"},
			{ID: "moonshot-v1-8k-vision-preview", Name: "Kimi 看图", SeesImages: true},
		}},
		{ID: "zhipu", Name: "智谱", Protocol: ProtocolCompletions, BaseURL: "https://open.bigmodel.cn/api/paas/v4", Models: []Model{
			{ID: "glm-4-plus", Name: "GLM-4 Plus"},
			{ID: "glm-4v-plus", Name: "GLM-4V", SeesImages: true},
		}},
		{ID: "qwen", Name: "通义", Protocol: ProtocolCompletions, BaseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1", Models: []Model{
			{ID: "qwen-plus", Name: "Qwen Plus"},
			{ID: "qwen-vl-plus", Name: "Qwen VL", SeesImages: true},
		}},
		{ID: "minimax", Name: "MiniMax", Protocol: ProtocolCompletions, BaseURL: "https://api.minimaxi.com/v1", Models: []Model{
			{ID: "MiniMax-Text-01", Name: "MiniMax Text"},
		}},
		{ID: "mimo", Name: "小米", Protocol: ProtocolCompletions, BaseURL: "https://api.xiaomimimo.com/v1", Models: []Model{
			{ID: "mimo-v2-flash", Name: "MiMo"},
		}},
		{ID: "siliconflow", Name: "硅基流动", Protocol: ProtocolCompletions, BaseURL: "https://api.siliconflow.cn/v1", Models: []Model{
			{ID: "deepseek-ai/DeepSeek-V3", Name: "DeepSeek V3"},
		}},
		{ID: "ark", Name: "火山方舟", Protocol: ProtocolCompletions, BaseURL: "https://ark.cn-beijing.volces.com/api/v3", Note: "这家的模型 ID 要自己填。"},
		{ID: "openai", Name: "OpenAI", Protocol: ProtocolCompletions, BaseURL: "https://api.openai.com/v1", Models: []Model{
			{ID: "gpt-4o", Name: "GPT-4o", SeesImages: true},
			{ID: "gpt-4.1", Name: "GPT-4.1", SeesImages: true},
		}},
		{ID: "openai-responses", Name: "OpenAI 响应", Protocol: ProtocolResponses, BaseURL: "https://api.openai.com/v1", Models: []Model{
			{ID: "gpt-4o", Name: "GPT-4o", SeesImages: true},
		}},
		{ID: "anthropic", Name: "Claude 官方", Protocol: ProtocolAnthropic, BaseURL: "https://api.anthropic.com", Models: []Model{
			{ID: "claude-sonnet-4-5", Name: "Claude Sonnet", SeesImages: true},
			{ID: "claude-haiku-4-5", Name: "Claude Haiku", SeesImages: true},
		}},
		{ID: "gemini", Name: "Gemini", Protocol: ProtocolGemini, BaseURL: "https://generativelanguage.googleapis.com/v1beta", Models: []Model{
			{ID: "gemini-2.5-flash", Name: "Gemini Flash", SeesImages: true},
			{ID: "gemini-2.5-pro", Name: "Gemini Pro", SeesImages: true},
		}},
	}
}

// ProviderForModel reports how SeesImages should treat a catalog model.
// A model that is not in the catalog keeps the loose name check.
func ProviderForModel(modelName string) string {
	if modelName == "deepseek-flash" {
		return "deepseek-official"
	}
	for _, item := range Catalog() {
		for _, model := range item.Models {
			if model.ID != modelName {
				continue
			}
			if model.SeesImages {
				return "catalog-vision"
			}
			return "catalog-blind"
		}
	}
	return ""
}
