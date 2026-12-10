import { useState } from "react";
import { providerLabel } from "./provider-label";
import { ThemePicker } from "./ThemePicker";
import type { CatalogProvider, LocalModelInfo, PublicSettings, SettingsPatch } from "./types";

const DEFAULT_LOCAL = "http://127.0.0.1:11434/v1";

const MODELS = [
  { id: "deepseek-v4-pro", label: "DeepSeek V4 Pro" },
  { id: "deepseek-flash", label: "DeepSeek Flash" },
];

function firstModel(providers: CatalogProvider[], providerId: string): string {
  return providers.find((item) => item.id === providerId)?.models[0]?.id ?? "";
}

export function SettingsScreen({
  value,
  busy,
  notice,
  onSave,
  onBack,
}: {
  value: PublicSettings;
  busy: boolean;
  notice: string;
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
  const [gatewayBaseURL, setGatewayBaseURL] = useState(value.gatewayBaseURL);
  const [gatewayModel, setGatewayModel] = useState(value.gatewayModel);
  const [gatewayKey, setGatewayKey] = useState("");
  const [clearGateway, setClearGateway] = useState(false);
  const [localBaseURL, setLocalBaseURL] = useState(value.localBaseURL || DEFAULT_LOCAL);
  const [localModel, setLocalModel] = useState(value.localModel || "");
  const [localKey, setLocalKey] = useState("");
  const [clearLocal, setClearLocal] = useState(false);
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
    setGatewayBaseURL(value.gatewayBaseURL);
    setGatewayModel(value.gatewayModel);
    setLocalBaseURL(value.localBaseURL || DEFAULT_LOCAL);
    setLocalModel(value.localModel || "");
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

  async function save() {
    setError("");
    const patch: SettingsPatch = {
      active,
      deepseekModel,
      gatewayBaseURL,
      gatewayModel,
      localBaseURL,
      localModel,
    };
    if (deepseekKey.trim()) patch.deepseekKey = deepseekKey.trim();
    else if (clearDeepseek) patch.clearDeepseekKey = true;
    if (catalogProvider) patch.catalogProvider = catalogProvider;
    if (catalogModel) patch.catalogModel = catalogModel;
    if (catalogKey.trim()) patch.catalogKey = catalogKey.trim();
    else if (clearCatalog) patch.clearCatalogKey = true;
    if (gatewayKey.trim()) patch.gatewayKey = gatewayKey.trim();
    else if (clearGateway) patch.clearGatewayKey = true;
    if (localKey.trim()) patch.localKey = localKey.trim();
    else if (clearLocal) patch.clearLocalKey = true;
    try {
      await onSave(patch);
      setDeepseekKey("");
      setCatalogKey("");
      setGatewayKey("");
      setLocalKey("");
      setClearDeepseek(false);
      setClearCatalog(false);
      setClearGateway(false);
      setClearLocal(false);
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

  return (
    <section className="panel">
      <h2>外观</h2>
      <p className="quiet-line">点一下就换，记在这台电脑上。跟随系统时，白天用纸，夜里用墨。</p>
      <ThemePicker />
      <h2>模型</h2>
      <p className="quiet-line">密钥保存在这台电脑的内核目录里。保存之后，这里只显示脱敏结果。</p>
      <fieldset>
        <legend>当前使用</legend>
        <label>
          <input
            type="radio"
            name="route"
            checked={active === "deepseek"}
            onChange={() => setActive("deepseek")}
          />
          DeepSeek 官方
        </label>
        <label>
          <input
            type="radio"
            name="route"
            checked={active === "catalog"}
            onChange={() => setActive("catalog")}
          />
          小米、千问等
        </label>
        <label>
          <input
            type="radio"
            name="route"
            checked={active === "gateway"}
            onChange={() => setActive("gateway")}
          />
          自定义网关
        </label>
        <label>
          <input
            type="radio"
            name="route"
            checked={active === "local"}
            onChange={() => setActive("local")}
          />
          本地模型
        </label>
      </fieldset>
      {active === "deepseek" ? (
        <div className="route">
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
        </div>
      ) : null}
      {active === "catalog" ? (
        <div className="route">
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
        </div>
      ) : null}
      {active === "gateway" ? (
        <div className="route">
          <label className="field">
            <span>网关地址</span>
            <input
              value={gatewayBaseURL}
              autoComplete="off"
              spellCheck={false}
              placeholder="https://example.com/v1"
              onChange={(event) => setGatewayBaseURL(event.target.value)}
            />
          </label>
          <label className="field">
            <span>网关模型 ID</span>
            <input
              value={gatewayModel}
              autoComplete="off"
              spellCheck={false}
              placeholder="模型 ID"
              onChange={(event) => setGatewayModel(event.target.value)}
            />
          </label>
          <label className="field">
            <span>网关密钥</span>
            <input
              type="password"
              value={gatewayKey}
              autoComplete="off"
              spellCheck={false}
              placeholder={value.gatewayKey.configured ? "留空则保持已保存的密钥" : "粘贴 API 密钥"}
              onChange={(event) => setGatewayKey(event.target.value)}
            />
          </label>
          <p className="quiet-line">
            {value.gatewayKey.configured ? `已保存 ${value.gatewayKey.masked}` : "还没有网关密钥"}
          </p>
          {value.gatewayKey.configured ? (
            <label className="check">
              <input
                type="checkbox"
                checked={clearGateway}
                onChange={(event) => setClearGateway(event.target.checked)}
              />
              清除网关密钥
            </label>
          ) : null}
        </div>
      ) : null}
      {active === "local" ? (
        <div className="route">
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
        </div>
      ) : null}
      {error ? <p className="note">{error}</p> : null}
      {notice ? <p className="quiet-line">{notice}</p> : null}
      <div className="assist-actions">
        <button type="button" className="primary" disabled={busy} onClick={() => void save()}>
          保存
        </button>
        <button type="button" className="quiet" onClick={onBack}>
          回到稿纸
        </button>
      </div>
    </section>
  );
}
