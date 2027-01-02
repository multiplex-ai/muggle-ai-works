import { describe, expect, it } from "vitest";

import { describeIosTesting } from "../../../cli/ios-setup/ios-status.js";
import { createFakeSetup } from "./support/fake-ios-setup.js";

describe("describeIosTesting", () => {
  it("says it is ready", async () => {
    const setup = createFakeSetup();
    setup.markComplete();
    expect(await describeIosTesting(setup.system)).toEqual({ isReady: true, description: "Ready on this Mac (Xcode 26.3)" });
  });

  it("says it was never set up", async () => {
    const status = await describeIosTesting(createFakeSetup().system);
    expect(status.isReady).toBe(false);
    expect(status.description).toMatch(/^Not set up.*muggle ios-setup/);
  });

  it("says a finished setup needs attention", async () => {
    const setup = createFakeSetup();
    setup.markComplete();
    setup.state.machine.isLicenceAccepted = false;
    expect((await describeIosTesting(setup.system)).description).toMatch(/^Was set up.*muggle ios-setup/);
  });

  it("points other machines to Muggle AI's infrastructure", async () => {
    const status = await describeIosTesting(createFakeSetup({ machine: { platform: "linux" } }).system);
    expect(status.description).toContain("Muggle AI's infrastructure");
  });
});
