import type { TestCaseDetails } from "../contracts/project-schemas.js";

/** Why the backend has every run of a test case generate its script instead of replaying it. */
export enum RegeneratesEachRunReason {
  AlwaysGenerates = "always-generates",
  StartsFromFreshAccount = "starts-from-fresh-account",
}

/** The fields of `GET /test-cases/:testCaseId` a local replay reads to decide whether it generates instead. */
export interface IRegeneratesEachRunTestCaseResponse {
  id: string;
  projectId: string;
  useCaseId: string;
  title: string;
  description: string;
  goal: string;
  expectedResult: string;
  precondition?: string;
  url?: string;
  /** Absent on a backend that predates the field. */
  regeneratesEachRunReason?: RegeneratesEachRunReason | null;
}

/** A test case the backend generates on every run, ready to generate locally. */
export interface IRegeneratingTestCase {
  testCase: TestCaseDetails;
  regeneratesEachRunReason: RegeneratesEachRunReason;
}
