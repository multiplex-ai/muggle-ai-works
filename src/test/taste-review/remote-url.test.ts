import { describe, expect, it } from "vitest";
import { parseRemoteUrl } from "../../taste-review/remote-url.js";

describe("parseRemoteUrl", () => {
  it.each([
    ["git@github.com:octo/app.git", "github.com", "octo/app"],
    ["https://github.com/octo/app", "github.com", "octo/app"],
    ["https://token:x@GitHub.com/octo/app.git/", "github.com", "octo/app"],
    ["ssh://git@git.acme.test:2222/team/platform/service.git", "git.acme.test", "team/platform/service"],
  ])("reads %s", (remoteUrl, host, path) => {
    expect(parseRemoteUrl(remoteUrl)).toEqual({ host: host, path: path });
  });

  it.each(["C:\\work\\app", "/srv/git/app.git", "https://github.com/octo", "file:///srv/app.git"])("ignores %s", (remoteUrl) => {
    expect(parseRemoteUrl(remoteUrl)).toBeUndefined();
  });
});
