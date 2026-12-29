import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { promisify } from "node:util";

export const fixtureNames = ["Captions", "Upstarts", "Notlinear"] as const;
export const scaleFixtureNames = Array.from(
  { length: 100 },
  (_, index) => `Fixture-${String(index + 1).padStart(3, "0")}`,
);
export type ProjectView = { id: string; name: string; dirty: boolean | null };
export type SessionView = {
  id: string;
  title: string;
  status: "draft" | "canceled";
  changedAt: string;
};
export type Selection = { token: string; name: string };
export type Result<T> =
  | { ok: true; result: T }
  | { ok: false; error: { code: string; message: string } };
export type ProjectMenuAction =
  | "home"
  | "new-project"
  | "search"
  | "toggle-sidebar";
export type ProjectsAPI = {
  list: () => Promise<Result<ProjectView[]>>;
  choose: () => Promise<Result<Selection | null>>;
  register: (token: string) => Promise<Result<ProjectView>>;
  discard: (token: string) => Promise<Result<null>>;
  drop: (file: File) => Promise<Result<Selection | null>>;
  onMenu: (callback: (action: ProjectMenuAction) => void) => () => void;
  sessions: (
    projectId: string,
    afterId?: string,
  ) => Promise<Result<SessionView[]>>;
};
const execute = promisify(execFile);
const id = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const fail = (code: string, message: string): Result<never> => ({
  ok: false,
  error: { code, message },
});
const unavailable = () =>
  fail("backend_unavailable", "Could not read the fixture. Try again.");
const object = (value: unknown): Record<string, unknown> | undefined =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
const errors: Record<string, string> = {
  duplicate_project: "This repository is already registered.",
  wrong_repo: "Choose a Git repository root.",
  repo_unavailable: "Could not inspect the selected repository.",
  unsupported_repo: "This repository configuration is not supported.",
  outside_scope: "Choose a disposable fixture repository.",
  not_found: "Project not found.",
  project_not_found: "Project not found.",
  invalid_input: "The request was not valid.",
};

// Only the trusted launcher may supply state and executable paths. The renderer
// receives opaque tokens, never a state path, raw repository path or CLI payload.
export function createProjectsFixture(
  state: string,
  node: string,
  cli: string,
  cwd: string,
  scaleTest = false,
) {
  const info = lstatSync(state);
  if (
    realpathSync(state) !== state ||
    dirname(state) !== realpathSync(tmpdir()) ||
    !/^pods-ui-fixture-[a-zA-Z0-9]+$/.test(basename(state)) ||
    !info.isDirectory() ||
    info.uid !== process.getuid?.() ||
    (info.mode & 0o077) !== 0
  )
    throw new Error("Invalid fixture state");
  const repositories = join(state, "repositories");
  // The normal app never opts in to the generated scale-test names.
  const allowedNames = scaleTest ? scaleFixtureNames : fixtureNames;
  let selection: { token: string; root: string } | undefined;
  let busy = false;
  function safeRoot(root: string): boolean {
    try {
      return (
        allowedNames.some((name) => root === join(repositories, name)) &&
        realpathSync(repositories) === repositories &&
        realpathSync(root) === root &&
        lstatSync(root).isDirectory() &&
        realpathSync(join(root, ".git")) === join(root, ".git") &&
        lstatSync(join(root, ".git")).isDirectory()
      );
    } catch {
      return false;
    }
  }
  function project(value: unknown): ProjectView | undefined {
    const row = object(value);
    if (
      !row ||
      !id(row.id) ||
      typeof row.canonicalRoot !== "string" ||
      !safeRoot(row.canonicalRoot) ||
      (row.dirty !== null && typeof row.dirty !== "boolean")
    )
      return;
    return { id: row.id, name: basename(row.canonicalRoot), dirty: row.dirty };
  }
  async function command(
    operation: "project.list" | "project.register" | "sesh.list",
    input: object,
  ): Promise<Result<unknown>> {
    try {
      const { stdout, stderr } = await execute(
        node,
        [
          "--disable-warning=ExperimentalWarning",
          cli,
          state,
          operation,
          JSON.stringify(input),
        ],
        {
          cwd,
          env: { TZ: "UTC", TMPDIR: realpathSync(tmpdir()) },
          encoding: "utf8",
          timeout: 10000,
          maxBuffer: 1024 * 1024,
        },
      );
      const result = object(JSON.parse(stdout));
      return !stderr && result?.ok === true && Object.hasOwn(result, "result")
        ? { ok: true, result: result.result }
        : unavailable();
    } catch (error) {
      const e = error as { code?: unknown; stderr?: unknown; stdout?: unknown };
      if (e.code === 2 && e.stdout === "" && typeof e.stderr === "string") {
        try {
          const result = object(JSON.parse(e.stderr));
          const detail = object(result?.error);
          if (
            result?.ok === false &&
            typeof detail?.code === "string" &&
            Object.hasOwn(errors, detail.code)
          )
            return fail(detail.code, errors[detail.code]);
        } catch {
          /* fail closed */
        }
      }
      return unavailable();
    }
  }
  async function exclusive<T>(
    action: () => Promise<Result<T>>,
  ): Promise<Result<T>> {
    if (busy) return fail("busy", "A fixture request is already running.");
    busy = true;
    try {
      return await action();
    } catch {
      return unavailable();
    } finally {
      busy = false;
    }
  }
  async function list(): Promise<Result<ProjectView[]>> {
    const response = await command("project.list", {});
    if (!response.ok) return response;
    if (!Array.isArray(response.result) || response.result.length > 100)
      return unavailable();
    const rows = response.result.map(project);
    if (
      rows.some((row) => !row) ||
      new Set(rows.map((row) => row?.id)).size !== rows.length
    )
      return unavailable();
    return { ok: true, result: rows as ProjectView[] };
  }
  return {
    pickerRoot: repositories,
    list: () => exclusive(list),
    async choose(
      pick: () => Promise<string | null>,
    ): Promise<Result<Selection | null>> {
      return exclusive(async () => {
        selection = undefined;
        const root = await pick();
        if (root === null) return { ok: true, result: null };
        if (!safeRoot(root)) return fail("outside_scope", errors.outside_scope);
        const token = randomUUID();
        selection = { token, root };
        return { ok: true, result: { token, name: basename(root) } };
      });
    },
    discard(token: unknown): Promise<Result<null>> {
      return exclusive(async () => {
        if (!id(token) || token !== selection?.token)
          return fail("invalid_input", "No matching folder selection.");
        selection = undefined;
        return { ok: true, result: null };
      });
    },
    register(token: unknown): Promise<Result<ProjectView>> {
      return exclusive(async () => {
        if (
          !id(token) ||
          token !== selection?.token ||
          !safeRoot(selection.root)
        )
          return fail("invalid_input", "Choose a fixture repository again.");
        const response = await command("project.register", {
          root: selection.root,
        });
        if (!response.ok) return response;
        const row = project(response.result);
        if (!row) return unavailable();
        selection = undefined;
        return { ok: true, result: row };
      });
    },
    sessions(
      projectId: unknown,
      afterId?: unknown,
    ): Promise<Result<SessionView[]>> {
      return exclusive(async () => {
        if (!id(projectId) || (afterId !== undefined && !id(afterId)))
          return fail("invalid_input", errors.invalid_input);
        const projects = await list();
        if (!projects.ok) return projects;
        if (!projects.result.some((row) => row.id === projectId))
          return fail("not_found", errors.not_found);
        const response = await command("sesh.list", {
          projectId,
          afterId,
          limit: 50,
        });
        if (!response.ok) return response;
        if (!Array.isArray(response.result) || response.result.length > 50)
          return unavailable();
        const rows: SessionView[] = [];
        for (const value of response.result) {
          const row = object(value);
          if (
            !row ||
            !id(row.id) ||
            row.projectId !== projectId ||
            typeof row.title !== "string" ||
            row.title.length > 4096 ||
            (row.status !== "draft" && row.status !== "canceled") ||
            typeof row.changedAt !== "string" ||
            row.changedAt.length > 64 ||
            !Number.isFinite(Date.parse(row.changedAt))
          )
            return unavailable();
          rows.push({
            id: row.id,
            title: row.title,
            status: row.status,
            changedAt: row.changedAt,
          });
        }
        if (new Set(rows.map((row) => row.id)).size !== rows.length)
          return unavailable();
        return { ok: true, result: rows };
      });
    },
  };
}
