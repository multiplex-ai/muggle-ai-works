import { describe, expect, it } from "vitest";
import { parseBrainLocation } from "../../brain/setting/location.js";
import { BrainKind, type LocationContext } from "../../brain/setting/types.js";

const posix: LocationContext = { baseDirectory: "/work/web", homeDirectory: "/home/sam", platform: "linux" };
const windows: LocationContext = { baseDirectory: "D:\\work\\web", homeDirectory: "C:\\Users\\sam", platform: "win32" };

describe("parseBrainLocation", () => {
  it.each([
    "https://github.com/acme/handbook",
    "https://github.com/Acme/Handbook.git/",
    "git@github.com:acme/handbook.git",
    "github.com:acme/handbook.git",
    "ssh://git@github.com/acme/handbook.git",
    "ssh://git@ssh.github.com:443/acme/handbook.git",
  ])("gives every spelling of one repository the same identity: %s", (place) => {
    expect(parseBrainLocation(place, posix)).toMatchObject({ kind: BrainKind.Git, identity: "github.com/acme/handbook" });
  });

  it("drops embedded credentials, queries and fragments", () => {
    expect(parseBrainLocation("https://sam:s3cret@github.com/acme/handbook.git?token=s3cret#s3cret", posix)?.location).toBe(
      "https://github.com/acme/handbook.git",
    );
    expect(parseBrainLocation("ssh://git:s3cret@git.example.com:2222/acme/handbook", posix)?.location).toBe(
      "ssh://git@git.example.com:2222/acme/handbook",
    );
  });

  it.each([
    "",
    "--upload-pack=touch /tmp/x",
    "ext::sh -c touch% /tmp/x",
    "file:///srv/handbook",
    "http://github.com/acme/handbook",
    "ssh://-oProxyCommand=x/acme/handbook",
    "ssh://-oProxyCommand=x@github.com/acme/handbook",
    "-oProxyCommand=x@github.com:acme/handbook",
    "git@-oProxyCommand=x:acme/handbook",
    "git@github.com:--upload-pack/handbook",
    "git@github.com:../handbook",
    "sam:s3cret@github.com:acme/handbook",
    "https://github.com/acme/handbook/tree/main/docs",
    "https://github.com/acme/%2e%2e",
    "https://github.com/acme%2Fhandbook/x",
    "git@github.com:acme/hand%62ook.git",
    "/srv/hand\nbook",
    "C:\\handbook",
    "\\\\server\\share",
    "~root/handbook",
  ])("refuses %j", (place) => {
    expect(parseBrainLocation(place, posix)).toBeUndefined();
  });

  it("reads a hostile, very long place without slowing down", () => {
    const startedAt = Date.now();
    for (const filler of ["/", "a", " ", "@", ":"]) {
      for (const place of [`git@github.com:acme/${filler.repeat(200_000)}x`, `/${filler.repeat(200_000)}x`]) parseBrainLocation(place, posix);
    }
    expect(parseBrainLocation(`/${"a".repeat(200_000)}`, posix)).toBeUndefined();
    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });

  it("expands only the home folder, never a variable or a command", () => {
    expect(parseBrainLocation("~/Dropbox/acme handbook/", posix)?.location).toBe("/home/sam/Dropbox/acme handbook");
    expect(parseBrainLocation("$HOME/$(whoami)", posix)?.location).toBe("/work/web/$HOME/$(whoami)");
    expect(parseBrainLocation("../handbook", posix)?.location).toBe("/work/handbook");
  });

  it("reads Windows folders, comparing them without case", () => {
    expect(parseBrainLocation("~\\OneDrive\\Handbook", windows)?.location).toBe("C:\\Users\\sam\\OneDrive\\Handbook");
    expect(parseBrainLocation("C:/Acme/Handbook", windows)).toEqual({
      kind: BrainKind.Folder,
      location: "C:\\Acme\\Handbook",
      identity: "c:\\acme\\handbook",
    });
    expect(parseBrainLocation("\\\\server\\share\\handbook", windows)?.location).toBe("\\\\server\\share\\handbook");
    expect(parseBrainLocation("\\\\.\\pipe\\x", windows)).toBeUndefined();
    expect(parseBrainLocation("C:handbook", windows)).toBeUndefined();
  });
});
