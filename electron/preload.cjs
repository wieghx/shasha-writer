const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("shasha", {
  kernelDoctor() {
    return ipcRenderer.invoke("kernel-doctor");
  },
  openExternal(url) {
    return ipcRenderer.invoke("open-external", url);
  },
  settingsGet() {
    return ipcRenderer.invoke("settings-get");
  },
  settingsSave(patch) {
    return ipcRenderer.invoke("settings-save", patch);
  },
  localModels(baseURL) {
    return ipcRenderer.invoke("local-models", baseURL);
  },
  gatewayModels(probe) {
    return ipcRenderer.invoke("gateway-models", probe);
  },
  libraryList() {
    return ipcRenderer.invoke("library-list");
  },
  libraryOpen(target) {
    return ipcRenderer.invoke("library-open", target);
  },
  libraryCreate(book) {
    return ipcRenderer.invoke("library-create", book);
  },
  librarySave(book) {
    return ipcRenderer.invoke("library-save", book);
  },
  chapterCreate(bookId) {
    return ipcRenderer.invoke("chapter-create", bookId);
  },
  chapterRemove(bookId, chapterId) {
    return ipcRenderer.invoke("chapter-remove", bookId, chapterId);
  },
  chapterRead(bookId, chapterId) {
    return ipcRenderer.invoke("chapter-read", bookId, chapterId);
  },
  write(body) {
    return ipcRenderer.invoke("write", body);
  },
  writeCancel() {
    return ipcRenderer.invoke("write-cancel");
  },
  onWriteDelta(callback) {
    const listener = (_event, text) => callback(text);
    ipcRenderer.on("write-delta", listener);
    return () => ipcRenderer.removeListener("write-delta", listener);
  },
  appearanceSet(theme, preference) {
    return ipcRenderer.invoke("appearance-set", { theme, preference });
  },
});
