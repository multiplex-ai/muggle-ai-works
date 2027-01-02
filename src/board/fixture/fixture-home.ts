import { mkdirSync, rmSync, utimesSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { dirname, join, resolve } from "path";
import { DATA_DIR_NAME } from "../../../packages/mcps/src/shared/data-dir.js";
import { boardPathsFor } from "../paths.js";
import type { BoardPaths } from "../types.js";
import { MS_PER_MINUTE } from "../../watch/control-plane/constants.js";
import { BOARD_FIXTURE_DIR_NAME, BOARD_FIXTURE_HOME_DIR_NAME, FIXTURE_FILES, FIXTURE_STEPS, FIXTURE_TIME_MARKER } from "./constants.js";
import type { BoardFixture, FixtureFile } from "./types.js";

/** The fixture's folder: always under the OS temp dir. */
export function boardFixtureDirOf(tempDir: string = tmpdir()): string {
  return join(resolve(tempDir), BOARD_FIXTURE_DIR_NAME);
}

/** The board paths of the fixture's fake home, built exactly as the real ones are from the user's home. */
export function boardFixturePathsOf(fixtureDir: string): BoardPaths {
  const homeDir = join(fixtureDir, BOARD_FIXTURE_HOME_DIR_NAME);
  return boardPathsFor({ env: {}, homeDir: homeDir, muggleDataDir: join(homeDir, DATA_DIR_NAME) });
}

function writeFixtureFile(homeDir: string, file: FixtureFile, nowMs: number): void {
  const filePath = join(homeDir, ...file.path.split("/"));
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, file.content.replace(FIXTURE_TIME_MARKER, (_marker, minutes: string) => new Date(nowMs - Number(minutes) * MS_PER_MINUTE).toISOString()), "utf-8");
  const writtenAt = new Date(nowMs - file.ageMinutes * MS_PER_MINUTE);
  utimesSync(filePath, writtenAt, writtenAt);
}

/**
 * Seed the fixture's fake home afresh with sample sessions, slots and
 * ledgers, timed relative to `now` so every status holds whenever it runs.
 * It never reads or writes anything outside `fixtureDir`.
 */
export function seedBoardFixture(fixtureDir: string, now: () => number = Date.now): BoardFixture {
  const homeDir = join(fixtureDir, BOARD_FIXTURE_HOME_DIR_NAME);
  rmSync(homeDir, { recursive: true, force: true });
  const seededAtMs = now();
  for (const file of FIXTURE_FILES) writeFixtureFile(homeDir, file, seededAtMs);
  let nextStep = 0;
  return {
    fixtureDir: fixtureDir,
    homeDir: homeDir,
    advance: () => {
      const step = FIXTURE_STEPS[nextStep];
      if (step === undefined) return { isDone: false, description: "no more sample updates; restart the fixture to replay them", remainingSteps: 0 };
      for (const file of step.files) writeFixtureFile(homeDir, file, now());
      nextStep += 1;
      return { isDone: true, description: step.description, remainingSteps: FIXTURE_STEPS.length - nextStep };
    },
  };
}
