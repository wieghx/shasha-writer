package chat

import "testing"

func TestCatalogUsesHTTPSAndKnownProtocols(t *testing.T) {
	seen := map[string]bool{}
	for _, item := range Catalog() {
		if seen[item.ID] {
			t.Fatalf("duplicate %s", item.ID)
		}
		seen[item.ID] = true
		if _, err := NormalizeProtocol(item.Protocol); err != nil {
			t.Fatal(item.ID, err)
		}
		if _, err := NormalizeBaseURL(item.BaseURL); err != nil {
			t.Fatal(item.ID, err)
		}
		for _, model := range item.Models {
			if _, err := NormalizeModel(model.ID); err != nil {
				t.Fatal(item.ID, model.ID, err)
			}
		}
	}
	if ProviderForModel("deepseek-flash") != "deepseek-official" {
		t.Fatal(ProviderForModel("deepseek-flash"))
	}
	if ProviderForModel("glm-4v-plus") != "catalog-vision" || ProviderForModel("deepseek-chat") != "catalog-blind" {
		t.Fatalf("vision %s blind %s", ProviderForModel("glm-4v-plus"), ProviderForModel("deepseek-chat"))
	}
	if ProviderForModel("local-model") != "" {
		t.Fatal(ProviderForModel("local-model"))
	}
}
