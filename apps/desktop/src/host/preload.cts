import { contextBridge, ipcRenderer } from "electron";
contextBridge.exposeInMainWorld(
  "podsFixture",
  Object.freeze({ summary: () => ipcRenderer.invoke("pods:fixture-summary") }),
);
