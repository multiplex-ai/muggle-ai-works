import { mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { beforeEach, describe, expect, it } from "vitest";
import { BrainSection } from "../../brain/map/types.js";
import { BRAIN_SETTING_FILE_NAME } from "../../brain/setting/constants.js";
import { readBrainSetting, saveDefaultBrain, saveRepositoryBrain } from "../../brain/setting/brainStore.js";
import { BrainEditors, BrainKind, type BrainConnection } from "../../brain/setting/types.js";

const handbook: BrainConnection = {
  kind: BrainKind.Git,
  location: "git@github.com:acme/handbook.git",
  name: "Acme handbook",
  mapPath: "MAP.md",
  sections: { [BrainSection.Decisions]: "choices" },
  editors: BrainEditors.Shared,
};
const notes: BrainConnection = { ...handbook, kind: BrainKind.Folder, location: resolve("/srv/notes"), editors: BrainEditors.OnlyMe };

describe("the brain store", () => {
  let dataDir: string;
  let filePath: string;

  beforeEach(() => {
    dataDir = join(mkdtempSync(join(tmpdir(), "muggle-brain-store-")), ".muggle-ai");
    filePath = join(dataDir, BRAIN_SETTING_FILE_NAME);
  });

  it("round-trips a default and a repository's own choice, leaving no staging file", () => {
    saveDefaultBrain(handbook, dataDir);
    saveRepositoryBrain("github.com/acme/web", notes, dataDir);
    saveRepositoryBrain("github.com/acme/api", { kind: BrainKind.None }, dataDir);
    expect(readBrainSetting(dataDir)).toEqual({
      default: handbook,
      repositories: { "github.com/acme/web": notes, "github.com/acme/api": { kind: BrainKind.None } },
    });
    expect(readdirSync(dataDir)).toEqual([BRAIN_SETTING_FILE_NAME]);
  });

  it.each(["", "{", "null", "[]", '"x"', '{"default":7,"repositories":[1]}', '{"default":{"kind":"git","location":"ext::sh -c x"}}'])(
    "reads %j as no setting, and can be written again",
    (contents) => {
      mkdirSync(dataDir);
      writeFileSync(filePath, contents);
      expect(readBrainSetting(dataDir)).toEqual({ repositories: {} });
      saveDefaultBrain(handbook, dataDir);
      expect(readBrainSetting(dataDir).default).toEqual(handbook);
    },
  );

  it("reads a file saved with a byte order mark, and repairs fields it cannot use", () => {
    mkdirSync(dataDir);
    const entry = { kind: "folder", location: notes.location, mapPath: "../x.md", sections: { decisions: "/etc", facts: "facts" } };
    writeFileSync(filePath, `\uFEFF${JSON.stringify({ default: entry })}`);
    expect(readBrainSetting(dataDir).default).toMatchObject({
      name: "notes",
      mapPath: "MUGGLE-BRAIN.md",
      sections: { facts: "facts" },
      editors: BrainEditors.Shared,
    });
  });

  it("keeps entries it does not understand when writing another", () => {
    mkdirSync(dataDir);
    writeFileSync(filePath, JSON.stringify({ repositories: { "github.com/acme/web": { kind: "online" } } }));
    saveDefaultBrain(handbook, dataDir);
    expect(JSON.parse(readFileSync(filePath, "utf8")).repositories).toEqual({ "github.com/acme/web": { kind: "online" } });
  });

  it("never stores a credential, and refuses a location it could not read back", () => {
    saveDefaultBrain({ ...handbook, location: "https://sam:s3cret@github.com/acme/handbook" }, dataDir);
    expect(readFileSync(filePath, "utf8")).not.toContain("s3cret");
    expect(() => saveDefaultBrain({ ...handbook, location: "ext::sh -c x" }, dataDir)).toThrow();
    expect(() => saveDefaultBrain({ ...notes, location: "notes" }, dataDir)).toThrow();
  });

  it("does not overwrite a store it cannot open", () => {
    mkdirSync(filePath, { recursive: true });
    expect(readBrainSetting(dataDir)).toEqual({ repositories: {} });
    expect(() => saveDefaultBrain(handbook, dataDir)).toThrow();
  });
});
