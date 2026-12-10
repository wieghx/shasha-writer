import { Fragment, useState } from "react";
import { roleChoices, roleTargetKey } from "./mentions";
import { providerLabel } from "./provider-label";
import { ThemePicker } from "./ThemePicker";
import type {
  CatalogProvider,
  GatewayModel,
  GatewayProtocol,
  GatewayView,
  LocalModelInfo,
  ModelRole,
  ModelRoute,
  PublicSettings,
  SettingsPatch,
} from "./types";

const DEFAULT_LOCAL = "http://127.0.0.1:11434/v1";

const MODELS = [
  { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro" },
  { id: "deepseek-flash", label: "DeepSeek Flash" },
];

function firstModel(providers: CatalogProvider[], providerId: string): string {
  return providers.find((item) => item.id === providerId)?.models[0]?.id ?? "";
}

const PROTOCOLS: { id: GatewayProtocol; label: string }[] = [
  { id: "openai-completions", label: "OpenAI Chat Completions" },
  { id: "openai-responses", label: "OpenAI Responses" },
  { id: "anthropic-messages", label: "Anthropic Messages" },
  { id: "google-generative-ai", label: "Gemini API" },
];

type GatewayDraft = {
  key: string;
  id: string;
  name: string;
  protocol: GatewayProtocol;
  baseURL: string;
  model: string;
  models: GatewayModel[];
  pending: string;
  secret: string;
  clearKey: boolean;
  locked: boolean;
  found: GatewayModel[];
  note: string;
  listing: boolean;
};

function blankGateway(): GatewayDraft {
  return {
    key: crypto.randomUUID(),
    id: "",
    name: "",
    protocol: "openai-completions",
    baseURL: "",
    model: "",
    models: [],
    pending: "",
    secret: "",
    clearKey: false,
    locked: false,
    found: [],
    note: "",
    listing: false,
  };
}

function draftFromSaved(item: GatewayView): GatewayDraft {
  return {
    key: item.id,
    id: item.id,
    name: item.name === item.id ? "" : item.name,
    protocol: item.protocol,
    baseURL: item.baseURL,
    model: item.model,
    models: item.models,
    pending: "",
    secret: "",
    clearKey: false,
    locked: true,
    found: [],
    note: "",
    listing: false,
  };
}

export type SettingsPage = "look" | ModelRoute | "roles";

const NAV: { id: SettingsPage; label: string; group?: string }[] = [
  { id: "look", label: "外观" },
  { id: "deepseek", label: "DeepSeek", group: "模型接入" },
  { id: "catalog", label: "小米、千问等" },
  { id: "gateway", label: "自定义网关" },
  { id: "local", label: "本机模型" },
  { id: "roles", label: "对话角色", group: "对话" },
];

export function SettingsScreen({
  value,
  busy,
  notice,
  page,
  onPage,
  onSave,
  onBack,
}: {
  value: PublicSettings;
  busy: boolean;
  notice: string;
  page: SettingsPage;
  onPage: (page: SettingsPage) => void;
  onSave: (patch: SettingsPatch) => Promise<void>;
  onBack: () => void;
}) {
  const [active, setActive] = useState(value.active);
  const [deepseekModel, setDeepseekModel] = useState(value.deepseekModel);
  const [deepseekKey, setDeepseekKey] = useState("");
  const [clearDeepseek, setClearDeepseek] = useState(false);
  const [catalogProvider, setCatalogProvider] = useState(value.catalogProvider || value.catalog[0]?.id || "");
  const [catalogModel, setCatalogModel] = useState(
    value.catalogModel || firstModel(value.catalog, value.catalogProvider || value.catalog[0]?.id || ""),
  );
  const [catalogKey, setCatalogKey] = useState("");
  const [clearCatalog, setClearCatalog] = useState(false);
  const [modelQuery, setModelQuery] = useState("");
  const [gatewayDrafts, setGatewayDrafts] = useState<GatewayDraft[]>(() => (value.gateways ?? []).map(draftFromSaved));
  const [gatewayId, setGatewayId] = useState(value.gatewayId);
  const [localBaseURL, setLocalBaseURL] = useState(value.localBaseURL || DEFAULT_LOCAL);
  const [localModel, setLocalModel] = useState(value.localModel || "");
  const [localKey, setLocalKey] = useState("");
  const [clearLocal, setClearLocal] = useState(false);
  const [roles, setRoles] = useState<ModelRole[]>(value.roles);
  const [localModels, setLocalModels] = useState<LocalModelInfo[]>([]);
  const [listNote, setListNote] = useState("");
  const [listing, setListing] = useState(false);
  const [error, setError] = useState("");
  const [source, setSource] = useState(value);
  if (value !== source) {
    setSource(value);
    setActive(value.active);
    setDeepseekModel(value.deepseekModel);
    setCatalogProvider(value.catalogProvider || value.catalog[0]?.id || "");
    setCatalogModel(value.catalogModel || firstModel(value.catalog, value.catalogProvider || value.catalog[0]?.id || ""));
    setGatewayDrafts((value.gateways ?? []).map(draftFromSaved));
    setGatewayId(value.gatewayId);
    setLocalBaseURL(value.localBaseURL || DEFAULT_LOCAL);
    setLocalModel(value.localModel || "");
    setRoles(value.roles ?? []);
  }

  function patchRole(id: string, patch: Partial<ModelRole>) {
    setRoles((current) => current.map((role) => (role.id === id ? { ...role, ...patch } : role)));
  }

  function addRole() {
    setRoles((current) => {
      if (current.length >= 8) return current;
      const gateways = value.gateways ?? [];
      const gateway = gateways.find((item) => item.id === value.gatewayId) ?? gateways[0];
      return [
        ...current,
        {
          id: crypto.randomUUID(),
          mention: "",
          brief: "按用户的话改选中的段落，只输出改好的文字。",
          route: active,
          gatewayId: active === "gateway" ? gateway?.id ?? "" : "",
          model: active === "gateway" ? gateway?.model ?? "" : "",
        },
      ];
    });
  }

  const provider = value.catalog.find((item) => item.id === catalogProvider);
  const savedCatalogKey = value.catalogKeys[catalogProvider];
  const query = modelQuery.trim().toLowerCase();
  const models = provider?.models ?? [];
  const filtered = query
    ? models.filter((model) => `${model.name} ${model.id}`.toLowerCase().includes(query))
    : models;
  const modelOptions = filtered.some((model) => model.id === catalogModel) || !catalogModel
    ? filtered
    : models.filter((model) => model.id === catalogModel).concat(filtered);

  function chooseProvider(id: string) {
    setCatalogProvider(id);
    setCatalogKey("");
    setClearCatalog(false);
    setModelQuery("");
    const nextModels = value.catalog.find((item) => item.id === id)?.models ?? [];
    if (!nextModels.some((model) => model.id === catalogModel)) setCatalogModel(nextModels[0]?.id ?? "");
  }

  function showPage(next: SettingsPage) {
    setError("");
    onPage(next);
  }

  async function saveRoute(route: ModelRoute) {
    setError("");
    const patch: SettingsPatch = { active };
    if (route === "deepseek") {
      patch.deepseekModel = deepseekModel;
      if (deepseekKey.trim()) patch.deepseekKey = deepseekKey.trim();
      else if (clearDeepseek) patch.clearDeepseekKey = true;
    } else if (route === "catalog") {
      if (catalogProvider) patch.catalogProvider = catalogProvider;
      if (catalogModel) patch.catalogModel = catalogModel;
      if (catalogKey.trim()) patch.catalogKey = catalogKey.trim();
      else if (clearCatalog) patch.clearCatalogKey = true;
    } else if (route === "gateway") {
      const filled = gatewayDrafts.filter((item) => (
        item.id || item.baseURL || item.name || item.models.length > 0 || item.pending.trim() || item.secret.trim()
      ));
      patch.gatewayId = gatewayId;
      patch.gateways = filled.map((item) => {
        const models = item.models.slice();
        const pending = item.pending.trim();
        if (pending && !models.some((model) => model.id === pending)) models.push({ id: pending, name: pending });
        const model = item.model || models[0]?.id || "";
        return {
          id: item.id.trim(),
          name: item.name.trim(),
          protocol: item.protocol,
          baseURL: item.baseURL.trim(),
          model,
          models,
          ...(item.secret.trim() ? { key: item.secret.trim() } : {}),
          ...(item.clearKey ? { clearKey: true } : {}),
        };
      });
    } else {
      patch.localBaseURL = localBaseURL;
      patch.localModel = localModel;
      if (localKey.trim()) patch.localKey = localKey.trim();
      else if (clearLocal) patch.clearLocalKey = true;
    }
    try {
      await onSave(patch);
      if (route === "deepseek") {
        setDeepseekKey("");
        setClearDeepseek(false);
      } else if (route === "catalog") {
        setCatalogKey("");
        setClearCatalog(false);
      } else if (route === "gateway") {
        setGatewayDrafts((current) => current.map((item) => ({ ...item, secret: "", clearKey: false, pending: "" })));
      } else {
        setLocalKey("");
        setClearLocal(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function saveRoles() {
    setError("");
    try {
      await onSave({ roles });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function loadLocal() {
    setListing(true);
    setListNote("");
    try {
      const shell = window.shasha;
      if (!shell?.localModels) throw new Error("这个窗口还没有本地模型接口。重新打开一次写作台。");
      const result = await shell.localModels(localBaseURL.trim() || DEFAULT_LOCAL);
      setLocalModels(result.models);
      if (result.models.length === 1) setLocalModel(result.models[0].id);
      setListNote(result.message);
    } catch (err) {
      setLocalModels([]);
      setListNote(err instanceof Error ? err.message : String(err));
    } finally {
      setListing(false);
    }
  }

  const knownLocal = localModels.some((model) => model.id === localModel);

  function patchGateway(key: string, patch: Partial<GatewayDraft>) {
    setGatewayDrafts((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function addGatewayModel(key: string, id: string, name: string) {
    const modelId = id.trim();
    if (!modelId) return;
    setGatewayDrafts((current) => current.map((item) => {
      if (item.key !== key) return item;
      if (item.models.some((model) => model.id === modelId)) return { ...item, model: item.model || modelId, pending: "" };
      if (item.models.length >= 24) return { ...item, note: "一家最多留下 24 个模型。" };
      const models = [...item.models, { id: modelId, name: name.trim() || modelId }];
      return { ...item, models, model: item.model || modelId, pending: "", note: "" };
    }));
  }

  async function loadGateway(key: string) {
    const card = gatewayDrafts.find((item) => item.key === key);
    if (!card) return;
    patchGateway(key, { listing: true, note: "" });
    try {
      const shell = window.shasha;
      if (!shell?.gatewayModels) throw new Error("这个窗口还没有读取模型的接口。重新打开一次写作台。");
      const result = await shell.gatewayModels({
        baseURL: card.baseURL.trim(),
        protocol: card.protocol,
        ...(card.secret.trim() ? { key: card.secret.trim() } : {}),
        ...(card.locked ? { providerId: card.id } : {}),
      });
      setGatewayDrafts((current) => current.map((item) => {
        if (item.key !== key) return item;
        const only = result.models.length === 1 ? result.models[0] : undefined;
        const adopt = only && item.models.length === 0
          ? { model: only.id, models: [{ id: only.id, name: only.name }] }
          : {};
        return { ...item, found: result.models, note: result.message, listing: false, ...adopt };
      }));
    } catch (err) {
      patchGateway(key, { found: [], note: err instanceof Error ? err.message : String(err), listing: false });
    }
  }

  const title = NAV.find((item) => item.id === page)?.label ?? "设置";

  function routeStatus(route: ModelRoute) {
    if (active === route) return <p className="quiet-line">当前使用这一路。</p>;
    return (
      <button type="button" className="quiet" onClick={() => setActive(route)}>
        改用这一路
      </button>
    );
  }

  function saveBar(save: () => void) {
    return (
      <>
        {error ? <p className="note">{error}</p> : null}
        {notice ? <p className="quiet-line">{notice}</p> : null}
        <div className="assist-actions">
          <button type="button" className="primary" disabled={busy} onClick={save}>
            保存
          </button>
          <button type="button" className="quiet" onClick={onBack}>
            回到稿纸
          </button>
        </div>
      </>
    );
  }

  return (
    <div className="settings">
      <nav className="settings-nav" aria-label="设置分页">
        {NAV.map((item) => (
          <Fragment key={item.id}>
            {item.group ? <span className="group">{item.group}</span> : null}
            <button type="button" aria-current={page === item.id ? "page" : undefined} onClick={() => showPage(item.id)}>
              {item.label}
            </button>
          </Fragment>
        ))}
      </nav>
      <section className="panel">
      {page === "look" ? (
        <>
          <h2>外观</h2>
          <p className="quiet-line">点一下就换，记在这台电脑上。跟随系统时，白天用纸，夜里用墨。</p>
          <ThemePicker />
          <div className="assist-actions">
            <button type="button" className="quiet" onClick={onBack}>
              回到稿纸
            </button>
          </div>
        </>
      ) : null}
      {page === "deepseek" ? (
        <div className="route">
          <h2>{title}</h2>
          <p className="quiet-line">密钥保存在这台电脑的内核目录里。保存之后，这里只显示脱敏结果。</p>
          {routeStatus("deepseek")}
          <label className="field">
            <span>DeepSeek 模型</span>
            <select value={deepseekModel} onChange={(event) => setDeepseekModel(event.target.value)}>
              {MODELS.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>DeepSeek API 密钥</span>
            <input
              type="password"
              value={deepseekKey}
              autoComplete="off"
              spellCheck={false}
              placeholder={value.deepseekKey.configured ? "留空则保持已保存的密钥" : "粘贴 API 密钥"}
              onChange={(event) => setDeepseekKey(event.target.value)}
            />
          </label>
          <p className="quiet-line">
            {value.deepseekKey.configured ? `已保存 ${value.deepseekKey.masked}` : "还没有 DeepSeek 密钥"}
          </p>
          {value.deepseekKey.configured ? (
            <label className="check">
              <input
                type="checkbox"
                checked={clearDeepseek}
                onChange={(event) => setClearDeepseek(event.target.checked)}
              />
              清除 DeepSeek 密钥
            </label>
          ) : null}
          {saveBar(() => void saveRoute("deepseek"))}
        </div>
      ) : null}
      {page === "catalog" ? (
        <div className="route">
          <h2>{title}</h2>
          <p className="quiet-line">密钥保存在这台电脑的内核目录里。保存之后，这里只显示脱敏结果。</p>
          {routeStatus("catalog")}
          <label className="field">
            <span>提供商</span>
            <select value={catalogProvider} onChange={(event) => chooseProvider(event.target.value)}>
              {value.catalog.map((item) => (
                <option key={item.id} value={item.id}>
                  {providerLabel(item)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>筛选模型</span>
            <input
              value={modelQuery}
              autoComplete="off"
              spellCheck={false}
              placeholder="按名称或 ID 筛选"
              onChange={(event) => setModelQuery(event.target.value)}
            />
          </label>
          <label className="field">
            <span>模型</span>
            <select value={catalogModel} onChange={(event) => setCatalogModel(event.target.value)}>
              {modelOptions.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.name === model.id ? model.id : `${model.name} · ${model.id}`}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>API 密钥</span>
            <input
              type="password"
              value={catalogKey}
              autoComplete="off"
              spellCheck={false}
              placeholder={savedCatalogKey?.configured ? "留空则保持已保存的密钥" : "粘贴这一家的 API 密钥"}
              onChange={(event) => setCatalogKey(event.target.value)}
            />
          </label>
          <p className="quiet-line">
            {savedCatalogKey?.configured ? `已保存 ${savedCatalogKey.masked}` : "这一家还没有密钥"}
          </p>
          <p className="quiet-line">每一家的密钥分开保存。换一家不会清掉别家已经保存的密钥。</p>
          {savedCatalogKey?.configured ? (
            <label className="check">
              <input
                type="checkbox"
                checked={clearCatalog}
                onChange={(event) => setClearCatalog(event.target.checked)}
              />
              清除这一家的密钥
            </label>
          ) : null}
          {saveBar(() => void saveRoute("catalog"))}
        </div>
      ) : null}
      {page === "gateway" ? (
        <div className="route">
          <h2>{title}</h2>
          <p className="quiet-line">
            一家接口一个地址、一种协议、一把密钥。目录里没有的模型从这里加，可以加多家。公网地址用 https。读不到列表时，自己填模型 ID。
          </p>
          {routeStatus("gateway")}
          {gatewayDrafts.length === 0 ? <p className="quiet-line">还没有自定义接口。</p> : null}
          {gatewayDrafts.map((card) => {
            const saved = (value.gateways ?? []).find((item) => item.id === card.id);
            const knownFound = card.found.some((model) => model.id === card.pending);
            return (
              <div className="role-card" key={card.key}>
                <label className="field">
                  <span>显示名称</span>
                  <input
                    value={card.name}
                    aria-label="显示名称"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="公司网关"
                    onChange={(event) => patchGateway(card.key, { name: event.target.value })}
                  />
                </label>
                <label className="field">
                  <span>Provider ID</span>
                  <input
                    value={card.id}
                    aria-label="Provider ID"
                    autoComplete="off"
                    spellCheck={false}
                    disabled={card.locked}
                    placeholder="my-gateway"
                    onChange={(event) => {
                      const id = event.target.value.trim().toLowerCase();
                      patchGateway(card.key, { id });
                      setGatewayId((current) => (current === card.id ? id : current));
                    }}
                  />
                </label>
                {card.locked ? <p className="quiet-line">这个 ID 保存后就固定了。要换 ID，去掉这家再加一家。</p> : null}
                <label className="field">
                  <span>协议</span>
                  <select
                    aria-label="协议"
                    value={card.protocol}
                    onChange={(event) => patchGateway(card.key, { protocol: event.target.value as GatewayProtocol })}
                  >
                    {PROTOCOLS.map((protocol) => (
                      <option key={protocol.id} value={protocol.id}>
                        {protocol.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  <span>地址</span>
                  <input
                    value={card.baseURL}
                    aria-label="地址"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={card.protocol === "google-generative-ai" ? "https://example.com/v1beta" : "https://example.com/v1"}
                    onChange={(event) => patchGateway(card.key, { baseURL: event.target.value })}
                  />
                </label>
                {card.protocol === "google-generative-ai" ? (
                  <p className="quiet-line">Gemini 的地址要带上版本，例如以 /v1beta 结尾。</p>
                ) : null}
                <label className="field">
                  <span>API 密钥</span>
                  <input
                    type="password"
                    aria-label="API 密钥"
                    value={card.secret}
                    autoComplete="off"
                    spellCheck={false}
                    placeholder={saved?.key.configured ? "留空则保持已保存的密钥" : "粘贴 API 密钥"}
                    onChange={(event) => patchGateway(card.key, { secret: event.target.value })}
                  />
                </label>
                <p className="quiet-line">
                  {saved?.key.configured ? `已保存 ${saved.key.masked}` : "这一家还没有密钥"}
                </p>
                {saved?.key.configured ? (
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={card.clearKey}
                      onChange={(event) => patchGateway(card.key, { clearKey: event.target.checked })}
                    />
                    清除这一家的密钥
                  </label>
                ) : null}
                <div className="assist-actions">
                  <button type="button" className="quiet" disabled={card.listing} onClick={() => void loadGateway(card.key)}>
                    {card.listing ? "正在读取…" : "读取模型"}
                  </button>
                  {gatewayDrafts.length > 1 ? (
                    <button
                      type="button"
                      className="quiet"
                      disabled={!card.id}
                      onClick={() => setGatewayId(card.id)}
                    >
                      {gatewayId === card.id ? "对话默认用这一家" : "改成对话默认"}
                    </button>
                  ) : null}
                </div>
                {card.found.length > 0 ? (
                  <label className="field">
                    <span>读到的模型</span>
                    <select
                      aria-label="读到的模型"
                      value={knownFound ? card.pending : ""}
                      onChange={(event) => {
                        const found = card.found.find((model) => model.id === event.target.value);
                        if (found) addGatewayModel(card.key, found.id, found.name);
                      }}
                    >
                      <option value="">留一个</option>
                      {card.found.map((model) => (
                        <option key={model.id} value={model.id}>
                          {model.name === model.id ? model.id : `${model.name} · ${model.id}`}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="field">
                  <span>模型 ID</span>
                  <input
                    value={card.pending}
                    aria-label="模型 ID"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="自己填，或从上面留一个"
                    onChange={(event) => patchGateway(card.key, { pending: event.target.value })}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addGatewayModel(card.key, card.pending, card.pending);
                      }
                    }}
                  />
                </label>
                <div className="assist-actions">
                  <button type="button" className="quiet" onClick={() => addGatewayModel(card.key, card.pending, card.pending)}>
                    留下这个模型
                  </button>
                </div>
                {card.models.map((model) => (
                  <div className="model-row" key={model.id}>
                    <input
                      type="radio"
                      name={`gateway-model-${card.key}`}
                      aria-label={`对话用 ${model.name || model.id}`}
                      checked={card.model === model.id}
                      onChange={() => patchGateway(card.key, { model: model.id })}
                    />
                    <span>{model.name === model.id ? model.id : `${model.name} · ${model.id}`}</span>
                    <button
                      type="button"
                      className="quiet"
                      onClick={() => {
                        const models = card.models.filter((item) => item.id !== model.id);
                        patchGateway(card.key, { models, model: card.model === model.id ? models[0]?.id ?? "" : card.model });
                      }}
                    >
                      去掉
                    </button>
                  </div>
                ))}
                {card.note ? (
                  <p className={card.note.startsWith("读到") || card.note.startsWith("连上了") ? "quiet-line" : "note"}>{card.note}</p>
                ) : null}
                <button
                  type="button"
                  className="quiet"
                  onClick={() => {
                    setGatewayDrafts((current) => current.filter((item) => item.key !== card.key));
                    if (gatewayId === card.id) setGatewayId("");
                  }}
                >
                  去掉这家
                </button>
              </div>
            );
          })}
          {gatewayDrafts.length < 8 ? (
            <button type="button" className="quiet" onClick={() => setGatewayDrafts((current) => [...current, blankGateway()])}>
              加上一家
            </button>
          ) : null}
          {gatewayDrafts.length === 1 ? <p className="quiet-line">只接了一家时，对话就用这一家。</p> : null}
          {saveBar(() => void saveRoute("gateway"))}
        </div>
      ) : null}
      {page === "local" ? (
        <div className="route">
          <h2>{title}</h2>
          <p className="quiet-line">密钥保存在这台电脑的内核目录里。保存之后，这里只显示脱敏结果。</p>
          {routeStatus("local")}
          <label className="field">
            <span>地址</span>
            <input
              value={localBaseURL}
              autoComplete="off"
              spellCheck={false}
              placeholder={DEFAULT_LOCAL}
              onChange={(event) => setLocalBaseURL(event.target.value)}
            />
          </label>
          <div className="assist-actions">
            <button type="button" className="quiet" disabled={listing} onClick={() => void loadLocal()}>
              {listing ? "正在读取…" : "读取本机模型"}
            </button>
          </div>
          {localModels.length > 0 ? (
            <label className="field">
              <span>已发现的模型</span>
              <select
                value={knownLocal ? localModel : ""}
                onChange={(event) => setLocalModel(event.target.value)}
              >
                <option value="">选择一个</option>
                {localModels.map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.name === model.id ? model.id : `${model.name} · ${model.id}`}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <label className="field">
            <span>模型名</span>
            <input
              value={localModel}
              autoComplete="off"
              spellCheck={false}
              placeholder="qwen2.5:7b"
              onChange={(event) => setLocalModel(event.target.value)}
            />
          </label>
          <p className="quiet-line">
            默认连这台电脑上的 Ollama。密钥可以不填。局域网里别的 OpenAI 兼容接口，改地址后再读取。
          </p>
          {listNote ? <p className={listNote.startsWith("读到") || listNote.startsWith("连上了") ? "quiet-line" : "note"}>{listNote}</p> : null}
          <label className="field">
            <span>密钥</span>
            <input
              type="password"
              value={localKey}
              autoComplete="off"
              spellCheck={false}
              placeholder={value.localKey?.configured ? "留空则保持已保存的密钥" : "Ollama 不用填"}
              onChange={(event) => setLocalKey(event.target.value)}
            />
          </label>
          <p className="quiet-line">
            {value.localKey?.configured ? `已保存 ${value.localKey.masked}` : "没有填写密钥"}
          </p>
          {value.localKey?.configured ? (
            <label className="check">
              <input
                type="checkbox"
                checked={clearLocal}
                onChange={(event) => setClearLocal(event.target.checked)}
              />
              清除本地密钥
            </label>
          ) : null}
          {saveBar(() => void saveRoute("local"))}
        </div>
      ) : null}
      {page === "roles" ? (
        <>
      <h2>对话角色</h2>
      <p className="quiet-line">每个称呼绑一路已经接好的模型。在右边的对话框里用 @称呼 点它，它就按这里写的角色改选中的文字。</p>
      {roles.map((role) => (
        <div className="role-card" key={role.id}>
          <label className="field">
            <span>称呼</span>
            <input
              value={role.mention}
              maxLength={16}
              aria-label="称呼"
              placeholder="编辑"
              onChange={(event) => patchRole(role.id, { mention: event.target.value.trim() })}
            />
          </label>
          <label className="field">
            <span>用哪个模型</span>
            <select
              aria-label="用哪个模型"
              value={roleTargetKey(role)}
              onChange={(event) => {
                const picked = roleChoices(value).find((item) => item.key === event.target.value);
                if (!picked) return;
                patchRole(role.id, { route: picked.route, gatewayId: picked.gatewayId, model: picked.model });
              }}
            >
              {(() => {
                const choices = roleChoices(value);
                const key = roleTargetKey(role);
                const visible = choices.some((item) => item.key === key)
                  ? choices
                  : [{ key, label: "原来的模型已经不在了", route: role.route, gatewayId: role.gatewayId ?? "", model: role.model ?? "" }, ...choices];
                return visible.map((item) => (
                  <option key={item.key} value={item.key}>
                    {item.label}
                  </option>
                ));
              })()}
            </select>
          </label>
          <label className="field">
            <span>角色</span>
            <textarea
              value={role.brief}
              maxLength={400}
              aria-label="角色"
              placeholder="你是文字编辑。只改选中的段落，保持已经发生的事。"
              onChange={(event) => patchRole(role.id, { brief: event.target.value })}
            />
          </label>
          <button type="button" className="quiet" onClick={() => setRoles(roles.filter((item) => item.id !== role.id))}>
            去掉这个角色
          </button>
        </div>
      ))}
      {roles.length < 8 ? (
        <button type="button" className="quiet" onClick={addRole}>
          加上角色
        </button>
      ) : null}
      {saveBar(() => void saveRoles())}
        </>
      ) : null}
      </section>
    </div>
  );
}
