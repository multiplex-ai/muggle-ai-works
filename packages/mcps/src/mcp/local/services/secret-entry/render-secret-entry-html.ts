import { escapeHtml } from "../../../../shared/escape-html.js";
import { renderFieldFormatScript } from "./field-format/check-field-format.js";
import { FIELD_FORMAT_INPUT_ATTRIBUTES, SECRET_ENTRY_PRIVACY_CUE_LINES } from "./field-format/field-format-constants.js";
import {
  SECRET_ENTRY_CANCEL_PATH,
  SECRET_ENTRY_DEFAULT_COMPLETED_MESSAGE,
  SECRET_ENTRY_DEFAULT_SUBMIT_LABEL,
  SECRET_ENTRY_EMPTY_VALUE_ERROR,
  SECRET_ENTRY_PAGE_HEADING,
  SECRET_ENTRY_PICK_PATH,
  SECRET_ENTRY_SUBMIT_PATH,
  SECRET_ENTRY_TOKEN_HEADER,
} from "./secret-entry-constants.js";
import {
  SECRET_ENTRY_CARD_ICON,
  SECRET_ENTRY_CHECK_ICON,
  SECRET_ENTRY_CLOSE_ICON,
  SECRET_ENTRY_LOCK_ICON,
  SECRET_ENTRY_PERSON_ICON,
} from "./secret-entry-icons.js";
import {
  SecretEntryDestination,
  SecretEntryFieldFormat,
  SecretEntryFieldSource,
  SecretEntryPrivacyCue,
  type ISecretEntryPageDetail,
  type ISecretEntryPageField,
  type ISecretEntryPageModel,
  type ISecretEntryPageSavedEntry,
} from "./secret-entry-types.js";

/**
 * Content-Security-Policy for one page response: only the page's own nonced style and script, and fetches to itself.
 * @param cspNonce - The response's nonce.
 * @returns The header value.
 */
export function buildSecretEntryCsp(cspNonce: string): string {
  return [
    "default-src 'none'",
    `style-src 'nonce-${cspNonce}'`,
    `script-src 'nonce-${cspNonce}'`,
    "connect-src 'self'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
  ].join("; ");
}

/**
 * Render the entry form as a self-contained page: inline style and script under the response's CSP nonce, no external assets.
 * The form sits in one panel centered in the window, under a privacy cue naming where the values go. Each value field is
 * shaped and checked as it is typed by its format's rule, and submit stays disabled until every required field is valid.
 * The token never appears in the markup; the script reads it from the URL fragment and then drops the fragment. Saved
 * entries appear by name and hint only, each with a button that picks it.
 * @param pageModel - What the page shows.
 * @param cspNonce - The response's CSP nonce.
 * @returns A complete HTML document.
 */
export function renderSecretEntryHtml(pageModel: ISecretEntryPageModel, cspNonce: string): string {
  const destinationLine =
    pageModel.notice ??
    (pageModel.destination === SecretEntryDestination.Safe
      ? "Values are encrypted and kept on this computer. The agent that asked never sees them."
      : "Values go straight to this project's secrets in Muggle AI. The agent that asked never sees them.");
  const heading = escapeHtml(pageModel.heading ?? SECRET_ENTRY_PAGE_HEADING);
  const timeoutMinutes = Math.max(1, Math.round(pageModel.timeoutSeconds / 60));
  const submitIcon = pageModel.privacyCue === SecretEntryPrivacyCue.PaymentOnly ? SECRET_ENTRY_CARD_ICON : SECRET_ENTRY_CHECK_ICON;
  const savedEntryIcon = pageModel.fields.some((field) => field.format === SecretEntryFieldFormat.CardNumber)
    ? SECRET_ENTRY_CARD_ICON
    : SECRET_ENTRY_PERSON_ICON;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${heading} — Muggle AI</title>
<style nonce="${cspNonce}">
  :root { color-scheme: light dark; --page:#eef0f5; --bg:#ffffff; --fg:#1a1a1a; --muted:#5f6068; --line:#dcdde3; --chip:#f4f4f7;
          --accent:#3b5bdb; --ok:#2b8a3e; --ok-soft:#ebfbee; --warn:#b35c00; --error:#c0392b;
          --shadow:0 1px 2px rgba(16,24,40,.06), 0 16px 40px rgba(16,24,40,.12); }
  @media (prefers-color-scheme: dark) {
    :root { --page:#0b0b0e; --bg:#18181d; --fg:#ececf0; --muted:#a0a0ab; --line:#2f2f37; --chip:#222229;
            --accent:#748ffc; --ok:#69db7c; --ok-soft:#1b2e20; --warn:#ffa94d; --error:#ff6b6b;
            --shadow:0 1px 2px rgba(0,0,0,.5), 0 16px 40px rgba(0,0,0,.55); }
  }
  * { box-sizing:border-box; }
  body { margin:0; min-height:100vh; min-height:100dvh; display:flex; padding:24px 16px; background:var(--page); color:var(--fg);
         font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif; }
  .panel { margin:auto; width:100%; max-width:520px; background:var(--bg); border:1px solid var(--line); border-radius:16px;
           box-shadow:var(--shadow); padding:28px 28px 20px; }
  @media (max-width:480px) { .panel { padding:20px 18px 14px; border-radius:14px; } }
  .cue { display:flex; align-items:center; gap:10px; margin:0 0 18px; padding:8px 12px 8px 8px; border-radius:999px;
         background:var(--chip); border:1px solid var(--line); color:var(--muted); font-size:13px; font-weight:600;
         transition:color .2s, background-color .2s, border-color .2s; }
  .cue-mark { position:relative; flex:none; display:grid; place-items:center; width:30px; height:30px; border-radius:50%;
              background:var(--bg); color:var(--accent); transition:color .2s; }
  .cue-mark::after { content:""; position:absolute; inset:0; border-radius:50%; border:2px solid currentColor; opacity:0; pointer-events:none; }
  .cue-mark .icon { width:18px; height:18px; }
  .lock-shackle { transform:translateY(-3px); }
  .cue.is-sealed { color:var(--ok); background:var(--ok-soft); border-color:var(--ok); }
  .cue.is-sealed .cue-mark { color:var(--ok); }
  .cue.is-sealed .lock-shackle { transform:none; }
  @media (prefers-reduced-motion: no-preference) {
    .lock-shackle { transition:transform .3s cubic-bezier(.3,1.6,.6,1); }
    .cue.is-pulsing .cue-mark::after { animation:cue-ring .8s ease-out 1; }
    @keyframes cue-ring { from { opacity:.7; transform:scale(1); } to { opacity:0; transform:scale(1.8); } }
  }
  @media (prefers-reduced-motion: reduce) {
    .cue, .cue-mark { transition:none; }
  }
  h1 { font-size:21px; line-height:1.3; margin:0 0 4px; }
  .target { font-weight:600; margin:0 0 12px; word-break:break-word; }
  .purpose { background:var(--chip); border:1px solid var(--line); border-radius:8px; padding:10px 12px; margin:0 0 12px; }
  .note { color:var(--muted); font-size:13px; margin:0 0 20px; }
  .field { border-top:1px solid var(--line); padding:16px 0; }
  label { display:block; font-weight:600; margin:0 0 2px; }
  .description { color:var(--muted); font-size:13px; margin:0 0 8px; }
  input { width:100%; padding:10px 12px; border:1px solid var(--line); border-radius:8px; background:var(--bg); color:var(--fg);
          font:16px/1.4 system-ui,-apple-system,Segoe UI,sans-serif; margin:0 0 6px; }
  input:focus { outline:2px solid var(--accent); outline-offset:1px; border-color:var(--accent); }
  input[aria-invalid="true"] { border-color:var(--error); }
  input[data-format="card-number"], input[data-format="card-expiry"], input[data-format="card-security-code"] {
    font-variant-numeric:tabular-nums; letter-spacing:.04em; }
  .replaces { color:var(--warn); font-size:13px; margin:0 0 6px; }
  .field-status { font-size:13px; margin:0; min-height:1em; }
  .field-status.ok { color:var(--ok); }
  .field-status.error { color:var(--error); }
  .actions { display:flex; flex-wrap:wrap; gap:12px; margin:20px 0 12px; }
  button { display:inline-flex; align-items:center; justify-content:center; gap:8px; font:inherit; font-weight:600; padding:9px 16px;
           border-radius:8px; border:1px solid var(--line); cursor:pointer; background:var(--chip); color:var(--fg); }
  button .icon { width:16px; height:16px; flex:none; }
  button.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
  button:disabled { opacity:.5; cursor:default; }
  .details { margin:0 0 12px; display:grid; grid-template-columns:max-content 1fr; gap:4px 12px; }
  .details dt { color:var(--muted); }
  .details dd { margin:0; font-weight:600; word-break:break-word; }
  .saved { border-top:1px solid var(--line); padding:16px 0 4px; }
  .saved h2 { font-size:15px; margin:0 0 8px; }
  .saved button { margin:0 8px 8px 0; }
  .optional { color:var(--muted); font-weight:400; }
  .status { margin:0; }
  .status.ok { color:var(--ok); }
  .status.error { color:var(--error); }
</style>
</head>
<body>
<main class="panel">
  <p class="cue" id="privacy-cue"><span class="cue-mark">${SECRET_ENTRY_LOCK_ICON}</span><span>${escapeHtml(SECRET_ENTRY_PRIVACY_CUE_LINES[pageModel.privacyCue])}</span></p>
  <h1>${heading}</h1>
  <p class="target">${escapeHtml(pageModel.targetLabel)}</p>
  <p class="purpose">${escapeHtml(pageModel.purpose)}</p>
${renderDetails(pageModel.details ?? [])}
  <p class="note">${escapeHtml(destinationLine)} This form closes in ${timeoutMinutes} minute${timeoutMinutes === 1 ? "" : "s"}.</p>
${renderSavedEntries(pageModel.savedEntries ?? [], savedEntryIcon)}
  <form id="entry-form" novalidate>
${pageModel.fields.map(renderField).join("\n")}
    <div class="actions">
      <button type="submit" class="primary" id="submit-button" disabled>${submitIcon}<span>${escapeHtml(pageModel.submitLabel ?? SECRET_ENTRY_DEFAULT_SUBMIT_LABEL)}</span></button>
      <button type="button" id="cancel-button">${SECRET_ENTRY_CLOSE_ICON}<span>Cancel</span></button>
    </div>
    <p class="status" id="status" role="status" aria-live="polite"></p>
  </form>
</main>
<script nonce="${cspNonce}">
${renderFieldFormatScript()}
${renderPageScript(pageModel.completedMessage ?? SECRET_ENTRY_DEFAULT_COMPLETED_MESSAGE)}
</script>
</body>
</html>
`;
}

function renderDetails(details: ISecretEntryPageDetail[]): string {
  if (details.length === 0) return "";
  const detailRows = details
    .map((detail) => `<dt>${escapeHtml(detail.label)}</dt><dd>${escapeHtml(detail.value)}</dd>`)
    .join("");
  return `  <dl class="details">${detailRows}</dl>`;
}

function renderSavedEntries(savedEntries: ISecretEntryPageSavedEntry[], savedEntryIcon: string): string {
  if (savedEntries.length === 0) return "";
  const pickButtons = savedEntries
    .map(
      (savedEntry) =>
        `<button type="button" data-entry-name="${escapeHtml(savedEntry.name)}">${savedEntryIcon}<span>Use ${escapeHtml(savedEntry.hint)}</span></button>`,
    )
    .join("\n      ");
  return `  <section class="saved" id="saved-entries">
    <h2>Saved on this computer</h2>
    <div>
      ${pickButtons}
    </div>
    <p class="note">Or enter a new one below.</p>
  </section>`;
}

function renderValueInput(field: ISecretEntryPageField, inputId: string): string {
  const format = field.format ?? SecretEntryFieldFormat.GenericSecret;
  const inputAttributes = FIELD_FORMAT_INPUT_ATTRIBUTES[format];
  const attributeList = [
    `id="${inputId}"`,
    `name="${escapeHtml(field.name)}"`,
    `data-role="value"`,
    `data-format="${format}"`,
    `type="${field.isMasked ? "password" : inputAttributes.type}"`,
    `autocomplete="${inputAttributes.autocomplete}"`,
    `spellcheck="false"`,
    `aria-describedby="${inputId}-status"`,
    ...(inputAttributes.inputMode !== undefined ? [`inputmode="${inputAttributes.inputMode}"`] : []),
    ...(inputAttributes.maxLength !== undefined ? [`maxlength="${inputAttributes.maxLength}"`] : []),
    ...(field.securityCodeLength !== undefined ? [`data-security-code-length="${field.securityCodeLength}"`] : []),
    ...(field.isOptional ? [] : [`aria-required="true"`]),
  ];
  return `<input ${attributeList.join(" ")}>`;
}

function renderField(field: ISecretEntryPageField, fieldPosition: number): string {
  const inputId = `field-${fieldPosition}`;
  const replacesLine = field.isReplacingExisting
    ? `<p class="replaces">A secret named ${escapeHtml(field.name)} already exists; saving replaces it.</p>`
    : "";
  const inputs =
    field.source === SecretEntryFieldSource.File
      ? `<input id="${inputId}" data-role="path" type="text" spellcheck="false" autocomplete="off" placeholder="Path to a .env file" value="${escapeHtml(field.fileHint ?? "")}" aria-label="${escapeHtml(field.name)} file path">
      <input data-role="key" type="text" spellcheck="false" autocomplete="off" placeholder="Key in that file, e.g. API_TOKEN" aria-label="${escapeHtml(field.name)} key">`
      : renderValueInput(field, inputId);
  return `    <div class="field" data-field-name="${escapeHtml(field.name)}" data-source="${field.source}" data-optional="${field.isOptional === true}">
      <label for="${inputId}">${escapeHtml(field.label ?? field.name)}${field.isOptional ? ' <span class="optional">(optional)</span>' : ""}</label>
      <p class="description">${escapeHtml(field.description)}</p>
      ${replacesLine}
      ${inputs}
      <p class="field-status" data-role="status" id="${inputId}-status" aria-live="polite"></p>
    </div>`;
}

function renderPageScript(completedMessage: string): string {
  return `(function () {
  var token = location.hash.slice(1);
  history.replaceState(null, "", location.pathname);
  var form = document.getElementById("entry-form");
  var submitButton = document.getElementById("submit-button");
  var cancelButton = document.getElementById("cancel-button");
  var statusLine = document.getElementById("status");
  var privacyCue = document.getElementById("privacy-cue");
  var emptyValueMessage = ${JSON.stringify(SECRET_ENTRY_EMPTY_VALUE_ERROR)};
  var isSaving = false;
  var isClosed = false;

  function setStatus(text, tone) {
    statusLine.textContent = text;
    statusLine.className = "status" + (tone ? " " + tone : "");
  }

  function fieldBoxes() {
    return Array.prototype.slice.call(form.querySelectorAll("[data-field-name]"));
  }

  function formatContext(input) {
    var today = new Date();
    var context = { nowYear: today.getFullYear(), nowMonth: today.getMonth() + 1 };
    if (input.dataset.securityCodeLength) { context.securityCodeLength = Number(input.dataset.securityCodeLength); }
    return context;
  }

  function checkValue(input) {
    var formatRule = fieldFormatChecks[input.dataset.format];
    if (!formatRule) {
      return { isValid: true, displayValue: input.value, errorMessage: "" };
    }
    return formatRule(input.value, fieldFormatRuleTable, formatContext(input));
  }

  function boxProblem(box) {
    var isOptional = box.dataset.optional === "true";
    if (box.dataset.source === "file") {
      var isFileNamed = box.querySelector("[data-role=path]").value.trim() !== "" &&
        box.querySelector("[data-role=key]").value.trim() !== "";
      return isFileNamed || isOptional ? "" : emptyValueMessage;
    }
    var input = box.querySelector("[data-role=value]");
    if (input.value.trim() === "") { return isOptional ? "" : emptyValueMessage; }
    var check = checkValue(input);
    return check.isValid ? "" : (check.errorMessage || emptyValueMessage);
  }

  function showBoxProblem(box) {
    if (box.dataset.stored === "true") { return; }
    var problem = boxProblem(box);
    var fieldStatus = box.querySelector("[data-role=status]");
    var valueInput = box.querySelector("[data-role=value]");
    fieldStatus.textContent = problem;
    fieldStatus.className = "field-status" + (problem ? " error" : "");
    if (valueInput) { valueInput.setAttribute("aria-invalid", problem ? "true" : "false"); }
  }

  function refreshSubmit() {
    submitButton.disabled = isClosed || isSaving || !fieldBoxes().every(function (box) {
      return box.dataset.stored === "true" || boxProblem(box) === "";
    });
  }

  function isSeparator(character) {
    return character === " " || character === "/";
  }

  function reshapeValue(input) {
    var before = input.value;
    var displayValue = checkValue(input).displayValue;
    if (displayValue === before) { return; }
    var caret = input.selectionStart === null ? before.length : input.selectionStart;
    var keptBeforeCaret = 0;
    for (var index = 0; index < caret; index += 1) {
      if (!isSeparator(before.charAt(index))) { keptBeforeCaret += 1; }
    }
    input.value = displayValue;
    var position = 0;
    var seen = 0;
    while (position < displayValue.length && seen < keptBeforeCaret) {
      if (!isSeparator(displayValue.charAt(position))) { seen += 1; }
      position += 1;
    }
    if (caret >= before.length) { position = displayValue.length; }
    input.setSelectionRange(position, position);
  }

  var lastSealedInput = null;

  function sealCue(input) {
    privacyCue.classList.add("is-sealed");
    if (input === lastSealedInput) { return; }
    lastSealedInput = input;
    privacyCue.classList.remove("is-pulsing");
    void privacyCue.offsetWidth;
    privacyCue.classList.add("is-pulsing");
  }

  function markLeft(box) {
    box.dataset.touched = "true";
    showBoxProblem(box);
  }

  // Autofill, automation and windows without focus change fields without firing blur, so a field also counts as
  // left once it was entered and another field or the page is clicked or focused, or Tab is pressed in it.
  function leaveOtherBoxes(activeBox) {
    fieldBoxes().forEach(function (box) {
      if (box !== activeBox && box.dataset.entered === "true") { markLeft(box); }
    });
  }

  function enterField(target) {
    var activeBox = target && target.closest ? target.closest("[data-field-name]") : null;
    leaveOtherBoxes(activeBox);
    if (target && target.tagName === "INPUT" && activeBox) {
      activeBox.dataset.entered = "true";
      sealCue(target);
    }
  }

  fieldBoxes().forEach(function (box) {
    box.querySelectorAll("input").forEach(function (input) {
      input.addEventListener("input", function (event) {
        var isDeleting = typeof event.inputType === "string" && event.inputType.indexOf("delete") === 0;
        box.dataset.entered = "true";
        if (input.dataset.role === "value" && !isDeleting) { reshapeValue(input); }
        if (box.dataset.touched === "true") { showBoxProblem(box); }
        sealCue(input);
        refreshSubmit();
      });
      input.addEventListener("change", function () { markLeft(box); });
      input.addEventListener("keydown", function (event) {
        if (event.key === "Tab") { markLeft(box); }
      });
      input.addEventListener("blur", function () {
        if (lastSealedInput === input) { lastSealedInput = null; }
        markLeft(box);
      });
    });
  });

  document.addEventListener("focusin", function (event) { enterField(event.target); });
  document.addEventListener("click", function (event) { enterField(event.target); });

  function clearAndLock(box) {
    box.querySelectorAll("input").forEach(function (input) {
      if (input.dataset.role === "value") { input.value = ""; }
      input.disabled = true;
    });
  }

  function pickButtons() {
    return Array.prototype.slice.call(document.querySelectorAll("[data-entry-name]"));
  }

  function closeForm(text, tone) {
    isClosed = true;
    fieldBoxes().forEach(clearAndLock);
    pickButtons().forEach(function (button) { button.disabled = true; });
    submitButton.disabled = true;
    cancelButton.disabled = true;
    setStatus(text, tone);
  }

  function post(path, payload) {
    var headers = { "Content-Type": "application/json" };
    headers[${JSON.stringify(SECRET_ENTRY_TOKEN_HEADER)}] = token;
    return fetch(path, { method: "POST", headers: headers, body: JSON.stringify(payload || {}) }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (body) {
        return { httpStatus: response.status, body: body };
      });
    });
  }

  function showFieldOutcomes(fieldOutcomes) {
    (fieldOutcomes || []).forEach(function (fieldOutcome) {
      var box = fieldBoxes().filter(function (candidate) { return candidate.dataset.fieldName === fieldOutcome.name; })[0];
      if (!box) { return; }
      var fieldStatus = box.querySelector("[data-role=status]");
      if (fieldOutcome.outcome === "failed") {
        fieldStatus.textContent = fieldOutcome.error || "Not saved.";
        fieldStatus.className = "field-status error";
        return;
      }
      box.dataset.stored = "true";
      clearAndLock(box);
      fieldStatus.textContent = fieldOutcome.outcome === "updated" ? "Saved (replaced)." : "Saved.";
      fieldStatus.className = "field-status ok";
    });
  }

  function finishSaving() {
    isSaving = false;
    refreshSubmit();
  }

  form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (submitButton.disabled) { return; }
    var fields = fieldBoxes().filter(function (box) { return box.dataset.stored !== "true"; }).map(function (box) {
      if (box.dataset.source === "file") {
        return {
          name: box.dataset.fieldName,
          filePath: box.querySelector("[data-role=path]").value,
          fileKey: box.querySelector("[data-role=key]").value
        };
      }
      return { name: box.dataset.fieldName, value: box.querySelector("[data-role=value]").value };
    });
    isSaving = true;
    refreshSubmit();
    setStatus("Saving…");
    post(${JSON.stringify(SECRET_ENTRY_SUBMIT_PATH)}, { fields: fields }).then(function (reply) {
      if (reply.httpStatus === 410) {
        closeForm("This entry has closed. Ask the agent to start a new one.", "error");
        return;
      }
      if (reply.httpStatus !== 200) {
        setStatus(reply.body.message || "The entry was rejected.", "error");
        finishSaving();
        return;
      }
      showFieldOutcomes(reply.body.fields);
      if (reply.body.status === "created") {
        closeForm(${JSON.stringify(completedMessage)}, "ok");
        return;
      }
      setStatus("Some fields were not saved. Correct them and save again.", "error");
      finishSaving();
    }).catch(function () {
      setStatus("Could not reach the entry. It may have timed out.", "error");
      finishSaving();
    });
  });

  pickButtons().forEach(function (button) {
    button.addEventListener("click", function () {
      pickButtons().forEach(function (otherButton) { otherButton.disabled = true; });
      setStatus("Sending…");
      post(${JSON.stringify(SECRET_ENTRY_PICK_PATH)}, { entryName: button.dataset.entryName }).then(function (reply) {
        if (reply.httpStatus === 200) {
          closeForm(${JSON.stringify(completedMessage)}, "ok");
          return;
        }
        if (reply.httpStatus === 410) {
          closeForm("This entry has closed. Ask the agent to start a new one.", "error");
          return;
        }
        setStatus(reply.body.message || "The saved entry was not used.", "error");
        pickButtons().forEach(function (otherButton) { otherButton.disabled = false; });
      }).catch(function () {
        closeForm("Could not reach the entry. It may have timed out.", "error");
      });
    });
  });

  cancelButton.addEventListener("click", function () {
    post(${JSON.stringify(SECRET_ENTRY_CANCEL_PATH)}).then(function () {
      closeForm("Cancelled. Nothing new was saved.");
    }).catch(function () {
      closeForm("Could not reach the entry. It may have timed out.", "error");
    });
  });

  refreshSubmit();
})();`;
}
