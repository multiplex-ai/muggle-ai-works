/** Thrown when the standing service tries to start a program outside its executable allowlist. */
export class ExecutableNotAllowedError extends Error {
  readonly executable: string;

  constructor(executable: string) {
    super(`muggle watch isolation: starting ${executable} refused — not on the service's executable allowlist`);
    this.name = "ExecutableNotAllowedError";
    this.executable = executable;
  }
}
