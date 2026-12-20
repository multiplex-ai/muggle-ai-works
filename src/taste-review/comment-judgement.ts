/**
 * The small model's judgement of a batch of comments, and what of its answer is kept.
 */

import type { ITasteCustomDiscipline, TasteDisciplineId } from "../../packages/mcps/src/shared/taste-profile/types.js";
import { DECIDED_MAX_CHARACTERS } from "../taste-capture/constants.js";
import {
  buildClassificationInput,
  buildClassificationOutputSchema,
  buildClassificationSystemPrompt,
  listClassifiableDisciplines,
} from "../taste-capture/custom-discipline-classification.js";
import { askSmallModel } from "../taste-capture/model-extraction.js";
import { screenChatText } from "../taste-capture/screening.js";
import type { ModelCommandRunner } from "../taste-capture/types.js";
import { REVIEW_OUTPUT_SCHEMA, REVIEW_SYSTEM_PROMPT } from "./constants.js";
import { ReviewAuthorship, type CandidateComment, type CommentJudgementRequest, type JudgedComment } from "./types.js";

/**
 * Ask the small model who wrote each comment and what it is about.
 * @returns The raw judgements, or undefined when the call failed or timed out.
 */
export function judgeCommentsWithClaude(request: CommentJudgementRequest, runCommand?: ModelCommandRunner): unknown[] | undefined {
  const customDisciplines = request.customDisciplines ?? [];
  return askSmallModel(
    {
      systemPrompt: buildClassificationSystemPrompt(REVIEW_SYSTEM_PROMPT, customDisciplines),
      outputSchema: buildClassificationOutputSchema(REVIEW_OUTPUT_SCHEMA, "comments", customDisciplines),
      answerKey: "comments",
      input: buildClassificationInput(
        {
          comments: request.candidates.map((candidate, commentIndex) => ({
            commentIndex: commentIndex,
            said: candidate.said,
            context: candidate.context,
          })),
        },
        customDisciplines,
      ),
      runDir: request.runDir,
      timeoutMs: request.timeoutMs,
    },
    runCommand,
  );
}

function judgedCommentOf(
  rawJudgement: unknown,
  candidate: CandidateComment,
  classifiableDisciplines: readonly TasteDisciplineId[],
): JudgedComment | undefined {
  const { authorship, isTaste, discipline, decided } = rawJudgement as Record<string, unknown>;
  // Anything but a confident "a person wrote this" leaves the comment out.
  if (authorship !== ReviewAuthorship.Person || isTaste !== true) return undefined;
  if (typeof discipline !== "string" || !classifiableDisciplines.includes(discipline)) return undefined;
  if (typeof decided !== "string" || decided.trim() === "") return undefined;
  return {
    candidate: candidate,
    discipline: discipline,
    decided: screenChatText(decided).slice(0, DECIDED_MAX_CHARACTERS),
  };
}

/**
 * The judgements that call a comment a person's own taste, one per comment. A comment the model judged more
 * than once is kept only if every judgement of it passes.
 */
export function validateCommentJudgements(
  rawJudgements: unknown[],
  candidates: CandidateComment[],
  customDisciplines: readonly ITasteCustomDiscipline[] = [],
): JudgedComment[] {
  const classifiableDisciplines = listClassifiableDisciplines(customDisciplines);
  const judgedByKey = new Map<string, JudgedComment>();
  const doubtedKeys = new Set<string>();
  for (const rawJudgement of rawJudgements) {
    const commentIndex = (rawJudgement as { commentIndex?: unknown } | null)?.commentIndex;
    const candidate = typeof commentIndex === "number" ? candidates[commentIndex] : undefined;
    if (!candidate) continue;
    const judged = judgedCommentOf(rawJudgement, candidate, classifiableDisciplines);
    if (judged) judgedByKey.set(candidate.commentKey, judged);
    else doubtedKeys.add(candidate.commentKey);
  }
  return [...judgedByKey.values()].filter((judged) => !doubtedKeys.has(judged.candidate.commentKey));
}
