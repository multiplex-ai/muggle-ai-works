/** A file the fixture seeds under its fake home, with how long ago it was last written. */
export interface FixtureFile {
  /** Path relative to the fake home, `/`-separated. */
  path: string;
  content: string;
  ageMinutes: number;
}

/** One scripted change the fixture's "simulate an update" applies, rewriting its files as a real session would. */
export interface FixtureStep {
  description: string;
  files: FixtureFile[];
}

/** What `advance` answers: the step applied, or that the script has run out. */
export interface FixtureAdvance {
  isDone: boolean;
  description: string;
  remainingSteps: number;
}

/** A seeded sample home the board reads instead of this machine's. */
export interface BoardFixture {
  fixtureDir: string;
  homeDir: string;
  /** Apply the next scripted change. */
  advance: () => FixtureAdvance;
}

/** The fields of a sample Claude job record. */
export interface FixtureJobFields {
  sessionId: string;
  name: string;
  intent: string;
  state: string;
  tempo: string;
  account: string;
  ageMinutes: number;
  detail: string;
  pullRequests: string[];
}
