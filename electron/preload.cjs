// Gives the page a few safe file operations, limited to the notebook folder (see main.cjs).
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("notebookDesktop", {
  folder: () => ipcRenderer.invoke("nb:folder"),
  chooseFolder: () => ipcRenderer.invoke("nb:chooseFolder"),
  readText: (name) => ipcRenderer.invoke("nb:readText", name),
  writeText: (name, text) => ipcRenderer.invoke("nb:writeText", name, text),
  readBytes: (name) => ipcRenderer.invoke("nb:readBytes", name),
  writeBytes: (name, bytes) => ipcRenderer.invoke("nb:writeBytes", name, bytes),
  list: (dir) => ipcRenderer.invoke("nb:list", dir),
  fetchText: (url) => ipcRenderer.invoke("nb:fetchText", url),
  http: (url, init) => ipcRenderer.invoke("nb:http", url, init),
  show: () => ipcRenderer.invoke("nb:show"),
  getOpenAtLogin: () => ipcRenderer.invoke("nb:getOpenAtLogin"),
  setOpenAtLogin: (on) => ipcRenderer.invoke("nb:setOpenAtLogin", on),
});
