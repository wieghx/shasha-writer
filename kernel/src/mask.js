/**
 * Same preview as DeepSeek Harness: keep the mark before the first hyphen or
 * underscore, plus five and four code points, only when eight stay hidden.
 * @param {string} value
 */
export function maskSecret(value) {
  const chars = Array.from(value);
  const split = chars.findIndex((char) => char === "-" || char === "_");
  const providerEnd = split + 1;
  const hidden = chars.length - providerEnd - 5 - 4;
  if (hidden < 8) return "•".repeat(chars.length);
  return `${chars.slice(0, providerEnd + 5).join("")}${"•".repeat(hidden)}${chars.slice(-4).join("")}`;
}
