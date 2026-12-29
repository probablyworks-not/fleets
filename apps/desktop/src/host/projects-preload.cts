import { contextBridge, ipcRenderer, webUtils } from "electron";
contextBridge.exposeInMainWorld(
  "podsProjects",
  Object.freeze({
    list: () => ipcRenderer.invoke("pods:projects-list"),
    choose: () => ipcRenderer.invoke("pods:projects-choose"),
    drop: (file: File) => {
      let path = "";
      try {
        path = webUtils.getPathForFile(file);
      } catch {
        /* reject non-file input */
      }
      return ipcRenderer.invoke("pods:projects-drop", path);
    },
    discard: (token: string) =>
      ipcRenderer.invoke("pods:projects-discard", token),
    onMenu: (callback: (action: string) => void) => {
      const listener = (_event: Electron.IpcRendererEvent, action: string) => {
        if (
          ["home", "new-project", "search", "toggle-sidebar"].includes(action)
        )
          callback(action);
      };
      ipcRenderer.on("pods:projects-menu", listener);
      return () => {
        ipcRenderer.removeListener("pods:projects-menu", listener);
      };
    },
    register: (token: string) =>
      ipcRenderer.invoke("pods:projects-register", token),
    goals: (projectId: string, sessionId: string) =>
      ipcRenderer.invoke("pods:session-goals", projectId, sessionId),
    propose: (projectId: string, intent: string, key: string) =>
      ipcRenderer.invoke("pods:conductor-propose", projectId, intent, key),
    getProposal: (projectId: string, proposalId: string) =>
      ipcRenderer.invoke("pods:conductor-get", projectId, proposalId),
    decideProposal: (
      projectId: string,
      proposalId: string,
      digest: string,
      decision: "confirm" | "cancel",
      key: string,
    ) =>
      ipcRenderer.invoke(
        "pods:conductor-decide",
        projectId,
        proposalId,
        digest,
        decision,
        key,
      ),
    sessions: (projectId: string, afterId?: string) =>
      ipcRenderer.invoke("pods:projects-sessions", projectId, afterId),
  }),
);
