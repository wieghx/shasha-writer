/**
 * @param {string} text
 * @param {readonly string[]} secrets
 */
export function redact(text, secrets = []) {
  let out = String(text);
  const ranked = [...secrets].filter((item) => item.length >= 6).sort((a, b) => b.length - a.length);
  for (const secret of ranked) out = out.split(secret).join("•••");
  out = out.replace(/sk-[A-Za-z0-9_-]{8,}/g, "sk-•••");
  out = out.replace(/Bearer\s+\S+/gi, "Bearer •••");
  return out.slice(0, 500);
}
