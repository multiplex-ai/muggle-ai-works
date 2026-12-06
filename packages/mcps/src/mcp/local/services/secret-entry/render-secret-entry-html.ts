import { escapeHtml } from "../../../../shared/escape-html.js";
import {
  SECRET_ENTRY_CANCEL_PATH,
  SECRET_ENTRY_PAGE_HEADING,
  SECRET_ENTRY_SUBMIT_PATH,
  SECRET_ENTRY_TOKEN_HEADER,
} from "./secret-entry-constants.js";
import {
  SecretEntryDestination,
  SecretEntryFieldSource,
  type ISecretEntryPageField,
  type ISecretEntryPageModel,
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
 * The token never appears in the markup; the script reads it from the URL fragment and then drops the fragment.
 * @param pageModel - What the page shows.
 * @param cspNonce - The response's CSP nonce.
 * @returns A complete HTML document.
 */
export function renderSecretEntryHtml(pageModel: ISecretEntryPageModel, cspNonce: string): string {
  const destinationLine =
    pageModel.destination === SecretEntryDestination.Safe
      ? "Values are encrypted and kept on this computer. The agent that asked never sees them."
      : "Values go straight to this project's secrets in Muggle AI. The agent that asked never sees them.";
  const timeoutMinutes = Math.max(1, Math.round(pageModel.timeoutSeconds / 60));

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<title>${SECRET_ENTRY_PAGE_HEADING} — Muggle AI</title>
<style nonce="${cspNonce}">
  :root { color-scheme: light dark; --bg:#ffffff; --fg:#1a1a1a; --muted:#666; --line:#e2e2e2; --chip:#f4f4f7;
          --accent:#3b5bdb; --ok:#2b8a3e; --warn:#b35c00; --error:#c0392b; }
  @media (prefers-color-scheme: dark) {
    :root { --bg:#16161a; --fg:#ececf0; --muted:#9a9aa5; --line:#2c2c33; --chip:#202027;
            --accent:#748ffc; --ok:#69db7c; --warn:#ffa94d; --error:#ff6b6b; }
  }
  body { margin:0; padding:32px 16px 64px; background:var(--bg); color:var(--fg);
         font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif; }
  .wrap { max-width:560px; margin:0 auto; }
  h1 { font-size:20px; margin:0 0 4px; }
  .target { font-weight:600; margin:0 0 12px; word-break:break-word; }
  .purpose { background:var(--chip); border:1px solid var(--line); border-radius:6px; padding:10px 12px; margin:0 0 12px; }
  .note { color:var(--muted); font-size:13px; margin:0 0 20px; }
  .field { border-top:1px solid var(--line); padding:16px 0; }
  label { display:block; font-weight:600; margin:0 0 2px; }
  .description { color:var(--muted); font-size:13px; margin:0 0 8px; }
  input { box-sizing:border-box; width:100%; padding:8px 10px; border:1px solid var(--line); border-radius:6px;
          background:var(--bg); color:var(--fg); font:inherit; margin:0 0 6px; }
  .replaces { color:var(--warn); font-size:13px; margin:0 0 6px; }
  .field-status { font-size:13px; margin:0; min-height:1em; }
  .field-status.ok { color:var(--ok); }
  .field-status.error { color:var(--error); }
  .actions { display:flex; gap:12px; margin:20px 0 12px; }
  button { font:inherit; padding:8px 16px; border-radius:6px; border:1px solid var(--line); cursor:pointer; background:var(--chip); color:var(--fg); }
  button.primary { background:var(--accent); border-color:var(--accent); color:#fff; }
  button:disabled { opacity:.5; cursor:default; }
  .status { margin:0; }
  .status.ok { color:var(--ok); }
  .status.error { color:var(--error); }
</style>
</head>
<body>
<main class="wrap">
  <h1>${SECRET_ENTRY_PAGE_HEADING}</h1>
  <p class="target">${escapeHtml(pageModel.targetLabel)}</p>
  <p class="purpose">${escapeHtml(pageModel.purpose)}</p>
  <p class="note">${destinationLine} This form closes in ${timeoutMinutes} minute${timeoutMinutes === 1 ? "" : "s"}.</p>
  <form id="entry-form" autocomplete="off" novalidate>
${pageModel.fields.map(renderField).join("\n")}
    <div class="actions">
      <button type="submit" class="primary" id="submit-button">Save</button>
      <button type="button" id="cancel-button">Cancel</button>
    </div>
    <p class="status" id="status" role="status" aria-live="polite"></p>
  </form>
</main>
<script nonce="${cspNonce}">
${renderPageScript()}
</script>
</body>
</html>
`;
}

function renderField(field: ISecretEntryPageField, fieldPosition: number): string {
  const inputId = `field-${fieldPosition}`;
  const replacesLine = field.isReplacingExisting
    ? `<p class="replaces">A secret named ${escapeHtml(field.name)} already exists; saving replaces it.</p>`
    : "";
  const inputs =
    field.source === SecretEntryFieldSource.File
      ? `<input id="${inputId}" data-role="path" type="text" spellcheck="false" placeholder="Path to a .env file" value="${escapeHtml(field.fileHint ?? "")}" aria-label="${escapeHtml(field.name)} file path">
      <input data-role="key" type="text" spellcheck="false" placeholder="Key in that file, e.g. API_TOKEN" aria-label="${escapeHtml(field.name)} key">`
      : `<input id="${inputId}" data-role="value" type="${field.isMasked ? "password" : "text"}" spellcheck="false" autocomplete="off">`;
  return `    <div class="field" data-field-name="${escapeHtml(field.name)}" data-source="${field.source}">
      <label for="${inputId}">${escapeHtml(field.name)}</label>
      <p class="description">${escapeHtml(field.description)}</p>
      ${replacesLine}
      ${inputs}
      <p class="field-status" data-role="status"></p>
    </div>`;
}

function renderPageScript(): string {
  return `(function () {
  var token = location.hash.slice(1);
  history.replaceState(null, "", location.pathname);
  var form = document.getElementById("entry-form");
  var submitButton = document.getElementById("submit-button");
  var cancelButton = document.getElementById("cancel-button");
  var statusLine = document.getElementById("status");

  function setStatus(text, tone) {
    statusLine.textContent = text;
    statusLine.className = "status" + (tone ? " " + tone : "");
  }

  function fieldBoxes() {
    return Array.prototype.slice.call(form.querySelectorAll("[data-field-name]"));
  }

  function clearAndLock(box) {
    box.querySelectorAll("input").forEach(function (input) {
      if (input.dataset.role === "value") { input.value = ""; }
      input.disabled = true;
    });
  }

  function closeForm(text, tone) {
    fieldBoxes().forEach(clearAndLock);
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

  form.addEventListener("submit", function (event) {
    event.preventDefault();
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
    submitButton.disabled = true;
    setStatus("Saving…");
    post(${JSON.stringify(SECRET_ENTRY_SUBMIT_PATH)}, { fields: fields }).then(function (reply) {
      if (reply.httpStatus === 410) {
        closeForm("This entry has closed. Ask the agent to start a new one.", "error");
        return;
      }
      if (reply.httpStatus !== 200) {
        setStatus(reply.body.message || "The entry was rejected.", "error");
        submitButton.disabled = false;
        return;
      }
      showFieldOutcomes(reply.body.fields);
      if (reply.body.status === "created") {
        closeForm("Saved. You can close this tab.", "ok");
        return;
      }
      setStatus("Some fields were not saved. Correct them and save again.", "error");
      submitButton.disabled = false;
    }).catch(function () {
      setStatus("Could not reach the entry. It may have timed out.", "error");
      submitButton.disabled = false;
    });
  });

  cancelButton.addEventListener("click", function () {
    post(${JSON.stringify(SECRET_ENTRY_CANCEL_PATH)}).then(function () {
      closeForm("Cancelled. Nothing new was saved.");
    }).catch(function () {
      closeForm("Could not reach the entry. It may have timed out.", "error");
    });
  });
})();`;
}
