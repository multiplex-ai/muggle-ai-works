import { spawnSync } from "child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import { join, resolve } from "path";
import { describe, expect, it } from "vitest";
import { installUsageTap, removeUsageTap } from "../../../watch/register/usage-tap.js";
import { UsageTapOutcome } from "../../../watch/register/types.js";
import { makeTempDir } from "../fixtures.js";

const TAP_SCRIPT = resolve("scripts/muggle-watch/usage-tap.sh");
const hasBash = spawnSync("bash", ["-c", "true"]).status === 0;
const STATUS_INPUT = '{"cwd":"C:\\\\repo","rate_limits":{"seven_day":{"used_percentage":1}}}';
const ORIGINAL_SETTINGS = `{
  "theme": "dark",
  "statusLine": { "type": "command",   "command": "bash ~/.claude/it's-mine.sh \\"a b\\"", "padding": 1 },
  "enabledPlugins": {}
}
`;

function makeHome(settingsText?: string) {
  const root = makeTempDir("usage-tap");
  const settingsFile = join(root, "settings.json");
  if (settingsText !== undefined) writeFileSync(settingsFile, settingsText);
  return { settingsFile: settingsFile, watchDir: join(root, "my watch") };
}

const commandIn = (settingsFile: string): string => (JSON.parse(readFileSync(settingsFile, "utf-8")) as { statusLine: { command: string } }).statusLine.command;

describe("installUsageTap", () => {
  it("wraps the user's command once, changes nothing else, and removes cleanly", () => {
    const { settingsFile, watchDir } = makeHome(ORIGINAL_SETTINGS);
    expect(installUsageTap(settingsFile, watchDir, TAP_SCRIPT)).toBe(UsageTapOutcome.Installed);
    const wrapped = readFileSync(settingsFile, "utf-8");
    expect(JSON.parse(wrapped)).toMatchObject({ theme: "dark", statusLine: { type: "command", padding: 1 }, enabledPlugins: {} });
    expect(installUsageTap(settingsFile, watchDir, TAP_SCRIPT)).toBe(UsageTapOutcome.AlreadyInstalled);
    expect(readFileSync(settingsFile, "utf-8")).toBe(wrapped);
    expect(removeUsageTap(settingsFile)).toBe(UsageTapOutcome.Removed);
    expect(readFileSync(settingsFile, "utf-8")).toBe(ORIGINAL_SETTINGS);
    expect(removeUsageTap(settingsFile)).toBe(UsageTapOutcome.NotInstalled);
  });

  it("adds a silent status line where there is none, and takes it away again", () => {
    const { settingsFile, watchDir } = makeHome('{ "theme": "dark" }');
    expect(installUsageTap(settingsFile, watchDir, TAP_SCRIPT)).toBe(UsageTapOutcome.Installed);
    expect(commandIn(settingsFile)).toContain("usage-tap.sh");
    removeUsageTap(settingsFile);
    expect(JSON.parse(readFileSync(settingsFile, "utf-8"))).toEqual({ theme: "dark" });
  });

  it("changes nothing when another statusLine comes before the real one", () => {
    const nested = '{ "plugin": { "statusLine": { "command": "theirs" } }, "statusLine": { "type": "command", "command": "mine" } }';
    const { settingsFile, watchDir } = makeHome(nested);
    expect(installUsageTap(settingsFile, watchDir, TAP_SCRIPT)).toBe(UsageTapOutcome.SettingsUnreadable);
    expect(readFileSync(settingsFile, "utf-8")).toBe(nested);
  });

  it("leaves settings it cannot read alone", () => {
    const { settingsFile, watchDir } = makeHome("{ broken");
    expect(installUsageTap(settingsFile, watchDir, TAP_SCRIPT)).toBe(UsageTapOutcome.SettingsUnreadable);
    expect(readFileSync(settingsFile, "utf-8")).toBe("{ broken");
  });
});

describe.skipIf(!hasBash)("the wrapped status line", () => {
  function runStatusLine(settingsFile: string, input: string) {
    return spawnSync("bash", ["-c", commandIn(settingsFile)], { input: input, encoding: "utf-8" });
  }

  it("saves the input and still hands the user's command exactly what Claude sent", () => {
    const { settingsFile, watchDir } = makeHome(JSON.stringify({ statusLine: { type: "command", command: "printf 'mine: '; cat; exit 3" } }));
    installUsageTap(settingsFile, watchDir, TAP_SCRIPT);
    const ran = runStatusLine(settingsFile, STATUS_INPUT);
    expect([ran.stdout, ran.stderr, ran.status]).toEqual([`mine: ${STATUS_INPUT}`, "", 3]);
    expect(readFileSync(join(watchDir, "claude-usage.json"), "utf-8")).toBe(STATUS_INPUT);
  });

  it("prints nothing without a command of the user's, and skips input that carries no usage", () => {
    const { settingsFile, watchDir } = makeHome();
    installUsageTap(settingsFile, watchDir, TAP_SCRIPT);
    expect(runStatusLine(settingsFile, "{}").stdout).toBe("");
    expect(existsSync(join(watchDir, "claude-usage.json"))).toBe(false);
  });

  it("still runs the user's command when the usage file cannot be written", () => {
    const { settingsFile, watchDir } = makeHome(JSON.stringify({ statusLine: { type: "command", command: "echo fine" } }));
    installUsageTap(settingsFile, watchDir, TAP_SCRIPT);
    mkdirSync(join(watchDir, "claude-usage.json"));
    const ran = runStatusLine(settingsFile, STATUS_INPUT);
    expect([ran.stdout, ran.stderr]).toEqual(["fine\n", ""]);
  });
});
