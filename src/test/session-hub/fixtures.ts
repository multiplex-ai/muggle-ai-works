import { readFileSync } from "fs";
import { join } from "path";

/** The committed synthetic Session Hub fixtures; no real session is ever used. */
export const SESSION_HUB_FIXTURES_DIR = join(process.cwd(), "test", "fixtures", "session-hub");

/** Reads one fixture file as text. */
export function readSessionHubFixture(fileName: string): string {
  return readFileSync(join(SESSION_HUB_FIXTURES_DIR, fileName), "utf8");
}

/** Synthetic secrets assembled at run time, so no secret-shaped literal is ever committed. */
export const SYNTHETIC_SECRETS = {
  anthropicKey: ["sk", "ant", "api03", "x".repeat(32)].join("-"),
  githubToken: `${"ghp"}_${"y".repeat(36)}`,
  awsAccessKey: `${"AKIA"}${"Z".repeat(16)}`,
  password: "correct-horse-battery",
  jwt: ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiJzYW1wbGUifQ", "c2lnbmF0dXJlLXNhbXBsZQ"].join("."),
};
