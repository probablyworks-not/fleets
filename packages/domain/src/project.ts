export type RepositoryObservation = Readonly<{
  canonicalRoot: string;
  repositoryIdentity: string;
  origin: string | null;
  dirty: boolean;
}>;

export type Project = Readonly<{
  id: string;
  canonicalRoot: string;
  repositoryIdentity: string | null;
  origin: string | null;
  dirty: boolean | null;
}>;

export type ProjectRepository = {
  insert(project: Project): boolean;
  get(id: string): Project | undefined;
  list(): Project[];
};

type ProjectErrorCode =
  | "outside_scope"
  | "wrong_repo"
  | "unsupported_repo"
  | "repo_unavailable"
  | "dirty_repo"
  | "duplicate_project"
  | "project_not_found";

export class ProjectError extends Error {
  readonly code: ProjectErrorCode;

  constructor(code: ProjectErrorCode, message: string) {
    super(message);
    this.name = "ProjectError";
    this.code = code;
  }
}

export function projectService(
  records: ProjectRepository,
  observe: (root: string) => RepositoryObservation,
  createId: () => string,
) {
  return {
    register(root: string): Project {
      const project = { ...observe(root), id: createId() };
      if (!records.insert(project)) {
        throw new ProjectError(
          "duplicate_project",
          "Repository root is already registered",
        );
      }
      return project;
    },
    get: (id: string) => records.get(id),
    list: () => records.list(),
    inspect(
      id: string,
      root: string,
      options: { requireClean?: boolean } = {},
    ): Project {
      const registered = records.get(id);
      if (!registered)
        throw new ProjectError(
          "project_not_found",
          "Project is not registered",
        );
      if (root !== registered.canonicalRoot) {
        throw new ProjectError(
          "wrong_repo",
          "Requested root differs from the registered root",
        );
      }
      if (registered.repositoryIdentity === null) {
        throw new ProjectError(
          "wrong_repo",
          "Project has no verified repository identity",
        );
      }
      const observed = observe(root);
      if (
        observed.canonicalRoot !== registered.canonicalRoot ||
        observed.repositoryIdentity !== registered.repositoryIdentity
      ) {
        throw new ProjectError(
          "wrong_repo",
          "Repository identity changed since registration",
        );
      }
      if (options.requireClean && observed.dirty) {
        throw new ProjectError(
          "dirty_repo",
          "Registered repository has local changes",
        );
      }
      return { ...observed, id };
    },
  };
}
