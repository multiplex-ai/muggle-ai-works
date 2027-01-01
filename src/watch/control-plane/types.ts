import type { IPreferences, PreferenceKey, PreferenceValue } from "../../../packages/mcps/src/shared/preferences-types.js";
import type { IsolationAudit, IsolationRoot } from "../../service-isolation/types.js";
import type { CapabilityState, PullRequestArmAction, WatchCapability } from "../capabilities/types.js";
import type { LocalE2eSnapshot } from "../local-e2e/types.js";
import type { SessionHealth } from "../register/types.js";
import type {
  CommandRunner,
  ServiceLoopLauncher,
  WatchEvent,
  WatchEventKind,
  WatchPaths,
  WatchSchedulerKind,
  WatchServiceInstallReport,
  WatchSnapshot,
  WorkSession,
} from "../types.js";

/** Whether the control plane serves this machine's real service or a fixture of sample data. */
export enum ControlPlaneMode {
  Live = "live",
  /** Sample data under a temp home; nothing it does reaches the user's real folders, sessions or scheduler. */
  Fixture = "fixture",
}

/** What a session is doing, as the sessions panel shows it. */
export enum SessionActivity {
  /** A turn is in flight. */
  Busy = "busy",
  /** Between turns with a background command running. */
  Running = "running",
  Idle = "idle",
  Offline = "offline",
}

/** One row of the sessions panel. */
export interface SessionRow {
  sessionId: string;
  shortId?: string;
  name?: string;
  activity: SessionActivity;
  isBackground: boolean;
  isRemoteControlLinked: boolean;
  /** Unset when the align pass did not read the session's title. */
  isTitleMatching?: boolean;
  lastRestartAt?: string;
  isKeptDown: boolean;
  /** Unset until a pass has recorded the session in the register. */
  health?: SessionHealth;
  healthReason?: string;
}

/** Whether a pull request is watched by a slot or only listed by the arm pass. */
export enum PullRequestWatchState {
  Watched = "watched",
  Unwatched = "unwatched",
}

/** One row of the pull requests panel. */
export interface PullRequestRow {
  repo: string;
  number: number;
  url: string;
  watchState: PullRequestWatchState;
  ownerSessionId?: string;
  /** The arm pass's last decision for an unwatched pull request. */
  armAction?: PullRequestArmAction;
  reason?: string;
  /** Whether "arm under owner" can act: unwatched with a known owner. */
  isArmable: boolean;
}

/** The service panel. */
export interface ServiceView {
  platform: NodeJS.Platform;
  scheduler?: WatchSchedulerKind;
  isInstalled: boolean;
  lastTickAt?: string;
  installedVersion?: string;
  freeMemoryBytes?: number;
}

/** A switch the capability panel changed, with the value before and after. */
export interface CapabilitySwitchResult {
  capability: WatchCapability;
  preferenceKey: PreferenceKey;
  previousValue: PreferenceValue;
  resultingValue: PreferenceValue;
}

/** What a control-plane action did, shown in the page's status line. */
export interface ActionResult {
  isDone: boolean;
  message: string;
  switched?: CapabilitySwitchResult;
}

/** Everything the page renders, one call per poll. */
export interface ControlPlaneOverview {
  mode: ControlPlaneMode;
  service: ServiceView;
  capabilities: CapabilityState[];
  sessions: SessionRow[];
  pullRequests: PullRequestRow[];
  localE2e?: LocalE2eSnapshot;
  audit: IsolationAudit;
  events: WatchEvent[];
  eventKinds: WatchEventKind[];
  isTickRunning: boolean;
}

/** The edges the control plane acts through, injected so tests run against temp roots and fakes. */
export interface ControlPlaneDeps {
  mode: ControlPlaneMode;
  paths: WatchPaths;
  platform: NodeJS.Platform;
  roots: IsolationRoot[];
  nowMs: () => number;
  runCommand: CommandRunner;
  launchServiceLoop: ServiceLoopLauncher;
  readPreferences: () => IPreferences;
  writePreference: (preferenceKey: PreferenceKey, preferenceValue: PreferenceValue) => void;
  readFreeMemoryBytes: () => number;
  /** Claude's live listing, for the busy check a restart makes right before it acts. */
  readSessions: () => WorkSession[] | null;
  findInstalledScheduler: () => WatchSchedulerKind | undefined;
  installService: () => WatchServiceInstallReport;
  uninstallService: () => WatchServiceInstallReport;
  /** One full watch pass, as the scheduled task runs it. */
  runTick: () => WatchSnapshot;
}

/** The file `muggle watch ui` writes while it serves, so `--stop` can reach it. */
export interface ControlPlaneStateFile {
  pid: number;
  port: number;
  token: string;
  startedAt: string;
}

/** One API response: its status code and JSON body. */
export interface ApiResponse {
  status: number;
  body: unknown;
}

/** The parts of a request the API reads. */
export interface ApiRequest {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

/** A running control plane: its URL and how to stop it. */
export interface RunningControlPlane {
  url: string;
  port: number;
  token: string;
  stop: () => Promise<void>;
  /** Settles once the server has closed, for whatever reason. */
  closed: Promise<void>;
}
