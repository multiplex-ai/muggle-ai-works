import { SecretKind, type SecretPattern } from "./types.js";

/** Secret shapes, most specific first so a provider key is named before the generic assignment rule sees it. */
export const SECRET_PATTERNS: SecretPattern[] = [
  { kind: SecretKind.PrivateKey, pattern: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, keptGroupCount: 0 },
  { kind: SecretKind.AnthropicKey, pattern: /sk-ant-[A-Za-z0-9_-]{20,}/g, keptGroupCount: 0 },
  { kind: SecretKind.OpenAiKey, pattern: /sk-(?:proj-)?[A-Za-z0-9_-]{20,}/g, keptGroupCount: 0 },
  { kind: SecretKind.GithubToken, pattern: /(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})/g, keptGroupCount: 0 },
  { kind: SecretKind.AwsAccessKey, pattern: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g, keptGroupCount: 0 },
  { kind: SecretKind.SlackToken, pattern: /xox[abprs]-[A-Za-z0-9-]{10,}/g, keptGroupCount: 0 },
  { kind: SecretKind.GoogleApiKey, pattern: /AIza[0-9A-Za-z_-]{35}/g, keptGroupCount: 0 },
  { kind: SecretKind.StripeKey, pattern: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}/g, keptGroupCount: 0 },
  { kind: SecretKind.Jwt, pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g, keptGroupCount: 0 },
  { kind: SecretKind.BearerToken, pattern: /(Bearer\s+)[A-Za-z0-9._~+/-]{16,}=*/g, keptGroupCount: 1 },
  { kind: SecretKind.ConnectionPassword, pattern: /(\b[a-z][a-z0-9+.-]*:\/\/[^\s:@/]+:)[^\s@/]+(?=@)/gi, keptGroupCount: 1 },
  {
    kind: SecretKind.AssignedSecret,
    pattern: /((?:password|passwd|secret|token|api[_-]?key|access[_-]?key|client[_-]?secret)["']?\s*[:=]\s*["']?)(?!\[masked:)[^\s"',;]{6,}/gi,
    keptGroupCount: 1,
  },
];

/** Builds the text a masked secret is replaced with. */
export const MASK_PREFIX = "[masked:";
export const MASK_SUFFIX = "]";
