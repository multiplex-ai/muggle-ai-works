import { describe, expect, it } from "vitest";
import { listLinearComments, parseTicketRef, postLinearComment, readLinearIssue } from "../../pr-decision/decisionLinear.js";
import { createLinearRunner } from "../../pr-decision/linearRunner.js";
import {
  createFakeLinear,
  FAKE_LINEAR_IDENTIFIER,
  FAKE_LINEAR_ISSUE_ID,
  FAKE_LINEAR_ISSUE_URL,
} from "./fakeLinear.js";

describe("parseTicketRef", () => {
  it("reads an identifier, and the identifier inside a Linear issue URL", () => {
    expect(parseTicketRef("ENG-123")).toBe("ENG-123");
    expect(parseTicketRef("https://linear.app/drayeasy/issue/ENG-123/fix-login")).toBe("ENG-123");
  });

  it("reads none, or anything naming no issue, as no ticket", () => {
    expect(parseTicketRef("none")).toBeNull();
    expect(parseTicketRef("see the ticket")).toBeNull();
  });
});

describe("readLinearIssue", () => {
  it("returns the issue's id, identifier and url", () => {
    expect(readLinearIssue("ENG-123", createFakeLinear().runner)).toEqual({
      issueId: FAKE_LINEAR_ISSUE_ID,
      identifier: FAKE_LINEAR_IDENTIFIER,
      url: FAKE_LINEAR_ISSUE_URL,
    });
  });

  it("reports the reason Linear gave when the request failed", () => {
    const fake = createFakeLinear();
    fake.refusalMessage = "HTTP 429";
    expect(readLinearIssue("ENG-123", fake.runner)).toEqual({ failure: "Linear could not read ENG-123: HTTP 429" });
  });

  it("reports an issue Linear does not have", () => {
    expect(readLinearIssue("ENG-999", createFakeLinear().runner)).toEqual({ failure: "Linear has no issue ENG-999" });
  });
});

describe("postLinearComment", () => {
  it("sends the issue, body and parent, and returns the comment's id and url", () => {
    const fake = createFakeLinear();
    const posted = postLinearComment(FAKE_LINEAR_ISSUE_ID, "### Muggle AI needs a decision", "parent-1", fake.runner);
    expect(posted).toEqual({ commentId: "comment-1", url: `${FAKE_LINEAR_ISSUE_URL}#comment-comment-1` });
    expect(fake.requests[0].variables).toEqual({
      input: { issueId: FAKE_LINEAR_ISSUE_ID, body: "### Muggle AI needs a decision", parentId: "parent-1" },
    });
  });

  it("omits the parent when the comment is not a reply", () => {
    const fake = createFakeLinear();
    postLinearComment(FAKE_LINEAR_ISSUE_ID, "body", null, fake.runner);
    expect(fake.requests[0].variables).toEqual({ input: { issueId: FAKE_LINEAR_ISSUE_ID, body: "body" } });
  });

  it("reports a refused post", () => {
    const fake = createFakeLinear();
    fake.isCommentRefused = true;
    expect(postLinearComment(FAKE_LINEAR_ISSUE_ID, "body", null, fake.runner)).toEqual({
      failure: "Linear refused the comment",
    });
    fake.refusalMessage = "HTTP 500";
    expect(postLinearComment(FAKE_LINEAR_ISSUE_ID, "body", null, fake.runner)).toEqual({
      failure: "Linear could not post the comment: HTTP 500",
    });
  });
});

describe("listLinearComments", () => {
  it("maps each node, reading a bot from botActor, the parent from parent.id and a missing user as no author", () => {
    const fake = createFakeLinear();
    fake.comments.push(
      { id: "c1", body: "question", createdAt: "2026-12-02T18:00:00.000Z", parent: null, user: null, botActor: { id: "b1" } },
      { id: "c2", body: "/muggle 2", createdAt: "2026-12-02T18:05:00.000Z", parent: { id: "c1" }, user: { name: "Stan" }, botActor: null },
    );
    expect(listLinearComments(FAKE_LINEAR_ISSUE_ID, fake.runner)).toEqual([
      { commentId: "c1", body: "question", createdAt: "2026-12-02T18:00:00.000Z", parentId: null, authorName: null, isBot: true },
      { commentId: "c2", body: "/muggle 2", createdAt: "2026-12-02T18:05:00.000Z", parentId: "c1", authorName: "Stan", isBot: false },
    ]);
  });

  it("reports the reason Linear gave when the listing failed", () => {
    const fake = createFakeLinear();
    fake.refusalMessage = "HTTP 401";
    expect(listLinearComments(FAKE_LINEAR_ISSUE_ID, fake.runner)).toEqual({
      failure: "Linear could not list the comments: HTTP 401",
    });
  });
});

describe("createLinearRunner", () => {
  it("gives no runner without an API key", () => {
    expect(createLinearRunner({})).toBeNull();
    expect(createLinearRunner({ LINEAR_API_KEY: "" })).toBeNull();
  });

  it("gives a runner when the key is set", () => {
    expect(createLinearRunner({ LINEAR_API_KEY: "lin_api_test" })).toBeTypeOf("function");
  });
});
