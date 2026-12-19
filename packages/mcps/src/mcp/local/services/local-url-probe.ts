import * as net from "node:net";

import { portOfUrl } from "../../../shared/service-stack/service-stack.js";
import { LOOPBACK_ADDRESSES, LOCAL_URL_PROBE_TIMEOUT_MS } from "./local-url-probe-constants.js";
import { isLoopbackUrl } from "./run-checkout-gate.js";

function canConnectAsync(params: { host: string; port: number; timeoutMs: number }): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: params.host, port: params.port });
    const settle = (isConnected: boolean) => {
      socket.destroy();
      resolve(isConnected);
    };
    socket.setTimeout(params.timeoutMs, () => settle(false));
    socket.once("connect", () => settle(true));
    socket.once("error", () => settle(false));
  });
}

/**
 * Why a local run cannot start: its localhost target accepts no connection.
 *
 * A connection is the test, not an HTTP answer: a dev server compiling its first page can take longer than any
 * probe should wait, yet it is up.
 *
 * @param params.localUrl - The run target; a remote target is never probed.
 * @param params.timeoutMs - How long each connection attempt may take.
 * @returns The message to show, or null when the target is remote or responding.
 */
export async function findUnreachableLocalUrlAsync(params: {
  localUrl: string;
  timeoutMs?: number;
}): Promise<string | null> {
  if (!isLoopbackUrl(params.localUrl)) {
    return null;
  }
  const port = portOfUrl(params.localUrl);
  if (port === null) {
    return null;
  }
  const hostname = new URL(params.localUrl).hostname.replace(/^\[|\]$/g, "");
  // `localhost`, `*.localhost` and `0.0.0.0` name the machine without being an address Node connects to on every
  // platform, so the loopback addresses are tried after the name itself.
  const candidateHosts = [...new Set([hostname, ...LOOPBACK_ADDRESSES])];
  const timeoutMs = params.timeoutMs ?? LOCAL_URL_PROBE_TIMEOUT_MS;
  for (const candidateHost of candidateHosts) {
    if (await canConnectAsync({ host: candidateHost, port: port, timeoutMs: timeoutMs })) {
      return null;
    }
  }
  return `${params.localUrl} is not responding. Start your dev server, then run again.`;
}
