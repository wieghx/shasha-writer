import type { ModelRole, ModelRoute, PublicSettings } from "./types";
import { providerLabel } from "./provider-label.ts";

export function routeLabel(route: ModelRoute, settings: PublicSettings): string {
  if (route === "local") return settings.localModel ? `本机 ${settings.localModel}` : "本地模型";
  if (route === "gateway") return settings.gatewayModel || "自定义网关";
  if (route === "catalog") {
    const provider = settings.catalog.find((item) => item.id === settings.catalogProvider);
    const model = provider?.models.find((item) => item.id === settings.catalogModel);
    if (provider && model) return `${providerLabel(provider)} / ${model.name}`;
    return "目录里的模型";
  }
  return settings.deepseekModel === "deepseek-flash" ? "DeepSeek Flash" : "DeepSeek V4 Pro";
}

export type MentionHit = { ok: true; role: ModelRole } | { ok: false; message: string };

/** The first @称呼 in the message picks a role. One role can be used without @. */
export function resolveMention(text: string, roles: readonly ModelRole[]): MentionHit {
  if (roles.length === 0) {
    return { ok: false, message: "先在设置里给模型起一个称呼，比如 @编辑。" };
  }
  const found = text.match(/@([^\s@]{1,16})/);
  if (!found) {
    if (roles.length === 1) return { ok: true, role: roles[0] };
    return { ok: false, message: `点名一个角色：${roles.map((role) => `@${role.mention}`).join("、")}` };
  }
  const role = roles.find((item) => item.mention === found[1]);
  if (!role) return { ok: false, message: `没有叫「${found[1]}」的角色。到设置里加上。` };
  return { ok: true, role };
}

export function mentionQuery(text: string): string | null {
  const found = text.match(/@([^\s@]*)$/);
  return found ? found[1] : null;
}
