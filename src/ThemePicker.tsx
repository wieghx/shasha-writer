import { useSyncExternalStore } from "react";
import { readPreference, setThemePreference, subscribeTheme, type ThemePreference } from "./theme";

const CHOICES: { id: ThemePreference; name: string; note: string; preview: string }[] = [
  { id: "paper", name: "纸", note: "白天的稿纸", preview: "paper" },
  { id: "lamp", name: "灯", note: "暖色的夜里", preview: "lamp" },
  { id: "ink", name: "墨", note: "黑底写字", preview: "ink" },
  { id: "system", name: "跟随系统", note: "白天用纸，夜里用墨", preview: "system" },
];

export function ThemePicker() {
  const preference = useSyncExternalStore(subscribeTheme, readPreference, () => "paper" as const);
  return (
    <div className="theme-grid" role="radiogroup" aria-label="外观">
      {CHOICES.map((choice) => (
        <button
          key={choice.id}
          type="button"
          className="theme-card"
          data-preview={choice.preview}
          role="radio"
          aria-checked={preference === choice.id}
          onClick={() => setThemePreference(choice.id)}
        >
          <span className="theme-swatch" aria-hidden="true">
            <span />
          </span>
          <strong>{choice.name}</strong>
          <small>{choice.note}</small>
        </button>
      ))}
    </div>
  );
}
