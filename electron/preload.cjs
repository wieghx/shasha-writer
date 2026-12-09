const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("shasha", {
  kernelDoctor() {
    return ipcRenderer.invoke("kernel-doctor");
  },
  openExternal(url) {
    return ipcRenderer.invoke("open-external", url);
  },
});
