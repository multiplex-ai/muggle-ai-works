import { randomBytes, timingSafeEqual } from "crypto";
import { LOOPBACK_HOST_NAMES, TOKEN_BYTES, TOKEN_COOKIE_NAME, TOKEN_HEADER_NAME } from "./constants.js";

/** A fresh random token for one start of the control plane. */
export function createControlPlaneToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

/**
 * Whether a `Host` header names this server on loopback: the name is the
 * loopback address or `localhost` and the port is the one it listens on. Any
 * other name is refused, which is what stops a DNS-rebinding page.
 */
export function isLoopbackHost(hostHeader: string | undefined, port: number): boolean {
  if (hostHeader === undefined) return false;
  const separator = hostHeader.lastIndexOf(":");
  if (separator === -1) return false;
  const hostName = hostHeader.slice(0, separator).toLowerCase();
  return LOOPBACK_HOST_NAMES.includes(hostName) && hostHeader.slice(separator + 1) === String(port);
}

/** Whether an `Origin` header, when the browser sent one, is this server's own page. */
export function isAllowedOrigin(originHeader: string | undefined, port: number): boolean {
  if (originHeader === undefined) return true;
  let origin: URL;
  try {
    origin = new URL(originHeader);
  } catch {
    return false;
  }
  return origin.protocol === "http:" && isLoopbackHost(origin.host, port);
}

/** Whether `candidate` equals `token`, compared in constant time. */
export function isTokenMatch(candidate: string | undefined, token: string): boolean {
  if (candidate === undefined) return false;
  const candidateBytes = Buffer.from(candidate);
  const tokenBytes = Buffer.from(token);
  return candidateBytes.length === tokenBytes.length && timingSafeEqual(candidateBytes, tokenBytes);
}

/** The token cookie's value in a `Cookie` header, if it carries one. */
export function tokenCookieOf(cookieHeader: string | undefined): string | undefined {
  for (const part of (cookieHeader ?? "").split(";")) {
    const [name, ...valueParts] = part.trim().split("=");
    if (name === TOKEN_COOKIE_NAME) return valueParts.join("=");
  }
  return undefined;
}

/** Whether an API request carries the token both in its cookie and in its header, as the page sends it. */
export function isApiRequestAuthorized(headers: Record<string, string | string[] | undefined>, token: string): boolean {
  const headerToken = headers[TOKEN_HEADER_NAME];
  const cookieHeader = headers.cookie;
  return (
    isTokenMatch(typeof headerToken === "string" ? headerToken : undefined, token) &&
    isTokenMatch(tokenCookieOf(typeof cookieHeader === "string" ? cookieHeader : undefined), token)
  );
}

/** The cookie that hands the page its token: this server only, never readable by script, never sent cross-site. */
export function tokenCookieHeader(token: string): string {
  return `${TOKEN_COOKIE_NAME}=${token}; HttpOnly; SameSite=Strict; Path=/`;
}
