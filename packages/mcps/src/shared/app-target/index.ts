/** App target detector: whether a change is to a web app, an iOS app or both. */

export { detectAppTarget } from "./app-target.js";
export {
  AppTargetEnum,
  AppTargetEvidenceKindEnum,
  AppTargetOutcomeEnum,
  type AppTargetDetection,
  type IAppTargetEvidence,
  type IAppTargetRequest,
  type IDetectedAppTarget,
  type IUndecidedAppTarget,
} from "./app-target-types.js";
