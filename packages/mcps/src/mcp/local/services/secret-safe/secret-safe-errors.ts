/** No OS credential store could hold or return the safe's data key. */
export class SecretSafeUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretSafeUnavailableError";
  }
}

/** A `safe:<name>` ref is malformed or names no usable entry. The message names the ref, never a value. */
export class SecretSafeRefError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SecretSafeRefError";
  }
}
