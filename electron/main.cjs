const { app, BrowserWindow, ipcMain, nativeTheme, shell } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const cli = path.join(root, "kernel", "src", "cli.js");
const icon = path.join(root, "public", "icon.png");

function booksRoot() {
  return path.join(app.getPath("userData"), "books");
}

function novelDir(id) {
  if (typeof id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new Error("没有这本书");
  }
  const base = path.resolve(booksRoot());
  const dir = path.resolve(base, id);
  if (!dir.startsWith(base + path.sep)) throw new Error("没有这本书");
  return dir;
}

function nodeBin() {
  return process.env.SHASHA_NODE && fs.existsSync(process.env.SHASHA_NODE) ? process.env.SHASHA_NODE : "node";
}

let kernel = null;
let kernelSeq = 0;
const kernelWaiters = new Map();

function failKernel(error) {
  const current = kernel;
  kernel = null;
  if (current && current.child.exitCode === null) current.child.kill();
  for (const [id, waiter] of kernelWaiters) {
    clearTimeout(waiter.timer);
    kernelWaiters.delete(id);
    waiter.reject(error);
  }
}

function startKernel() {
  const child = spawn(nodeBin(), [cli, "serve"], {
    cwd: path.join(root, "kernel"),
    env: {
      ...process.env,
      SHASHA_BOOKS_ROOT: booksRoot(),
    },
  });
  let buffer = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    buffer += chunk;
    let newline = buffer.indexOf("\n");
    while (newline !== -1) {
      const line = buffer.slice(0, newline);
      buffer = buffer.slice(newline + 1);
      newline = buffer.indexOf("\n");
      if (!line.trim()) continue;
      let message;
      try {
        message = JSON.parse(line);
      } catch {
        continue;
      }
      const waiter = kernelWaiters.get(message.id);
      if (!waiter) continue;
      if (message.event === "delta") {
        if (typeof message.text === "string") waiter.onDelta?.(message.text);
        continue;
      }
      clearTimeout(waiter.timer);
      kernelWaiters.delete(message.id);
      if (message.ok) waiter.resolve(message.result);
      else waiter.reject(new Error(message.error || "内核没有完成"));
    }
  });
  child.on("error", (error) => failKernel(error));
  child.on("close", () => {
    if (kernel?.child !== child) return;
    failKernel(new Error("内核没有完成"));
  });
  kernel = { child };
  return kernel;
}

function kernelAlive() {
  return kernel !== null && kernel.child.exitCode === null && !kernel.child.killed;
}

function kernelCall(command, payload, timeoutMs, onDelta) {
  const current = kernelAlive() ? kernel : startKernel();
  const id = (kernelSeq += 1);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const waiter = kernelWaiters.get(id);
      kernelWaiters.delete(id);
      waiter?.reject(new Error("内核超时"));
      failKernel(new Error("内核超时"));
    }, timeoutMs);
    kernelWaiters.set(id, { resolve, reject, timer, onDelta });
    current.child.stdin.write(`${JSON.stringify({ id, command, payload: payload ?? {} })}\n`);
  });
}

const WINDOW_BACKGROUND = {
  paper: "#f3efe6",
  lamp: "#f4e6cf",
  ink: "#1c1916",
};
const APPEARANCE_PREFERENCES = new Set(["paper", "lamp", "ink", "system"]);

function appearanceFile() {
  return path.join(app.getPath("userData"), "appearance.json");
}

function readAppearancePreference() {
  try {
    const raw = JSON.parse(fs.readFileSync(appearanceFile(), "utf8"));
    if (APPEARANCE_PREFERENCES.has(raw.preference)) return raw.preference;
  } catch {
    // 第一次打开，或文件坏了，就用纸。
  }
  return "paper";
}

function resolvedTheme(preference) {
  if (preference === "ink" || preference === "lamp" || preference === "paper") return preference;
  return nativeTheme.shouldUseDarkColors ? "ink" : "paper";
}

function nativeThemeSource(preference) {
  if (preference === "system") return "system";
  if (preference === "ink") return "dark";
  return "light";
}

function rememberAppearance(preference) {
  if (!APPEARANCE_PREFERENCES.has(preference)) return;
  try {
    fs.mkdirSync(path.dirname(appearanceFile()), { recursive: true });
    fs.writeFileSync(appearanceFile(), `${JSON.stringify({ preference })}\n`);
  } catch {
    // 记不住时，这次窗口仍然换色。下次打开再由页面写回来。
  }
}

function applyNativeAppearance(theme, preference) {
  const background = WINDOW_BACKGROUND[theme];
  if (!background) return;
  nativeTheme.themeSource = nativeThemeSource(preference);
  for (const win of BrowserWindow.getAllWindows()) win.setBackgroundColor(background);
}

function createWindow(background) {
  const win = new BrowserWindow({
    title: "Shasha Writer",
    icon,
    width: 1200,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    center: true,
    backgroundColor: background,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  win.once("ready-to-show", () => win.show());

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    win.loadURL(devUrl);
    return;
  }
  win.loadFile(path.join(root, "dist", "index.html"));
  return win;
}

app.whenReady().then(() => {
  if (process.platform === "darwin") app.dock.setIcon(icon);
  const openingPreference = readAppearancePreference();
  const openingTheme = resolvedTheme(openingPreference);
  nativeTheme.themeSource = nativeThemeSource(openingPreference);
  ipcMain.handle("appearance-set", (_event, payload) => {
    const theme = typeof payload === "string" ? payload : payload?.theme;
    const requested = typeof payload === "string" ? payload : payload?.preference;
    if (!WINDOW_BACKGROUND[theme]) return;
    const preference = APPEARANCE_PREFERENCES.has(requested) ? requested : theme;
    applyNativeAppearance(theme, preference);
    rememberAppearance(preference);
  });
  ipcMain.handle("kernel-doctor", () => kernelCall("doctor", undefined, 30_000));
  ipcMain.handle("settings-get", () => kernelCall("settings-get", undefined, 30_000));
  ipcMain.handle("settings-save", (_event, patch) => {
    if (!patch || typeof patch !== "object") throw new Error("设置格式不对。");
    return kernelCall("settings-save", patch, 30_000);
  });
  ipcMain.handle("local-models", (_event, baseURL) => {
    if (baseURL !== undefined && typeof baseURL !== "string") throw new Error("本地地址无法识别。");
    return kernelCall("local-models", { baseURL: baseURL || "" }, 15_000);
  });
  ipcMain.handle("gateway-models", (_event, probe) => {
    if (!probe || typeof probe !== "object") throw new Error("请求格式不对。");
    if (probe.baseURL !== undefined && typeof probe.baseURL !== "string") throw new Error("网关地址无法识别。");
    if (probe.protocol !== undefined && typeof probe.protocol !== "string") throw new Error("协议认不出。");
    if (probe.key !== undefined && typeof probe.key !== "string") throw new Error("密钥格式不对。");
    if (probe.providerId !== undefined && typeof probe.providerId !== "string") throw new Error("这家接口认不出。");
    return kernelCall("gateway-models", {
      baseURL: probe.baseURL || "",
      protocol: probe.protocol || "",
      key: probe.key || "",
      providerId: probe.providerId || "",
    }, 20_000);
  });
  ipcMain.handle("library-list", () => kernelCall("library-list", undefined, 30_000));
  ipcMain.handle("library-open", (_event, target) => {
    const id = typeof target === "string" ? target : target?.id;
    const chapterId = typeof target === "object" && target ? target.chapterId : undefined;
    if (typeof id !== "string") throw new Error("没有这本书");
    return kernelCall("library-open", { id, chapterId }, 30_000);
  });
  ipcMain.handle("library-create", (_event, book) => {
    if (!book || typeof book !== "object") throw new Error("这本书的格式不对。");
    return kernelCall("library-create", book, 30_000);
  });
  ipcMain.handle("library-save", (_event, book) => {
    if (!book || typeof book !== "object") throw new Error("这本书的格式不对。");
    return kernelCall("library-save", book, 30_000);
  });
  ipcMain.handle("chapter-create", (_event, bookId) => {
    if (typeof bookId !== "string") throw new Error("没有这本书");
    return kernelCall("chapter-create", { id: bookId }, 30_000);
  });
  ipcMain.handle("chapter-remove", (_event, bookId, chapterId) => {
    if (typeof bookId !== "string" || typeof chapterId !== "string") throw new Error("没有这一章");
    return kernelCall("chapter-remove", { id: bookId, chapterId }, 30_000);
  });
  ipcMain.handle("chapter-read", (_event, bookId, chapterId) => {
    if (typeof bookId !== "string" || typeof chapterId !== "string") throw new Error("没有这一章");
    return kernelCall("chapter-read", { id: bookId, chapterId }, 30_000);
  });
  ipcMain.handle("write", (event, body) => {
    if (!body || (body.kind !== "continue" && body.kind !== "polish" && body.kind !== "edit")) {
      throw new Error("不知道要续写还是润色。");
    }
    return kernelCall("write", { ...body, novelDir: novelDir(body.bookId) }, 200_000, (text) => {
      if (!event.sender.isDestroyed()) event.sender.send("write-delta", text);
    });
  });
  ipcMain.handle("write-cancel", () => kernelCall("cancel", {}, 10_000));
  ipcMain.handle("open-external", (_event, url) => {
    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
      return Promise.reject(new Error("只打开网页链接"));
    }
    return shell.openExternal(url);
  });
  createWindow(WINDOW_BACKGROUND[openingTheme] || WINDOW_BACKGROUND.paper);
});

app.on("before-quit", () => {
  if (kernel) kernel.child.kill();
});

app.on("window-all-closed", () => {
  app.quit();
});
