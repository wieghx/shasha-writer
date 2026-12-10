import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { appearanceOf, nativeSource, parsePreference, resolveTheme, windowBackground, type ThemeId } from "./theme.ts";

test("an unknown theme preference stays on paper", () => {
  assert.equal(parsePreference(null), "paper");
  assert.equal(parsePreference(""), "paper");
  assert.equal(parsePreference("neon"), "paper");
  assert.equal(parsePreference("lamp"), "lamp");
  assert.equal(parsePreference("system"), "system");
});

test("system theme follows the operating system and leaves a chosen theme alone", () => {
  assert.equal(resolveTheme("system", false), "paper");
  assert.equal(resolveTheme("system", true), "ink");
  assert.equal(resolveTheme("lamp", true), "lamp");
  assert.equal(resolveTheme("ink", false), "ink");
});

test("only ink asks the window for a dark native appearance", () => {
  assert.equal(appearanceOf("paper"), "light");
  assert.equal(appearanceOf("lamp"), "light");
  assert.equal(appearanceOf("ink"), "dark");
});

test("following the system leaves the native theme source alone", () => {
  assert.equal(nativeSource("system"), "system");
  assert.equal(nativeSource("paper"), "light");
  assert.equal(nativeSource("lamp"), "light");
  assert.equal(nativeSource("ink"), "dark");
  const main = readFileSync(new URL("../electron/main.cjs", import.meta.url), "utf8");
  assert.match(main, /function nativeThemeSource\(preference\)/);
  assert.match(main, /if \(preference === "system"\) return "system";/);
  assert.match(main, /if \(preference === "ink"\) return "dark";/);
});

test("the window background is the same paper color as the theme", () => {
  const css = readFileSync(new URL("./theme.css", import.meta.url), "utf8");
  const main = readFileSync(new URL("../electron/main.cjs", import.meta.url), "utf8");
  const themes: ThemeId[] = ["paper", "lamp", "ink"];
  for (const theme of themes) {
    const color = windowBackground(theme);
    assert.match(css, new RegExp(`data-theme="${theme}"[\\s\\S]*?--paper: ${color}`));
    assert.match(main, new RegExp(`${theme}: "${color}"`));
  }
});
