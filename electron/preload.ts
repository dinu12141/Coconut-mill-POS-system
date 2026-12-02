import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("ceylonDesktop", {
  getRuntimeInfo: () => ipcRenderer.invoke("pos:get-runtime-info"),
});
