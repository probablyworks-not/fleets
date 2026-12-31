import { contextBridge, ipcRenderer, webUtils } from "electron";
contextBridge.exposeInMainWorld(
  "podsProjects",
  Object.freeze({
    currentPlan: (p: string, s: string) =>
      ipcRenderer.invoke("pods:current-plan", p, s),
    freezeCheck: (request: unknown) =>
      ipcRenderer.invoke("pods:freeze-check", request),
    producedDiff: (request: unknown) =>
      ipcRenderer.invoke("pods:produced-diff", request),
    core: (request: unknown) => ipcRenderer.invoke("pods:core", request),
    startNativeHost: () => ipcRenderer.invoke("pods:start-native-host"),
    workspaceInfo: () => ipcRenderer.invoke("pods:workspace-info"),
    execution: (request: unknown) =>
      ipcRenderer.invoke("pods:execution", request),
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
    staffPlan: (
      p: string,
      s: string,
      g: string,
      r: number,
      selection: unknown,
    ) => ipcRenderer.invoke("pods:staff-plan", p, s, g, r, selection),
    listBriefs: (p: string, s: string, r: number) =>
      ipcRenderer.invoke("pods:list-briefs", p, s, r),
    inspectBriefContext: (p: string, s: string, r: number, b: string) =>
      ipcRenderer.invoke("pods:inspect-brief-context", p, s, r, b),
    readPlan: (project: string, session: string, revision: number) =>
      ipcRenderer.invoke("pods:read-plan", project, session, revision),
    draftPlan: (
      project: string,
      session: string,
      goal: string,
      revision: number,
      path: string,
      expected: string,
    ) =>
      ipcRenderer.invoke(
        "pods:draft-plan",
        project,
        session,
        goal,
        revision,
        path,
        expected,
      ),
    readContract: (
      project: string,
      session: string,
      plan: number,
      task: string,
      revision: number,
    ) =>
      ipcRenderer.invoke(
        "pods:read-contract",
        project,
        session,
        plan,
        task,
        revision,
      ),
    listDocuments: (project: string, session: string) =>
      ipcRenderer.invoke("pods:list-documents", project, session),
    openDocument: (
      project: string,
      session: string,
      artifact: string,
      revision: number,
      digest: string,
    ) =>
      ipcRenderer.invoke(
        "pods:open-document",
        project,
        session,
        artifact,
        revision,
        digest,
      ),
    writeDefinition: (
      project: string,
      session: string,
      artifact: string,
      body: string,
    ) =>
      ipcRenderer.invoke(
        "pods:write-definition",
        project,
        session,
        artifact,
        body,
      ),
    draftAcceptance: (
      project: string,
      session: string,
      plan: number,
      task: string,
      expected: string,
      artifact: string,
      revision: number,
      digest: string,
    ) =>
      ipcRenderer.invoke(
        "pods:draft-acceptance",
        project,
        session,
        plan,
        task,
        expected,
        artifact,
        revision,
        digest,
      ),
    decideAcceptance: (
      project: string,
      session: string,
      plan: number,
      task: string,
      revision: number,
      digest: string,
      decision: "approved" | "declined",
    ) =>
      ipcRenderer.invoke(
        "pods:decide-acceptance",
        project,
        session,
        plan,
        task,
        revision,
        digest,
        decision,
      ),
    sessions: (projectId: string, afterId?: string) =>
      ipcRenderer.invoke("pods:projects-sessions", projectId, afterId),
  }),
);
