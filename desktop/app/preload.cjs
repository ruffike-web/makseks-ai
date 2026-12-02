// Exposes only printing to the app page. No file system, keys or other IPC.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("makseksDesktop", {
  listPrinters: () => ipcRenderer.invoke("makseks:list-printers"),
  printPages: (request) => ipcRenderer.invoke("makseks:print-pages", request),
});
