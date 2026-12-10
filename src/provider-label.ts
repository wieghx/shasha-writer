const ALIAS: Record<string, string> = {
  xiaomi: "小米",
  "xiaomi-token-plan-ams": "小米",
  "xiaomi-token-plan-cn": "小米",
  "xiaomi-token-plan-sgp": "小米",
  "qwen-token-plan": "千问",
  "qwen-token-plan-cn": "千问",
  "qwen-token-plan-individual": "千问",
  "qwen-token-plan-individual-cn": "千问",
  moonshotai: "Kimi",
  "moonshotai-cn": "Kimi",
  "kimi-coding": "Kimi",
  zai: "智谱",
  "zai-coding-cn": "智谱",
  minimax: "MiniMax",
  "minimax-cn": "MiniMax 国内",
  google: "Gemini",
  deepseek: "DeepSeek 目录",
};

export function providerLabel(item: { id: string; name: string }): string {
  const alias = ALIAS[item.id];
  if (!alias) return item.name;
  if (alias === "DeepSeek 目录") return alias;
  return `${alias} · ${item.name}`;
}
