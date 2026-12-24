// Reading-follow thresholds live only here.
export type PolicyProfile = "app" | "strict";

export type FollowPolicy = {
  profile: PolicyProfile;
  minCoverage: number;
  minLongestRun: number;
  minMatchedAksharas: number;
  hintFromCoverage: number;
};

export const FOLLOW_POLICIES: Record<PolicyProfile, FollowPolicy> = {
  app: { profile: "app", minCoverage: 0.55, minLongestRun: 0.3, minMatchedAksharas: 3, hintFromCoverage: 0.3 },
  strict: { profile: "strict", minCoverage: 0.55, minLongestRun: 0.3, minMatchedAksharas: 3, hintFromCoverage: 0.3 },
};

export const LIMITS = { utteranceMs: 30000 } as const;
