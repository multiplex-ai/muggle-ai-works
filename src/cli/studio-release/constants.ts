import { StudioPinSource } from "./types.js";

/** First page of the Studio release list, at the API's largest page size so the walk takes the fewest requests. */
export const GITHUB_RELEASES_API = "https://api.github.com/repos/multiplex-ai/muggle-ai-works/releases?per_page=100";

/** Headers sent with every releases API request. */
export const GITHUB_RELEASES_API_HEADERS: Readonly<Record<string, string>> = {
  "Accept": "application/vnd.github.v3+json",
  "User-Agent": "muggle",
};

/** Response header that links to the next page of the release list. */
export const PAGINATION_LINK_HEADER = "link";

/** Captures the next page's URL from a `Link` header. */
export const NEXT_PAGE_LINK_PATTERN = /<([^>]+)>;\s*rel="next"/;

/**
 * Most pages read before the walk gives up, so a list that never ends cannot hang an upgrade.
 * At 100 releases a page this is far above the list's size.
 */
export const MAX_RELEASE_LIST_PAGES = 50;

/** Environment variable naming a Studio version a works publish must pin instead of resolving the newest. */
export const STUDIO_PIN_OVERRIDE_ENV_VAR = "MUGGLE_STUDIO_PIN_VERSION";

/** Environment variable GitHub Actions sets to the file a step appends its run summary to. */
export const GITHUB_STEP_SUMMARY_ENV_VAR = "GITHUB_STEP_SUMMARY";

/** The run summary's reason for each way a publish chooses its Studio pin. */
export const STUDIO_PIN_SUMMARY_REASON_BY_SOURCE: Readonly<Record<StudioPinSource, string>> = {
  [StudioPinSource.NewestRelease]: "newest release complete on every stream",
  [StudioPinSource.CommittedPin]: "committed pin is already the newest",
  [StudioPinSource.Override]: "held by the publish's Studio version input",
};

/** Environment variable carrying the GitHub token a publish reads the release list with. */
export const GITHUB_TOKEN_ENV_VAR = "GITHUB_TOKEN";
