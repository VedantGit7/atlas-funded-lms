export type LearnerScreenId =
  | "L1"
  | "L2"
  | "L3"
  | "L4"
  | "L5"
  | "L6"
  | "L7"
  | "L8"
  | "L9"
  | "L10"
  | "L11"
  | "L12"
  | "L13"
  | "L14"
  | "L15"
  | "L16"
  | "L17"
  | "L18"
  | "L19"
  | "L20"
  | "L21"
  | "L22"
  | "L23"
  | "L24"
  | "L25"
  | "L26"
  | "L27"
  | "L28"
  | "L29"
  | "L30"
  | "L31"
  | "L32"
  | "L33"
  | "L34"
  | "L35"
  | "L36"
  | "L37"
  | "L38"
  | "L39"
  | "L40"
  | "L41"
  | "L42";

export type LearnerRouteEntitlement =
  | "certification.enable"
  | "gamification.enable"
  | "community.enable";

export type LearnerRouteContract = {
  screenId: LearnerScreenId;
  pathPattern: string;
  entitlement?: LearnerRouteEntitlement;
};

export const LEARNER_ROUTE_REGISTRY: readonly LearnerRouteContract[] = [
  { screenId: "L1", pathPattern: "/" },
  { screenId: "L2", pathPattern: "/courses" },
  { screenId: "L3", pathPattern: "/courses/:id" },
  { screenId: "L4", pathPattern: "/courses/:id/lessons/:lessonId" },
  { screenId: "L5", pathPattern: "/roadmap" },
  { screenId: "L6", pathPattern: "/paths/:id" },
  { screenId: "L7", pathPattern: "/assessments/:id" },
  { screenId: "L8", pathPattern: "/attempts/:id" },
  { screenId: "L9", pathPattern: "/attempts/:id/result" },
  { screenId: "L10", pathPattern: "/practice" },
  { screenId: "L11", pathPattern: "/diagnostic/me" },
  { screenId: "L12", pathPattern: "/readiness" },
  { screenId: "L13", pathPattern: "/progress" },
  { screenId: "L14", pathPattern: "/certificates", entitlement: "certification.enable" },
  { screenId: "L15", pathPattern: "/achievements", entitlement: "gamification.enable" },
  { screenId: "L16", pathPattern: "/leaderboards", entitlement: "gamification.enable" },
  { screenId: "L17", pathPattern: "/community", entitlement: "community.enable" },
  { screenId: "L18", pathPattern: "/community/spaces/:id", entitlement: "community.enable" },
  { screenId: "L19", pathPattern: "/community/posts/:id", entitlement: "community.enable" },
  { screenId: "L20", pathPattern: "/hall-of-fame", entitlement: "community.enable" },
  { screenId: "L21", pathPattern: "/resources" },
  { screenId: "L26", pathPattern: "/help" },
  { screenId: "L27", pathPattern: "/help/:slug" },
  { screenId: "L28", pathPattern: "/help/category/:categoryId" },
  { screenId: "L22", pathPattern: "/search" },
  { screenId: "L23", pathPattern: "/notifications" },
  { screenId: "L24", pathPattern: "/profile" },
  { screenId: "L25", pathPattern: "/settings" },
  { screenId: "L29", pathPattern: "/newsfeed" },
  { screenId: "L30", pathPattern: "/newsfeed/:slug" },
  // Contact support: a learner's messages to the academy (QA R2 H27).
  { screenId: "L31", pathPattern: "/support" },
  // The free trading tools (QA review 1 D4): the hub and the risk calculator
  // are open to visitors too; the journal and habit tracker save to the account.
  { screenId: "L32", pathPattern: "/tools" },
  { screenId: "L33", pathPattern: "/tools/risk-calculator" },
  { screenId: "L34", pathPattern: "/tools/journal" },
  { screenId: "L35", pathPattern: "/tools/habits" },
  // Trading competitions (client request, 1 Jan 2027): educational, virtual money only.
  { screenId: "L36", pathPattern: "/competitions", entitlement: "gamification.enable" },
  { screenId: "L37", pathPattern: "/competitions/:id", entitlement: "gamification.enable" },
  { screenId: "L38", pathPattern: "/competitions/:id/trade", entitlement: "gamification.enable" },
  {
    screenId: "L39",
    pathPattern: "/competitions/:id/leaderboard",
    entitlement: "gamification.enable",
  },
  { screenId: "L40", pathPattern: "/competitions/:id/report", entitlement: "gamification.enable" },
  // Saved lessons (competitor plan #9, 3 Jan 2027).
  { screenId: "L41", pathPattern: "/saved" },
  // The learner's results for the results wall (competitor plan #17).
  { screenId: "L42", pathPattern: "/my-results" },
] as const;

export function getLearnerRouteByScreenId(screenId: LearnerScreenId): LearnerRouteContract {
  const route = LEARNER_ROUTE_REGISTRY.find((entry) => entry.screenId === screenId);
  if (!route) {
    throw new Error(`Unknown learner screen: ${screenId}`);
  }
  return route;
}

export function listLearnerScreenIds(): LearnerScreenId[] {
  return LEARNER_ROUTE_REGISTRY.map((entry) => entry.screenId);
}
