/** Tests for the pre-launch check that a local run's target accepts connections. */

import * as net from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { findUnreachableLocalUrlAsync } from "../mcp/local/services/local-url-probe.js";

let listeningServer: net.Server | undefined;

async function listenOnLoopbackAsync(): Promise<number> {
  listeningServer = net.createServer((socket) => socket.end());
  await new Promise<void>((resolve) => listeningServer!.listen(0, "127.0.0.1", () => resolve()));
  return (listeningServer.address() as net.AddressInfo).port;
}

afterEach(async () => {
  if (listeningServer) {
    await new Promise<void>((resolve) => listeningServer!.close(() => resolve()));
    listeningServer = undefined;
  }
});

describe("findUnreachableLocalUrlAsync", () => {
  it.each(["localhost", "0.0.0.0", "app.localhost"])(
    "finds a server bound to 127.0.0.1 through the %s name",
    async (hostname) => {
      const port = await listenOnLoopbackAsync();

      await expect(findUnreachableLocalUrlAsync({ localUrl: `http://${hostname}:${port}/signup` })).resolves.toBeNull();
    },
  );

  it("never probes a remote target", async () => {
    await expect(findUnreachableLocalUrlAsync({ localUrl: "https://staging.example.com" })).resolves.toBeNull();
  });
});
