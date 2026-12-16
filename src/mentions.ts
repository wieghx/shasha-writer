import type { ModelRole, ModelRoute, PublicSettings } from "./types";
import { providerLabel } from "./provider-label.ts";

export function routeLabel(route: ModelRoute, settings: PublicSettings): string {
  if (route === "local") return settings.localModel ? `本机 ${settings.localModel}` : "本地模型";
  if (route === "gateway") {
    const gateways = settings.gateways ?? [];
    const gateway = gateways.find((item) => item.id === settings.gatewayId)
      ?? (gateways.length === 1 ? gateways[0] : undefined);
    if (!gateway) return "自定义网关";
    const name = gateway.name || gateway.id;
    return gateway.model ? `${name} / ${gateway.model}` : name;
  }
  if (route === "catalog") {
    const provider = settings.catalog.find((item) => item.id === settings.catalogProvider);
    const model = provider?.models.find((item) => item.id === settings.catalogModel);
    if (provider && model) return `${providerLabel(provider)} / ${model.name}`;
    return "目录里的模型";
  }
  return settings.deepseekModel === "deepseek-flash" ? "DeepSeek Flash" : "DeepSeek V4 Pro";
}

export type RoleChoice = {
  key: string;
  label: string;
  route: ModelRoute;
  gatewayId: string;
  model: string;
};

export function roleTargetKey(role: { route: ModelRoute; gatewayId?: string; model?: string }): string {
  return `${role.route}|${role.gatewayId ?? ""}|${role.model ?? ""}`;
}

function choice(route: ModelRoute, gatewayId: string, model: string, label: string): RoleChoice {
  return { key: roleTargetKey({ route, gatewayId, model }), label, route, gatewayId, model };
}

export function roleChoices(settings: PublicSettings): RoleChoice[] {
  const choices = [
    choice("deepseek", "", "", routeLabel("deepseek", settings)),
    choice("catalog", "", "", routeLabel("catalog", settings)),
  ];
  const gateways = settings.gateways ?? [];
  if (gateways.length === 0) choices.push(choice("gateway", "", "", "自定义网关"));
  for (const gateway of gateways) {
    const models = gateway.models.length > 0 ? gateway.models : gateway.model ? [{ id: gateway.model, name: gateway.model }] : [];
    const name = gateway.name || gateway.id;
    if (models.length === 0) {
      choices.push(choice("gateway", gateway.id, "", name));
      continue;
    }
    for (const model of models) {
      choices.push(choice("gateway", gateway.id, model.id, `${name} / ${model.name || model.id}`));
    }
  }
  choices.push(choice("local", "", "", routeLabel("local", settings)));
  return choices;
}

export type MentionHit = { ok: true; role: ModelRole } | { ok: false; message: string };

/** The first @称呼 in the message picks a role. One role can be used without @. */
export function resolveMention(text: string, roles: readonly ModelRole[], preferredId = ""): MentionHit {
  if (roles.length === 0) {
    return { ok: false, message: "先在设置里给模型起一个称呼，比如 @编辑。" };
  }
  const found = text.match(/@([^\s@]{1,16})/);
  if (!found) {
    const preferred = roles.find((role) => role.id === preferredId);
    if (preferred) return { ok: true, role: preferred };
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
