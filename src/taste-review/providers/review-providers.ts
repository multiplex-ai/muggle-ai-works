/**
 * The provider behind each kind of code host.
 */

import { ReviewProviderKind, type ProviderCli, type ReviewProvider } from "../types.js";
import { createGitHubProvider } from "./github-provider.js";
import { createGitLabProvider } from "./gitlab-provider.js";

/** One provider per kind, all calling through `runCli`. */
export function createReviewProviders(runCli: ProviderCli): Record<ReviewProviderKind, ReviewProvider> {
  return {
    [ReviewProviderKind.GitHub]: createGitHubProvider(runCli),
    [ReviewProviderKind.GitLab]: createGitLabProvider(runCli),
  };
}
