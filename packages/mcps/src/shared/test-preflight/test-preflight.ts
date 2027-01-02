/** Decides, before a test starts, what is under test and where each target runs. */

import { AppTargetEnum, AppTargetOutcomeEnum, detectAppTarget } from "../app-target/index.js";
import {
  createIosToolchainSystem,
  IosMachineState,
  IosSetupRequirement,
  IosUnsupportedReason,
  MINIMUM_MACOS_VERSION,
  readIosMachineState,
  type IIosCannotRunReport,
  type IIosNeedsSetupReport,
  type IIosToolchainSystem,
} from "../ios-toolchain/index.js";
import {
  INFRASTRUCTURE_LABEL,
  PLATFORM_LABELS,
  REQUIREMENTS_UNKNOWN_WITHOUT_XCODE,
  SETUP_REQUIREMENT_LABELS,
} from "./test-preflight-constants.js";
import {
  TestLocationEnum,
  TestPreflightActionEnum,
  TestPreflightOutcomeEnum,
  type ITestPreflightDecision,
  type ITestPreflightRequest,
  type ITestPreflightResult,
} from "./test-preflight-types.js";

type LocationDecision = Pick<ITestPreflightDecision, "action" | "reason">;

function describeUnsupported(report: IIosCannotRunReport, platform: NodeJS.Platform): string {
  switch (report.reason) {
    case IosUnsupportedReason.NotMac:
      return `this is ${PLATFORM_LABELS[platform] ?? "not a Mac"}`;
    case IosUnsupportedReason.IntelMac:
      return "this Mac has an Intel chip and the simulator driver needs Apple silicon";
    case IosUnsupportedReason.MacOsTooOld:
      return `this Mac has macOS ${report.macOsVersion} and the simulator driver needs ${MINIMUM_MACOS_VERSION} or later`;
    case IosUnsupportedReason.MacOsVersionUnknown:
      return "this Mac's macOS version could not be read";
  }
}

function describeMissing(report: IIosNeedsSetupReport): string {
  const isXcodeMissing = report.missing.includes(IosSetupRequirement.Xcode);
  return report.missing
    .filter((requirement) => !isXcodeMissing || !REQUIREMENTS_UNKNOWN_WITHOUT_XCODE.has(requirement))
    .map((requirement) => SETUP_REQUIREMENT_LABELS[requirement])
    .join(", ");
}

function decideOnUnsupportedMachine(
  report: IIosCannotRunReport,
  request: ITestPreflightRequest,
  platform: NodeJS.Platform,
): LocationDecision {
  const why = describeUnsupported(report, platform);
  if (request.locationChoice === TestLocationEnum.Here) {
    return {
      action: TestPreflightActionEnum.Refuse,
      reason: `cannot run here because ${why}; choose ${INFRASTRUCTURE_LABEL} to run it there.`,
    };
  }
  if (report.reason !== IosUnsupportedReason.MacOsVersionUnknown) {
    return {
      action: TestPreflightActionEnum.RunOnInfrastructure,
      reason: `running on ${INFRASTRUCTURE_LABEL} because ${why}.`,
    };
  }
  return request.isUnattended
    ? {
        action: TestPreflightActionEnum.Stop,
        reason: `stopped because ${why} and nobody is here to choose; nothing was uploaded.`,
      }
    : {
        action: TestPreflightActionEnum.AskUser,
        reason: `${why}, so Muggle cannot tell whether it can run here; should it run on ${INFRASTRUCTURE_LABEL}?`,
      };
}

function decideOnUnpreparedMac(report: IIosNeedsSetupReport, isUnattended: boolean): LocationDecision {
  const missing = describeMissing(report);
  return isUnattended
    ? {
        action: TestPreflightActionEnum.Stop,
        reason: `stopped because this Mac is not set up for iOS tests (missing: ${missing}); nothing was uploaded. Set it up, or choose ${INFRASTRUCTURE_LABEL}.`,
      }
    : {
        action: TestPreflightActionEnum.OfferSetup,
        reason: `this Mac can run it once set up (missing: ${missing}). Set it up now, or choose ${INFRASTRUCTURE_LABEL}.`,
      };
}

async function decideIos(request: ITestPreflightRequest, system: IIosToolchainSystem): Promise<ITestPreflightDecision> {
  const decide = (decision: LocationDecision): ITestPreflightDecision => ({
    target: AppTargetEnum.Ios,
    action: decision.action,
    reason: `iOS app: ${decision.reason}`,
  });
  if (request.locationChoice === TestLocationEnum.Infrastructure) {
    return decide({
      action: TestPreflightActionEnum.RunOnInfrastructure,
      reason: `running on ${INFRASTRUCTURE_LABEL}, as you chose.`,
    });
  }
  const machine = await readIosMachineState(system);
  switch (machine.state) {
    case IosMachineState.Ready:
      return {
        ...decide({ action: TestPreflightActionEnum.RunHere, reason: "running on this Mac." }),
        machine: machine,
      };
    case IosMachineState.NeedsSetup:
      return { ...decide(decideOnUnpreparedMac(machine, request.isUnattended === true)), machine: machine };
    case IosMachineState.CannotRun:
      return { ...decide(decideOnUnsupportedMachine(machine, request, system.platform)), machine: machine };
  }
}

export async function runTestPreflight(
  request: ITestPreflightRequest,
  system: IIosToolchainSystem = createIosToolchainSystem(),
): Promise<ITestPreflightResult> {
  const detection = await detectAppTarget(request);
  if (detection.outcome === AppTargetOutcomeEnum.Ask) {
    return {
      outcome: request.isUnattended ? TestPreflightOutcomeEnum.Stopped : TestPreflightOutcomeEnum.AskTarget,
      targetDetection: detection,
      decisions: [],
      reason: request.isUnattended ? `Stopped because nobody is here to answer. ${detection.reason}` : detection.reason,
    };
  }

  const decisions: ITestPreflightDecision[] = [];
  for (const target of detection.targets) {
    decisions.push(
      target === AppTargetEnum.Ios
        ? await decideIos(request, system)
        : {
            target: target,
            action: TestPreflightActionEnum.UseWebRules,
            reason: "Web app: runs under the usual web test rules.",
          },
    );
  }
  return {
    outcome: TestPreflightOutcomeEnum.Decided,
    targetDetection: detection,
    decisions: decisions,
    reason: decisions.map((decision) => decision.reason).join(" "),
  };
}
