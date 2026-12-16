export type KeyView = { configured: boolean; masked: string };

export type CatalogModel = { id: string; name: string; seesImages?: boolean };

export type CatalogProvider = { id: string; name: string; models: CatalogModel[] };

export type LocalModelInfo = { id: string; name: string };

export type LocalModels = { ok: boolean; models: LocalModelInfo[]; message: string };

export type GatewayProtocol =
  | "openai-completions"
  | "openai-responses"
  | "anthropic-messages"
  | "google-generative-ai";

export type GatewayModel = { id: string; name: string };

export type GatewayView = {
  id: string;
  name: string;
  protocol: GatewayProtocol;
  baseURL: string;
  model: string;
  models: GatewayModel[];
  key: KeyView;
};

export type GatewayInput = {
  id: string;
  name?: string;
  protocol: GatewayProtocol;
  baseURL: string;
  model: string;
  models: GatewayModel[];
  key?: string;
  clearKey?: boolean;
};

export type PublicSettings = {
  active: "deepseek" | "catalog" | "gateway" | "local";
  deepseekModel: string;
  deepseekKey: KeyView;
  catalogProvider: string;
  catalogModel: string;
  catalogKey: KeyView;
  catalogKeys: Record<string, KeyView>;
  catalog: CatalogProvider[];
  gateways: GatewayView[];
  gatewayId: string;
  localBaseURL: string;
  localModel: string;
  localKey: KeyView;
  roles: ModelRole[];
  ready: boolean;
};

export type SettingsPatch = {
  active?: PublicSettings["active"];
  deepseekModel?: string;
  deepseekKey?: string;
  clearDeepseekKey?: boolean;
  catalogProvider?: string;
  catalogModel?: string;
  catalogKey?: string;
  clearCatalogKey?: boolean;
  gateways?: GatewayInput[];
  gatewayId?: string;
  localBaseURL?: string;
  localModel?: string;
  localKey?: string;
  clearLocalKey?: boolean;
  roles?: ModelRole[];
};

export type BookSummary = { id: string; title: string; updatedAt: string };

export type ChapterSummary = { id: string; title: string; updatedAt: string };

export type CharacterCard = {
  id: string;
  name: string;
  role: string;
  motive: string;
  voice: string;
};

export type Library = { activeId: string; books: BookSummary[] };

export type OpenBook = {
  book: BookSummary;
  manuscript: string;
  outline: string;
  characters: CharacterCard[];
  chapters: ChapterSummary[];
  activeChapterId: string;
  beat: string;
};

export type ChapterText = {
  id: string;
  title: string;
  manuscript: string;
  beat: string;
};

export type PolishStyle = "plain" | "tight" | "human";

export type ModelRoute = "deepseek" | "catalog" | "gateway" | "local";

export type ModelRole = {
  id: string;
  mention: string;
  brief: string;
  route: ModelRoute;
  gatewayId?: string;
  model?: string;
};

export type WriteRequest = {
  bookId: string;
  kind: "continue" | "polish" | "edit";
  route?: ModelRoute;
  gatewayId?: string;
  model?: string;
  ask?: string;
  role?: string;
  outline: string;
  beat: string;
  characters: string;
  direction?: string;
  reference?: string;
  referenceTitle?: string;
  polishStyle?: PolishStyle;
  before: string;
  selection: string;
  after: string;
  priorAsk?: string;
  priorAnswer?: string;
  image?: { mimeType: "image/png" | "image/jpeg" | "image/webp" | "image/gif"; data: string };
};

export type WriteResult =
  | { ok: true; text: string; stopped?: boolean }
  | { ok: false; code?: string; message?: string };

export type KernelReport = { ok: boolean; pin?: string; error?: string };
