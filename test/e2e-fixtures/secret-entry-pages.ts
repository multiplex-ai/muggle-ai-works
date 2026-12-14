/**
 * Serves every secret entry page with fixture requests, for browser checks of the page itself. Each route on the fixed
 * loopback port starts a fresh one-shot entry server and redirects to it, so a page can be opened any number of times.
 * Storers keep nothing: input-request pages run Works' own field check and answer with its outcome; tool pages accept
 * any non-empty value. The real safe, the run answer files and the Muggle cloud are never touched.
 *
 * Run: `npx tsx test/e2e-fixtures/secret-entry-pages.ts` (port from `SECRET_ENTRY_FIXTURE_PORT`, default 47832).
 */
import * as http from "node:http";

import { checkInputRequestFields } from "../../packages/mcps/src/mcp/local/services/input-request/input-request-field-check.js";
import { buildInputRequestPageModel } from "../../packages/mcps/src/mcp/local/services/input-request/input-request-secret-entry.js";
import type { IInputRequestView } from "../../packages/mcps/src/mcp/local/services/input-request/input-request-types.js";
import { resolveCardSecurityCodeLength } from "../../packages/mcps/src/mcp/local/services/secret-entry/field-format/check-field-format.js";
import { renderSecretEntryHtml } from "../../packages/mcps/src/mcp/local/services/secret-entry/render-secret-entry-html.js";
import { buildSecretEntryPageModel } from "../../packages/mcps/src/mcp/local/services/secret-entry/request-secret-entry.js";
import { startSecretEntryServer } from "../../packages/mcps/src/mcp/local/services/secret-entry/secret-entry-server.js";
import {
  SecretEntryDestination,
  SecretEntryFieldOutcome,
  SecretEntryFieldSource,
  type ISecretEntryFieldResult,
  type ISecretEntryPageModel,
  type ISecretEntryRequest,
  type ISecretEntrySubmittedField,
} from "../../packages/mcps/src/mcp/local/services/secret-entry/secret-entry-types.js";
import { InputRequestKindEnum, SecretEntryKindEnum } from "../../packages/mcps/src/mcp/local/services/studio-user-handover-types.js";

const fixturePort = Number(process.env.SECRET_ENTRY_FIXTURE_PORT ?? "47832");
const fixtureHost = "127.0.0.1";
const fixturePageTimeoutMs = 15 * 60 * 1000;

interface IFixturePage {
  pageModel: ISecretEntryPageModel;
  fieldNames: string[];
  storeFields: (submittedFields: ISecretEntrySubmittedField[]) => Promise<ISecretEntryFieldResult[]>;
  hasSavedEntries: boolean;
}

function buildInputRequestFixture(view: IInputRequestView): IFixturePage {
  return {
    pageModel: buildInputRequestPageModel(view),
    fieldNames: view.fieldNames,
    hasSavedEntries: view.savedEntries.length > 0,
    storeFields: async (submittedFields) => {
      const fieldCheck = checkInputRequestFields({ view: view, submittedFields: submittedFields, now: new Date() });
      if (fieldCheck.failedFields.length > 0) return fieldCheck.failedFields;
      console.log(`${view.kind}: accepted ${Object.keys(fieldCheck.canonicalValues).join(", ")}`);
      return view.fieldNames.map((fieldName) => ({ name: fieldName, outcome: SecretEntryFieldOutcome.Created }));
    },
  };
}

function buildToolRequestFixture(request: ISecretEntryRequest, targetLabel: string): IFixturePage {
  return {
    pageModel: buildSecretEntryPageModel({
      request: request,
      targetLabel: targetLabel,
      existingNames: new Set(),
      timeoutSeconds: fixturePageTimeoutMs / 1000,
    }),
    fieldNames: request.fields.map((field) => field.name),
    hasSavedEntries: false,
    storeFields: async (submittedFields) =>
      submittedFields.map((submittedField) => {
        const hasValue = (submittedField.value ?? submittedField.filePath ?? "").trim() !== "";
        return hasValue
          ? { name: submittedField.name, outcome: SecretEntryFieldOutcome.Created }
          : { name: submittedField.name, outcome: SecretEntryFieldOutcome.Failed, error: "Enter a value." };
      }),
  };
}

function buildPaymentConfirmationView(cardHint: string): IInputRequestView {
  return {
    kind: InputRequestKindEnum.PaymentConfirmation,
    stepNumber: 7,
    prompt: "Pay for the order on shop.example?",
    content: "$42.00",
    destination: "Shop Example Inc.",
    fieldNames: ["securityCode"],
    savedEntries: [],
    cardHint: cardHint,
    cardSecurityCodeLength: resolveCardSecurityCodeLength(cardHint),
  };
}

const fixturePagesByRoute: Record<string, () => IFixturePage> = {
  "/account": () =>
    buildInputRequestFixture({
      kind: InputRequestKindEnum.Account,
      stepNumber: 2,
      prompt: "Sign in to shop.example to continue the checkout.",
      site: "shop.example",
      fieldNames: ["identifier", "password", "authenticatorSecret"],
      savedEntries: [
        {
          name: "account_shop_example",
          kind: SecretEntryKindEnum.Account,
          site: "shop.example",
          fieldNames: ["identifier", "password"],
          hint: "q•••@example.com",
        },
      ],
    }),
  "/card": () =>
    buildInputRequestFixture({
      kind: InputRequestKindEnum.PaymentCard,
      stepNumber: 5,
      prompt: "Add a payment card for shop.example.",
      site: "shop.example",
      fieldNames: ["number", "expiry", "cardholderName", "billingPostalCode"],
      savedEntries: [],
    }),
  "/confirm-visa": () => buildInputRequestFixture(buildPaymentConfirmationView("Visa ••• 4242")),
  "/confirm-amex": () => buildInputRequestFixture(buildPaymentConfirmationView("Amex ••• 0005")),
  "/project": () =>
    buildToolRequestFixture(
      {
        destination: SecretEntryDestination.Project,
        projectId: "00000000-0000-4000-8000-000000000000",
        purpose: "The staging API token the checkout tests sign in with.",
        fields: [
          { name: "STAGING_API_TOKEN", description: "Token from the staging admin page.", isMasked: true, source: SecretEntryFieldSource.Typed },
        ],
      },
      "Fixture project",
    ),
  "/project-check": () =>
    buildToolRequestFixture(
      {
        destination: SecretEntryDestination.Project,
        projectId: "00000000-0000-4000-8000-000000000000",
        purpose: "E2E check of the secret entry form (throwaway values only)",
        fields: [
          { name: "e2e_user", description: "Account email for the e2e check", isMasked: false, source: SecretEntryFieldSource.Typed },
          { name: "e2e_password", description: "Account password for the e2e check", isMasked: true, source: SecretEntryFieldSource.Typed },
        ],
      },
      "Secret Entry Popup (local check)",
    ),
  "/safe": () =>
    buildToolRequestFixture(
      {
        destination: SecretEntryDestination.Safe,
        purpose: "Keys the local runs read.",
        fields: [
          { name: "openai_key", description: "An API key typed here.", isMasked: true, source: SecretEntryFieldSource.Typed },
          { name: "stripe_test_key", description: "Read from a dotenv file.", isMasked: true, source: SecretEntryFieldSource.File, fileHint: ".env.test" },
        ],
      },
      "Local safe on this computer",
    ),
};

async function openFixturePage(route: string): Promise<string> {
  const fixturePage = fixturePagesByRoute[route]();
  const entryServer = await startSecretEntryServer({
    fieldNames: fixturePage.fieldNames,
    renderPage: (cspNonce) => renderSecretEntryHtml(fixturePage.pageModel, cspNonce),
    storeFields: fixturePage.storeFields,
    timeoutMs: fixturePageTimeoutMs,
    ...(fixturePage.hasSavedEntries ? { pickSavedEntry: async () => true } : {}),
  });
  void entryServer.outcome.then((serverOutcome) => console.log(`${route}: ${serverOutcome.status}`));
  return entryServer.entryUrl;
}

const indexHtml = `<!doctype html><meta charset="utf-8"><title>Secret entry fixtures</title><ul>${Object.keys(fixturePagesByRoute)
  .map((route) => `<li><a href="${route}">${route}</a></li>`)
  .join("")}</ul>`;

const fixtureServer = http.createServer((request, response) => {
  const route = new URL(request.url ?? "/", `http://${fixtureHost}`).pathname;
  if (fixturePagesByRoute[route] === undefined) {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" });
    response.end(indexHtml);
    return;
  }
  openFixturePage(route).then(
    (entryUrl) => {
      response.writeHead(302, { Location: entryUrl, "Cache-Control": "no-store" });
      response.end();
    },
    (error: unknown) => {
      response.writeHead(500, { "Content-Type": "text/plain" });
      response.end(error instanceof Error ? error.message : String(error));
    },
  );
});

fixtureServer.listen(fixturePort, fixtureHost, () => {
  for (const route of Object.keys(fixturePagesByRoute)) {
    console.log(`http://${fixtureHost}:${fixturePort}${route}`);
  }
});
