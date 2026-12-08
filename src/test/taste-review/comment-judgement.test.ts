import { describe, expect, it, vi } from "vitest";
import type { ModelCommandRunner } from "../../taste-capture/types.js";
import { judgeCommentsWithClaude, validateCommentJudgements } from "../../taste-review/comment-judgement.js";
import type { CandidateComment } from "../../taste-review/types.js";

const candidate: CandidateComment = {
  commentKey: "line:1",
  url: "https://github.com/octo/app/pull/4#discussion_r1",
  said: "rename d",
  context: "Line comment on src/user.ts",
  createdAt: "2026-11-20T10:00:00Z",
};

const judgement = { commentIndex: 0, authorship: "Person", isTaste: true, discipline: "Code", decided: "Asked for a name" };

describe("judgeCommentsWithClaude", () => {
  it("asks the small tool-less model, sending no URL", () => {
    const runCommand = vi.fn<ModelCommandRunner>(() => ({
      status: 0,
      stdout: JSON.stringify({ is_error: false, structured_output: { comments: [judgement] } }),
    }));

    const answer = judgeCommentsWithClaude({ candidates: [candidate], runDir: "/run", timeoutMs: 1000 }, runCommand);

    expect(answer).toEqual([judgement]);
    const [executable, args, options] = runCommand.mock.calls[0];
    expect(executable).toBe("claude");
    expect(args.slice(0, 5)).toEqual(["-p", "--model", "haiku", "--safe-mode", "--no-session-persistence"]);
    expect(args[args.indexOf("--system-prompt") + 1]).toContain("only when you are confident a human typed");
    expect(JSON.parse(options.input as string)).toEqual({
      comments: [{ commentIndex: 0, said: "rename d", context: "Line comment on src/user.ts" }],
    });
  });
});

describe("validateCommentJudgements", () => {
  it("keeps one judgement per comment and screens what it answered", () => {
    const [judged] = validateCommentJudgements([{ ...judgement, decided: "Asked a@b.com to rename" }, judgement], [candidate]);

    expect(judged.candidate).toBe(candidate);
    expect(validateCommentJudgements([{ ...judgement, decided: "Asked a@b.com" }], [candidate])[0].decided).toBe("Asked [REDACTED]");
  });

  it("drops a comment any judgement doubts", () => {
    expect(validateCommentJudgements([judgement, { ...judgement, authorship: "Unsure" }], [candidate])).toEqual([]);
  });

  it.each([null, "text", { ...judgement, commentIndex: 5 }, { ...judgement, decided: " " }, { ...judgement, isTaste: "yes" }])(
    "keeps nothing of %j",
    (rawJudgement) => {
      expect(validateCommentJudgements([rawJudgement], [candidate])).toEqual([]);
    },
  );
});
