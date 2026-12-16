import { describe, expect, it } from "vitest";

import { describeLocalModelImageRefusal, probeLocalModelImage } from "../shared/llm-source/local-model-image-probe.js";
import type { LocalModelEndpointFetcher } from "../shared/llm-source/local-model-readiness-types.js";

const probeTarget = { baseUrl: "http://localhost:11434/v1/", model: "muggle-qwen3.8-27b" };

function answering(status: number, responseBody: unknown): LocalModelEndpointFetcher {
  return async () => new Response(JSON.stringify(responseBody), { status: status });
}

describe("probeLocalModelImage", () => {
  it("posts one image to the chat endpoint and accepts a completion", async () => {
    const sentRequests: Array<{ url: string; body: string }> = [];
    const recording: LocalModelEndpointFetcher = async (url, init) => {
      sentRequests.push({ url: url, body: String(init.body) });
      return new Response(JSON.stringify({ choices: [{ message: { content: "Red" } }] }), { status: 200 });
    };

    const probeReport = await probeLocalModelImage({ ...probeTarget, apiKey: "team-key" }, recording);

    expect(probeReport).toEqual({ isImageAccepted: true, httpStatus: 200, endpointMessage: undefined });
    expect(sentRequests[0].url).toBe("http://localhost:11434/v1/chat/completions");
    const sentBody = JSON.parse(sentRequests[0].body) as { model: string; messages: Array<{ content: Array<{ type: string }> }> };
    expect(sentBody.model).toBe("muggle-qwen3.8-27b");
    expect(sentBody.messages[0].content.map((contentPart) => contentPart.type)).toEqual(["text", "image_url"]);
  });

  it("reports the endpoint's refusal of an image", async () => {
    const probeReport = await probeLocalModelImage(
      probeTarget,
      answering(400, { error: { message: "model does not support images" } }),
    );

    expect(probeReport).toEqual({ isImageAccepted: false, httpStatus: 400, endpointMessage: "model does not support images" });
    expect(describeLocalModelImageRefusal(probeReport, probeTarget)).toBe(
      "muggle-qwen3.8-27b at http://localhost:11434/v1/ did not accept an image (400: model does not support images). Studio sends a screenshot with every step, so it needs a vision model.",
    );
  });

  it("reads an error given as a plain string", async () => {
    const probeReport = await probeLocalModelImage(probeTarget, answering(500, { error: "out of memory" }));

    expect(probeReport.endpointMessage).toBe("out of memory");
  });

  it("treats an endpoint that never answers as not accepting the image", async () => {
    const unreachable: LocalModelEndpointFetcher = async () => {
      throw new TypeError("fetch failed");
    };

    const probeReport = await probeLocalModelImage(probeTarget, unreachable);

    expect(probeReport).toEqual({ isImageAccepted: false });
    expect(describeLocalModelImageRefusal(probeReport, probeTarget)).toContain("(no answer)");
  });

  it("does not accept a success status without a completion", async () => {
    const notJson: LocalModelEndpointFetcher = async () => new Response("<html>", { status: 200 });

    expect((await probeLocalModelImage(probeTarget, notJson)).isImageAccepted).toBe(false);
  });

  it("has no refusal for an accepted image", () => {
    expect(describeLocalModelImageRefusal({ isImageAccepted: true, httpStatus: 200 }, probeTarget)).toBeUndefined();
  });
});
