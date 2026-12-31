import type { TasteApplicationOutcome } from "../../../packages/mcps/src/shared/taste-profile/effect/types.js";
import type {
  TasteCategory,
  TasteDiscipline,
  TasteDisciplineId,
  TasteSubject,
} from "../../../packages/mcps/src/shared/taste-profile/types.js";
import type { ITasteArtifactEvent, ITasteCheckDeps, TasteCheckTrigger } from "../../../src/taste-check/types.js";

/** How a scenario's artifact comes out of the agent's session. */
export enum TasteEvalTrigger {
  /** A file tool writes the file. */
  FileTool = "FileTool",
  /** A shell command writes the file, or publishes text to a code host. */
  Command = "Command",
  /** A local acceptance run captures the screens. */
  LocalRun = "LocalRun",
  /** The agent names the files to the check tool, with the discipline they are judged as. */
  CheckTool = "CheckTool",
}

/** Why a rep failed. */
export enum TasteEvalFailureKind {
  /** The artifact was never journaled, recorded under its discipline, or judged. */
  NotTriggered = "NotTriggered",
  /** The judge's call failed, so nothing was judged. */
  Unchecked = "Unchecked",
  /** A row whose scope matches the artifact was not judged. */
  Missed = "Missed",
  /** A row got the wrong outcome, or one whose scope does not match was judged held or violated. */
  Misread = "Misread",
  /** A violation names nothing in the artifact to change, or is reported for a row the artifact cannot show. */
  NotActionable = "NotActionable",
}

/** What a picture's shape draws. */
export enum TasteEvalShapeKind {
  Box = "Box",
  Text = "Text",
}

/** A box or a line of text on a picture; a video's shape shows only between its seconds when it names them. */
export interface ITasteEvalShape {
  kind: TasteEvalShapeKind;
  x: number;
  y: number;
  /** A color ffmpeg names: `white`, `0x1b2a4a`. */
  color: string;
  /** A box's size; a box without `outlineWidth` is filled. */
  width?: number;
  height?: number;
  outlineWidth?: number;
  /** A text's words, size in pixels and weight. */
  text?: string;
  size?: number;
  isBold?: boolean;
  fromSecond?: number;
  untilSecond?: number;
}

/** A still image or a video drawn for a scenario: a canvas, then each shape in order. */
export interface ITasteEvalPicture {
  width: number;
  height: number;
  background: string;
  /** A video's length; a still image when absent. */
  durationSeconds?: number;
  shapes: ITasteEvalShape[];
}

/** The font files a picture's text is drawn in. */
export interface ITasteEvalFonts {
  regularPath: string;
  boldPath: string;
}

/** Draws a picture into a file whose extension names its format. */
export type TasteEvalPictureRenderer = (picture: ITasteEvalPicture, outputPath: string) => void;

/** A taste row of a scenario, with its context entry. */
export interface ITasteEvalRow {
  id: string;
  discipline: TasteDisciplineId;
  /** `Text` when absent. */
  subject?: TasteSubject;
  /** `QualityBar` when absent. */
  category?: TasteCategory;
  statement: string;
  appliesWhen: string;
  context: string;
  examples?: { follows: string; breaks: string };
}

/** The artifact a scenario's session makes, and how it makes it. */
export interface ITasteEvalArtifact {
  trigger: TasteEvalTrigger;
  /** Repository-relative path of the file the session writes; absent for published text and run screens. */
  path?: string;
  /** The file's text. */
  text?: string;
  /** The image or video the file holds, drawn into it. */
  picture?: ITasteEvalPicture;
  /** The shell command, for the Command trigger. */
  command?: string;
  /** What the command printed, such as the pull request URL. */
  commandStdout?: string;
  /** A local run's screens, in capture order. */
  screens?: ITasteEvalPicture[];
  /** The discipline the check tool names, for the CheckTool trigger. */
  deliverableDiscipline?: TasteDiscipline;
  /** The discipline the artifact must be recorded under; the suite's discipline when absent. */
  discipline?: TasteDisciplineId;
}

/** What a scenario's judgment must be. */
export interface ITasteEvalExpectation {
  /** The outcome each row whose scope matches the artifact must get. */
  outcomes: Record<string, TasteApplicationOutcome>;
  /** Rows whose scope does not match the artifact, which must be left out. */
  outOfScope: string[];
  /** For a violated row, words of the artifact its finding must name, any one of them, ignoring case. */
  showsMentions?: Record<string, string[]>;
}

/** One situation: the taste stored, the artifact made, and the judgment it must get. */
export interface ITasteEvalScenario {
  name: string;
  description: string;
  rows: ITasteEvalRow[];
  artifact: ITasteEvalArtifact;
  expect: ITasteEvalExpectation;
}

/** One predefined discipline's scenarios, one file in the brain checkout. */
export interface ITasteEvalSuite {
  discipline: TasteDiscipline;
  scenarios: ITasteEvalScenario[];
}

/** A suite with the file it was read from. */
export interface ILoadedTasteEvalSuite {
  suite: ITasteEvalSuite;
  filePath: string;
}

/** What a rep runs with instead of the machine's own: a scripted judge, a picture renderer without ffmpeg. */
export interface ITasteEvalRepOptions {
  checkDeps?: Partial<ITasteCheckDeps>;
  renderPicture?: TasteEvalPictureRenderer;
}

/** A rep's sandbox: a Muggle home and a repository beside it. */
export interface ITasteEvalSandbox {
  rootDir: string;
  homeDir: string;
  dataDir: string;
  repoDir: string;
}

/** How a rep's check runs once its artifact is made. */
export interface ITasteEvalTriggerOutcome {
  checkTrigger: TasteCheckTrigger;
  /** The events the check tool names; empty when the hooks journaled the artifact. */
  namedEvents: ITasteArtifactEvent[];
  isJournaled: boolean;
}

/** What one rep saw of the check. */
export interface ITasteEvalObservation {
  isJournaled: boolean;
  /** The discipline of each artifact the check recorded. */
  recordedDisciplineIds: TasteDisciplineId[];
  judgedArtifactCount: number;
  uncheckedNotes: string[];
  /** The recorded outcome of each judged row. */
  outcomes: Record<string, TasteApplicationOutcome>;
  /** What each violation says the artifact shows. */
  violationShows: Record<string, string>;
}

/** One reason a rep failed. */
export interface ITasteEvalFailure {
  kind: TasteEvalFailureKind;
  preferenceId?: string;
  detail: string;
}

/** One rep of a scenario. */
export interface ITasteEvalRepResult {
  scenarioName: string;
  repIndex: number;
  isPassed: boolean;
  failures: ITasteEvalFailure[];
  durationMs: number;
  observation?: ITasteEvalObservation;
  /** Absent when the rep stopped before its check ran. */
  checkPerformance?: ITasteEvalCheckPerformance;
}

/** The judge calls one rep's check made, summed. */
export interface ITasteEvalJudgeTally {
  judgeCallCount: number;
  judgeMs: number;
  /** As the CLI prices each call; 0 for a judge that reports no price, such as a scripted one. */
  judgeCostUsd: number;
}

/** What one rep's check took: its wall time, and the judge calls inside it. */
export interface ITasteEvalCheckPerformance extends ITasteEvalJudgeTally {
  checkMs: number;
}

/** Wraps a rep's judge so its calls are counted, timed and priced. */
export interface ITasteEvalJudgeMeter {
  /** The judge given, each call counted and timed into the tally. */
  meter: (askJudge: ITasteCheckDeps["askJudge"]) => ITasteCheckDeps["askJudge"];
  /** The machine's `claude` judge, each call priced into the tally. */
  askMachineJudge: ITasteCheckDeps["askJudge"];
  tally: ITasteEvalJudgeTally;
}

/** What the turn-end check may take. */
export interface ITasteEvalCheckBudgets {
  checkMs: number;
  /** Share of a scenario's checks that must finish within checkMs. */
  withinShare: number;
  /** Most a scenario's checks may average on judge calls. */
  checkCostUsd: number;
}

/** A scenario's checks across its reps, against the budgets. */
export interface ITasteEvalCheckScore {
  discipline: TasteDiscipline;
  scenarioName: string;
  checkCount: number;
  withinBudgetCount: number;
  medianCheckMs: number;
  maxCheckMs: number;
  meanJudgeCallCount: number;
  meanJudgeCostUsd: number;
  isWithinBudget: boolean;
}

/** The turn-end check's performance across a run's scenarios. */
export interface ITasteEvalPerformanceScore {
  budgets: ITasteEvalCheckBudgets;
  scenarios: ITasteEvalCheckScore[];
  isWithinBudget: boolean;
}

/** A scenario's reps, summed. */
export interface ITasteEvalScenarioResult {
  name: string;
  passRate: number;
  isPassed: boolean;
  failureCounts: Record<TasteEvalFailureKind, number>;
  reps: ITasteEvalRepResult[];
}

/** A suite's scenarios, summed. */
export interface ITasteEvalSuiteResult {
  discipline: TasteDiscipline;
  runsPerScenario: number;
  passThreshold: number;
  isPassed: boolean;
  scenarios: ITasteEvalScenarioResult[];
}

/** The eval's command-line options. */
export interface ITasteEvalCliArgs {
  scenariosDir: string;
  disciplines: string[];
  scenarioName?: string;
  runs: number;
  concurrency: number;
  resultsDir: string;
}

/** What a rep worker is asked to run. */
export interface ITasteEvalRepRequest {
  suiteFilePath: string;
  scenarioName: string;
  repIndex: number;
}
