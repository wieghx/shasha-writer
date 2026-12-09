const { app, BrowserWindow, ipcMain, shell } = require("electron");
const { execFile } = require("node:child_process");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function kernelDoctor() {
  const kernel = path.join(root, "kernel");
  const cli = path.join(kernel, "src", "cli.js");
  return new Promise((resolve, reject) => {
    execFile(
      "node",
      [cli, "doctor"],
      { cwd: kernel },
      (error, stdout, stderr) => {
        const out = String(stdout || "").trim();
        if (!error) {
          resolve(out);
          return;
        }
        const err = String(stderr || "").trim();
        reject(new Error(err || out || `无法启动内核：${error.message}`));
      },
    );
  });
}

function createWindow() {
  const win = new BrowserWindow({
    title: "Shasha Writer",
    width: 960,
    height: 640,
    minWidth: 720,
    minHeight: 520,
    center: true,
    backgroundColor: "#f3efe6",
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
}

app.whenReady().then(() => {
  ipcMain.handle("kernel-doctor", () => kernelDoctor());
  ipcMain.handle("open-external", (_event, url) => {
    if (typeof url !== "string" || !/^https?:\/\//i.test(url)) {
      return Promise.reject(new Error("只打开网页链接"));
    }
    return shell.openExternal(url);
  });
  createWindow();
});

app.on("window-all-closed", () => {
  app.quit();
});
