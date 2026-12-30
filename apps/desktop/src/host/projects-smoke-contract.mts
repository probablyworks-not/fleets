// Frozen assertion identities; a missing, unexpected or false assertion refuses
// the stage. Merely counting truthy checks could accept a substituted test.
const shared = [
  "bridge",
  "windowVisible",
  "screenshot",
  "buildStable",
] as const;
export const projectStageChecks = {
  first: [
    ...shared,
    "emptyHome",
    "openDialog",
    "chooseFixture",
    "confirmKeyboardFocus",
    "register",
    "realProjectIdentity",
    "invalidToken",
    "seedSession",
    "realSessionIdentity",
    "seedStaffingGoal",
  ],
  reopen: [
    ...shared,
    "sameBuild",
    "projectRestored",
    "sameProjectIdentity",
    "openProject",
    "sameSessionIdentity",
    "sidebarCollapse",
    "sidebarRestore",
    "conductorOpened",
    "conductorGuards",
    "conductorDraft",
    "proposalCreated",
    "noPrematureSession",
    "proposalRefresh",
    "conductorScreenshot",
    "draftRetained",
    "proposalRetained",
    "confirmed",
    "persistedNewSession",
    "sessionOpened",
    "persistedGoalVisible",
    "sessionGuards",
    "initialPlanDraft",
    "definitionSaved",
    "contractDrafted",
    "contractApproved",
    "requiredDefinitionVisible",
    "documentsConnected",
    "persistedContractReadback",
    "sessionScreenshot",
    "noAdditionalSessionCreated",
    "backToSessions",
    "staffingSessionOpened",
    "staffingSelection",
    "staffedPlanSaved",
    "staffedBriefReadback",
    "staffedContextReadback",
    "staffingScreenshot",
    "staffingNoAdditionalSession",
  ],
} as const;

export function projectsStagePassed(
  stage: keyof typeof projectStageChecks,
  checks: Record<string, boolean>,
  failure?: string,
): boolean {
  const expected = projectStageChecks[stage];
  return (
    failure === undefined &&
    Object.keys(checks).length === expected.length &&
    expected.every((key) => Object.hasOwn(checks, key) && checks[key] === true)
  );
}
