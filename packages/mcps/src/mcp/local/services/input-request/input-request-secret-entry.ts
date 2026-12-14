import { getLogger } from "../../../../shared/logger.js";
import { openBrowserUrl } from "../../../../shared/open-browser.js";
import { writeUserHandoverAnswerFileAsync } from "../run-answer/run-answer-file.js";
import { resolveRunAnswerKeyAsync } from "../run-answer/run-answer-key.js";
import type { ISecretEntryWithValues, IUserHandoverAnswerFile } from "../run-answer/run-answer-types.js";
import { readSecretEntryFieldValuesAsync, saveSecretEntryToSafeAsync } from "../run-answer/run-secret-entries.js";
import { renderSecretEntryHtml } from "../secret-entry/render-secret-entry-html.js";
import { SECRET_ENTRY_SAFE_TARGET_LABEL } from "../secret-entry/secret-entry-constants.js";
import { startSecretEntryServer } from "../secret-entry/secret-entry-server.js";
import {
  SecretEntryDestination,
  SecretEntryFieldFormat,
  SecretEntryFieldOutcome,
  SecretEntryFieldSource,
  SecretEntryPrivacyCue,
  SecretEntryStatus,
  type ISecretEntryFieldResult,
  type ISecretEntryPageDetail,
  type ISecretEntryPageModel,
  type ISecretEntrySubmittedField,
} from "../secret-entry/secret-entry-types.js";
import { sealSecretValue } from "../secret-safe/secret-safe-crypto.js";
import type { ISecretSafeKeyStore } from "../secret-safe/secret-safe-types.js";
import { UserHandoverAnswerActionEnum } from "../studio-user-handover-types.js";
import {
  INPUT_REQUEST_ANSWER_WINDOW_MS,
  INPUT_REQUEST_ENTRY_COMPLETED_MESSAGE,
  INPUT_REQUEST_ENTRY_DETAIL_LABELS,
  INPUT_REQUEST_ENTRY_FIELD_SPECS,
  INPUT_REQUEST_ENTRY_HEADINGS,
  INPUT_REQUEST_ENTRY_PAY_LABEL,
  INPUT_REQUEST_ENTRY_PAYMENT_NOTICE,
  INPUT_REQUEST_ENTRY_SAVE_LABEL,
  INPUT_REQUEST_ENTRY_SAVED_NOTICE,
  PAYMENT_SECURITY_CODE_FIELD_NAME,
  SECRET_ENTRY_KIND_BY_INPUT_REQUEST_KIND,
} from "./input-request-constants.js";
import { checkInputRequestFields } from "./input-request-field-check.js";
import type { IInputRequestSecretEntryPage, IInputRequestView } from "./input-request-types.js";
import { watchInputRequestWaitEnd } from "./input-request-wait-watch.js";

// One page per wait, so asking again for the same wait hands back the page already open.
const openPagesByHandoverId = new Map<string, IInputRequestSecretEntryPage>();

/**
 * What the secret entry page shows for an account, card or payment request: its details, saved entries, and each field
 * with its format; a payment's security code field takes its card's length.
 * @param view - The request's view.
 * @returns The page model.
 */
export function buildInputRequestPageModel(view: IInputRequestView): ISecretEntryPageModel {
  const isPayment = SECRET_ENTRY_KIND_BY_INPUT_REQUEST_KIND[view.kind] === undefined;
  const details: ISecretEntryPageDetail[] = [
    { label: INPUT_REQUEST_ENTRY_DETAIL_LABELS.site, value: view.site },
    { label: isPayment ? INPUT_REQUEST_ENTRY_DETAIL_LABELS.amount : INPUT_REQUEST_ENTRY_DETAIL_LABELS.content, value: view.content },
    { label: isPayment ? INPUT_REQUEST_ENTRY_DETAIL_LABELS.payee : INPUT_REQUEST_ENTRY_DETAIL_LABELS.destination, value: view.destination },
    { label: INPUT_REQUEST_ENTRY_DETAIL_LABELS.card, value: view.cardHint },
  ].filter((detail): detail is ISecretEntryPageDetail => detail.value !== undefined && detail.value !== "");
  return {
    destination: SecretEntryDestination.Safe,
    targetLabel: SECRET_ENTRY_SAFE_TARGET_LABEL,
    purpose: view.prompt,
    timeoutSeconds: INPUT_REQUEST_ANSWER_WINDOW_MS / 1000,
    privacyCue: isPayment ? SecretEntryPrivacyCue.PaymentOnly : SecretEntryPrivacyCue.LocalSafe,
    heading: INPUT_REQUEST_ENTRY_HEADINGS[view.kind],
    notice: isPayment ? INPUT_REQUEST_ENTRY_PAYMENT_NOTICE : INPUT_REQUEST_ENTRY_SAVED_NOTICE,
    details: details,
    savedEntries: view.savedEntries.map((savedEntry) => ({ name: savedEntry.name, hint: savedEntry.hint })),
    submitLabel: isPayment ? INPUT_REQUEST_ENTRY_PAY_LABEL : INPUT_REQUEST_ENTRY_SAVE_LABEL,
    completedMessage: INPUT_REQUEST_ENTRY_COMPLETED_MESSAGE,
    fields: view.fieldNames.map((fieldName) => {
      const fieldSpec = INPUT_REQUEST_ENTRY_FIELD_SPECS[fieldName];
      return {
        name: fieldName,
        label: fieldSpec.label,
        description: fieldSpec.description,
        isMasked: fieldSpec.isMasked,
        isOptional: fieldSpec.isOptional,
        format: fieldSpec.format,
        source: SecretEntryFieldSource.Typed,
        isReplacingExisting: false,
        ...(fieldSpec.format === SecretEntryFieldFormat.CardSecurityCode && view.cardSecurityCodeLength !== undefined
          ? { securityCodeLength: view.cardSecurityCodeLength }
          : {}),
      };
    }),
  };
}

function buildEntryAnswerFile(params: {
  handoverId: string;
  answerKey: Buffer;
  entryWithValues: ISecretEntryWithValues;
}): IUserHandoverAnswerFile {
  return {
    handoverId: params.handoverId,
    action: UserHandoverAnswerActionEnum.Answer,
    secretEntry: params.entryWithValues.secretEntry,
    sealedFieldValues: sealSecretValue(
      JSON.stringify(params.entryWithValues.fieldValues),
      params.answerKey,
      params.handoverId,
    ),
  };
}

/**
 * Open Works' local secret entry page for a waiting account, payment card or payment confirmation request. The person
 * enters the values there or picks a saved entry; the values reach this process only, where each is checked against its
 * format and kept in its canonical form. On submit, an account or card is
 * saved to the local safe as one entry named for the kind and site, and the run is answered with the entry's metadata
 * and its values sealed under the run's answer key with the wait bound; a picked entry answers the same way; a
 * payment's security code is sealed for the run only and never saved; cancel stops the run. The page closes when the
 * wait ends. Asking again for the same wait returns the page already open.
 *
 * @param params.runId - The run that waits.
 * @param params.handoverId - The wait the answer names.
 * @param params.view - The request's view.
 * @param params.tempDir - The MCP temp dir.
 * @param params.keyStore - The safe's key store; replaced in tests.
 * @returns The page's link and whether the browser opened it.
 * @throws Error when the run's answers cannot be sealed from this process.
 */
export async function openInputRequestSecretEntryAsync(params: {
  runId: string;
  handoverId: string;
  view: IInputRequestView;
  tempDir: string;
  keyStore?: ISecretSafeKeyStore;
}): Promise<IInputRequestSecretEntryPage> {
  const openPage = openPagesByHandoverId.get(params.handoverId);
  if (openPage !== undefined) return openPage;
  const answerKey = await resolveRunAnswerKeyAsync(params.runId, params.keyStore);
  if (answerKey === null) {
    throw new Error("This run takes secret answers only from the session that launched it, or once the local safe is available.");
  }
  const { runId, handoverId, view, tempDir } = params;
  const entryKind = SECRET_ENTRY_KIND_BY_INPUT_REQUEST_KIND[view.kind];
  const writeAnswerAsync = (answerFile: IUserHandoverAnswerFile) =>
    writeUserHandoverAnswerFileAsync({ tempDir: tempDir, runId: runId, answerFile: answerFile });

  const storeFields = async (submittedFields: ISecretEntrySubmittedField[]): Promise<ISecretEntryFieldResult[]> => {
    const fieldCheck = checkInputRequestFields({ view: view, submittedFields: submittedFields, now: new Date() });
    // Nothing is saved until every field holds a valid value, so the person corrects and resubmits them all.
    if (fieldCheck.failedFields.length > 0) return fieldCheck.failedFields;
    const enteredValues = fieldCheck.canonicalValues;
    if (entryKind === undefined) {
      await writeAnswerAsync({
        handoverId: handoverId,
        action: UserHandoverAnswerActionEnum.Answer,
        sealedText: sealSecretValue(enteredValues[PAYMENT_SECURITY_CODE_FIELD_NAME], answerKey, handoverId),
      });
    } else {
      const entryWithValues = await saveSecretEntryToSafeAsync({
        kind: entryKind,
        site: view.site ?? "",
        fieldValues: enteredValues,
        keyStore: params.keyStore,
      });
      await writeAnswerAsync(buildEntryAnswerFile({ handoverId: handoverId, answerKey: answerKey, entryWithValues: entryWithValues }));
    }
    return view.fieldNames.map((fieldName) => ({ name: fieldName, outcome: SecretEntryFieldOutcome.Created }));
  };

  const pickSavedEntry = async (entryName: string): Promise<boolean> => {
    if (!view.savedEntries.some((savedEntry) => savedEntry.name === entryName)) return false;
    const entryWithValues = await readSecretEntryFieldValuesAsync({ entryName: entryName, keyStore: params.keyStore });
    await writeAnswerAsync(buildEntryAnswerFile({ handoverId: handoverId, answerKey: answerKey, entryWithValues: entryWithValues }));
    return true;
  };

  const pageModel = buildInputRequestPageModel(view);
  const entryServer = await startSecretEntryServer({
    fieldNames: view.fieldNames,
    renderPage: (cspNonce) => renderSecretEntryHtml(pageModel, cspNonce),
    storeFields: storeFields,
    timeoutMs: INPUT_REQUEST_ANSWER_WINDOW_MS,
    ...(entryKind !== undefined && view.savedEntries.length > 0 ? { pickSavedEntry: pickSavedEntry } : {}),
  });
  let hasWaitEnded = false;
  const stopWatching = watchInputRequestWaitEnd({
    runId: runId,
    handoverId: handoverId,
    onWaitEnded: () => {
      hasWaitEnded = true;
      void entryServer.stop();
    },
  });
  void entryServer.outcome
    .then(async (serverOutcome) => {
      stopWatching();
      openPagesByHandoverId.delete(handoverId);
      getLogger().info("Input request secret entry settled", {
        runId: runId,
        kind: view.kind,
        status: serverOutcome.status,
      });
      if (serverOutcome.status === SecretEntryStatus.Cancelled && !hasWaitEnded) {
        await writeAnswerAsync({ handoverId: handoverId, action: UserHandoverAnswerActionEnum.Stop });
      }
    })
    .catch((error: unknown) => {
      getLogger().warn("A cancelled secret entry did not stop the run", {
        runId: runId,
        error: error instanceof Error ? error.message : String(error),
      });
    });

  const browserOpening = await openBrowserUrl({ url: entryServer.entryUrl, displayUrl: entryServer.displayUrl });
  const secretEntryPage: IInputRequestSecretEntryPage = {
    entryUrl: entryServer.entryUrl,
    isBrowserOpened: browserOpening.opened,
  };
  openPagesByHandoverId.set(handoverId, secretEntryPage);
  return secretEntryPage;
}
