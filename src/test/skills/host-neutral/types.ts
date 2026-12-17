/** A host-specific name a skill must not spell out, and the neutral term to write instead. */
export interface HostSpecificToken {
  label: string;
  pattern: RegExp;
  neutralTerm: string;
}

/** One line of a skill or agent file that names a host-specific token. */
export interface HostSpecificMention {
  file: string;
  line: number;
  label: string;
  neutralTerm: string;
  text: string;
}
