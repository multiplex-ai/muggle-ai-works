/** Studio was killed by a signal Works did not send. The message holds its raw output. */
export class StudioTerminatedError extends Error {
  readonly signal: NodeJS.Signals;
  readonly stdout: string;
  readonly stderr: string;

  constructor(params: { signal: NodeJS.Signals; stdout: string; stderr: string }) {
    super(
      `Electron execution terminated by signal ${params.signal}.\n` +
        `STDOUT:\n${params.stdout}\n` +
        `STDERR:\n${params.stderr}`,
    );
    this.signal = params.signal;
    this.stdout = params.stdout;
    this.stderr = params.stderr;
  }
}
