/**
 * The parts of GitLab's answers collection reads.
 */

/** An account, as `glab api user` or a note names it. */
export interface GitLabUser {
  username?: string;
  bot?: boolean;
}

/** A "commented on" event of a project. */
export interface GitLabCommentEvent {
  created_at?: string;
  target_title?: string;
  note?: {
    id?: number;
    body?: string;
    system?: boolean;
    noteable_type?: string;
    noteable_iid?: number;
    created_at?: string;
    author?: GitLabUser | null;
    position?: { new_path?: string } | null;
  } | null;
}
