export const THEME_KEY = "shasha-writer.theme";

export const THEME_IDS = ["paper", "lamp", "ink"] as const;
export const PREFERENCES = ["paper", "lamp", "ink", "system"] as const;

export type ThemeId = (typeof THEME_IDS)[number];
export type ThemePreference = (typeof PREFERENCES)[number];

/** 与 theme.css 的 --paper、electron/main.cjs 的窗口底色是同一组。 */
export const WINDOW_BACKGROUND: Record<ThemeId, string> = {
  paper: "#f3efe6",
  lamp: "#f4e6cf",
  ink: "#1c1916",
};

const listeners = new Set<() => void>();
const installedFlag = "__shashaTheme";

export function parsePreference(value: string | null): ThemePreference {
  if (value === "paper" || value === "lamp" || value === "ink" || value === "system") return value;
  return "paper";
}

export function resolveTheme(preference: ThemePreference, systemDark: boolean): ThemeId {
  if (preference === "system") return systemDark ? "ink" : "paper";
  return preference;
}

export function appearanceOf(theme: ThemeId): "light" | "dark" {
  return theme === "ink" ? "dark" : "light";
}

/** 跟随系统时留给操作系统。纸和灯是浅色窗口，墨是深色窗口。 */
export function nativeSource(preference: ThemePreference): "system" | "light" | "dark" {
  if (preference === "system") return "system";
  if (preference === "ink") return "dark";
  return "light";
}

export function windowBackground(theme: ThemeId): string {
  return WINDOW_BACKGROUND[theme];
}

export function readPreference(): ThemePreference {
  try {
    return parsePreference(localStorage.getItem(THEME_KEY));
  } catch {
    return "paper";
  }
}

export function subscribeTheme(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function systemIsDark(): boolean {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

function applyTheme(theme: ThemeId, preference: ThemePreference) {
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = appearanceOf(theme);
  void window.shasha?.appearanceSet?.(theme, preference)?.catch(() => {});
}

function publish() {
  const preference = readPreference();
  applyTheme(resolveTheme(preference, systemIsDark()), preference);
  for (const listener of listeners) listener();
}

export function setThemePreference(preference: ThemePreference) {
  try {
    localStorage.setItem(THEME_KEY, preference);
  } catch {
    // 隐私模式写不进本地存储，这次切换仍然先画出来。
  }
  publish();
}

export function installTheme() {
  const host = window as Window & { [installedFlag]?: boolean };
  if (host[installedFlag]) return;
  host[installedFlag] = true;
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  const onSystem = () => {
    if (readPreference() === "system") publish();
  };
  media.addEventListener("change", onSystem);
  publish();
}
