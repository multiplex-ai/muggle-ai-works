# Video deliverable check

The flow for a `[video]` criterion. Shared rules — obtaining the artifact, verdicts, the report entry — live in the `deliverable-categories.md` index beside this folder, which opens this file.

**Verified by:** deliverable check.

## Artifact

A rendered video file: committed at head, or produced by the repo's render command.

## Probes

Read with `ffprobe` unless a step names another tool.

- Container and codec.
- Duration, against the stated length or range.
- Resolution and frame rate.
- Audio-track presence, when the criterion implies sound.
- Black stretches (`ffmpeg` `blackdetect`) and frozen stretches (`freezedetect`) longer than one second, unless the criterion calls for them.

## Review

Extract a frame with `ffmpeg` at every timestamp a criterion names, plus the first frame, the last, and one every 5 seconds — at most 24 in all. View each one against the criterion:

- On-screen text present and spelled as specified.
- Scenes in the stated order.
- Captions on screen when they should be.

## Taste

Runs after the probes and the frame extraction. Judge the render with the artifact check, `muggle-local-taste-artifact-check`, per [`../artifact-taste.md`](../artifact-taste.md#deliverable-checks): `artifactPaths` naming the render. It samples at most 24 frames and judges them against the video editing and General rows.

- A row about motion, timing or sound cannot be seen in stills: it comes back `not observable` and never fails the check.
- A violation that stands makes the verdict `FAIL`, and the entry names it.
- On a public repository the PR's validation section carries only the counts; nothing here uploads a frame or the profile.

## Inconclusive when

- `ffprobe` or `ffmpeg` is missing.
- The render fails for an environment reason.
