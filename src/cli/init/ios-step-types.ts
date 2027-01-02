/** Type definitions for the iOS question in `muggle init`. */

export enum IosSetupAvailability {
  /** This Mac can run iOS tests once set up. */
  Offer = "offer",
  /** Nothing to ask: it is already set up. */
  InPlace = "in-place",
  /** Setup cannot go ahead here; `lines` says why. */
  Unavailable = "unavailable",
}

/** What a front-end shows, and asks only when `question` is present. */
export interface IIosSetupOffer {
  availability: IosSetupAvailability;
  lines: string[];
  question?: string;
}
