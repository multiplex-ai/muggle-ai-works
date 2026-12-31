import { InputRequestKindEnum } from "../../local/services/studio-user-handover-types.js";
import { CredentialFailureCode } from "../../local/types/enums.js";

/** Opens the report line that says a run could not sign in and what to do about it. */
export const CREDENTIAL_LINE_LABEL = "**Credentials:**";

/** What went wrong with the credentials, per code: missing, or rejected by the site. */
export const CREDENTIAL_FAILURE_PROBLEMS: Record<CredentialFailureCode, string> = {
  [CredentialFailureCode.NeedsAccount]: "no account was given",
  [CredentialFailureCode.InvalidCredentials]: "the site rejected the account given",
  [CredentialFailureCode.AccountBlocked]: "the site locked the account given",
  [CredentialFailureCode.AccountDisabled]: "the site disabled the account given",
};

/** The calling agent's next action, per code. */
export const CREDENTIAL_FAILURE_NEXT_ACTIONS: Record<CredentialFailureCode, string> = {
  [CredentialFailureCode.NeedsAccount]:
    "Attach an account to the project as a secret or secret group and rerun, or rerun interactively with muggle-browser-task to sign in yourself.",
  [CredentialFailureCode.InvalidCredentials]:
    "Fix the account attached to the project (its secret or secret group) and rerun, or rerun interactively with muggle-browser-task to sign in yourself.",
  [CredentialFailureCode.AccountBlocked]:
    "Unlock the account on the site or attach another one to the project, then rerun.",
  [CredentialFailureCode.AccountDisabled]:
    "Restore the account on the site or attach another one to the project, then rerun.",
};

/** How the line names what an account or card step of a run that is not interactive needed, and that none was given. */
export const CREDENTIAL_REQUEST_WORDING: Partial<Record<InputRequestKindEnum, { needed: string; missing: string }>> = {
  [InputRequestKindEnum.Account]: {
    needed: "an account",
    missing: CREDENTIAL_FAILURE_PROBLEMS[CredentialFailureCode.NeedsAccount],
  },
  [InputRequestKindEnum.PaymentCard]: { needed: "a payment card", missing: "no card was given" },
};

/** The next action for an account or card step a run that is not interactive could not ask for. */
export const CREDENTIAL_REQUEST_NEXT_ACTION =
  "Attach one to the project as a secret or secret group and rerun, or rerun interactively with muggle-browser-task to enter it yourself.";

/** Stands in for the site when the step named none. */
export const CREDENTIAL_UNNAMED_SITE = "the site";
