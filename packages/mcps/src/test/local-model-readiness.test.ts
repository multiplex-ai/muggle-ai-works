import { describe, expect, it } from "vitest";

import {
  checkLocalModelReadiness,
  describeLocalModelRefusal,
  isSameLocalModel,
} from "../shared/llm-source/local-model-readiness.js";
import {
  LocalModelReadiness,
  type ILocalModelCheckTarget,
  type LocalModelListFetcher,
  type LocalModelListRequest,
} from "../shared/llm-source/local-model-readiness-types.js";

const OLLAMA_TARGET: ILocalModelCheckTarget = { baseUrl: "http://localhost:11434/v1", model: "qwen2.5vl" };
const LM_STUDIO_TARGET: ILocalModelCheckTarget = { baseUrl: "http://localhost:1234/v1/", model: "qwen2.5vl" };

/** Answers every request with one response, recording each URL and request. */
function stubFetcher(response: Response) {
  const requests: Array<{ url: string; init: LocalModelListRequest }> = [];
  const fetchModelList: LocalModelListFetcher = async (url, init) => {
    requests.push({ url: url, init: init });
    return response;
  };
  return { fetchModelList: fetchModelList, requests: requests };
}

function modelListResponse(modelIds: string[], status = 200): Response {
  return new Response(JSON.stringify({ object: "list", data: modelIds.map((id) => ({ id: id, object: "model" })) }), {
    status: status,
  });
}

describe("checkLocalModelReadiness", () => {
  it("reports reachable when the endpoint lists the model", async () => {
    const { fetchModelList, requests } = stubFetcher(modelListResponse(["llava", "qwen2.5vl"]));

    const report = await checkLocalModelReadiness(OLLAMA_TARGET, fetchModelList);

    expect(report).toEqual({
      readiness: LocalModelReadiness.Reachable,
      servedModels: ["llava", "qwen2.5vl"],
      httpStatus: 200,
    });
    expect(requests[0].url).toBe("http://localhost:11434/v1/models");
    expect(requests[0].init.headers).toEqual({});
  });

  it("matches a model Ollama serves under its implicit :latest tag", async () => {
    const { fetchModelList } = stubFetcher(modelListResponse(["qwen2.5vl:latest"]));

    expect((await checkLocalModelReadiness(OLLAMA_TARGET, fetchModelList)).readiness).toBe(
      LocalModelReadiness.Reachable,
    );
  });

  it("reports the model missing with the models the endpoint serves", async () => {
    const { fetchModelList } = stubFetcher(modelListResponse(["llava:latest", "gemma3:4b"]));

    expect(await checkLocalModelReadiness(OLLAMA_TARGET, fetchModelList)).toEqual({
      readiness: LocalModelReadiness.ModelMissing,
      servedModels: ["llava:latest", "gemma3:4b"],
      httpStatus: 200,
    });
  });

  it("reports unreachable when the request fails", async () => {
    const fetchModelList: LocalModelListFetcher = async () => {
      throw new TypeError("fetch failed");
    };

    expect(await checkLocalModelReadiness(OLLAMA_TARGET, fetchModelList)).toEqual({
      readiness: LocalModelReadiness.Unreachable,
      servedModels: [],
    });
  });

  it("reports unreachable when the endpoint does not answer in time", async () => {
    const fetchModelList: LocalModelListFetcher = async () => {
      throw Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });
    };

    expect((await checkLocalModelReadiness(OLLAMA_TARGET, fetchModelList)).readiness).toBe(
      LocalModelReadiness.Unreachable,
    );
  });

  it("bounds the request with a timeout signal", async () => {
    const { fetchModelList, requests } = stubFetcher(modelListResponse(["qwen2.5vl"]));

    await checkLocalModelReadiness(OLLAMA_TARGET, fetchModelList);

    expect(requests[0].init.signal).toBeDefined();
  });

  it("reports an endpoint error with its status on 401", async () => {
    const { fetchModelList } = stubFetcher(new Response("unauthorized", { status: 401 }));

    expect(await checkLocalModelReadiness(LM_STUDIO_TARGET, fetchModelList)).toEqual({
      readiness: LocalModelReadiness.EndpointError,
      servedModels: [],
      httpStatus: 401,
    });
  });

  it("reports an endpoint error when the body is not a model list", async () => {
    const { fetchModelList } = stubFetcher(new Response("<html>not an api</html>", { status: 200 }));

    expect((await checkLocalModelReadiness(LM_STUDIO_TARGET, fetchModelList)).readiness).toBe(
      LocalModelReadiness.EndpointError,
    );
  });

  it("sends the endpoint key as a Bearer token and trims the URL's trailing slash", async () => {
    const { fetchModelList, requests } = stubFetcher(modelListResponse(["qwen2.5vl"]));

    await checkLocalModelReadiness({ ...LM_STUDIO_TARGET, apiKey: "endpoint-key" }, fetchModelList);

    expect(requests[0].url).toBe("http://localhost:1234/v1/models");
    expect(requests[0].init.headers).toEqual({ Authorization: "Bearer endpoint-key" });
  });
});

describe("isSameLocalModel", () => {
  it("counts the :latest tag on either side and nothing else", () => {
    expect(isSameLocalModel("qwen2.5vl:latest", "qwen2.5vl")).toBe(true);
    expect(isSameLocalModel("qwen2.5vl", "qwen2.5vl:latest")).toBe(true);
    expect(isSameLocalModel("qwen2.5vl:7b", "qwen2.5vl")).toBe(false);
  });
});

describe("describeLocalModelRefusal", () => {
  it("says nothing when the endpoint is ready", () => {
    expect(
      describeLocalModelRefusal({ readiness: LocalModelReadiness.Reachable, servedModels: ["qwen2.5vl"] }, OLLAMA_TARGET),
    ).toBeUndefined();
  });

  it("names ollama serve for an unreachable Ollama endpoint", () => {
    expect(
      describeLocalModelRefusal({ readiness: LocalModelReadiness.Unreachable, servedModels: [] }, OLLAMA_TARGET),
    ).toBe("Nothing answers at http://localhost:11434/v1. Start the server (Ollama: `ollama serve`), then choose this source again.");
  });

  it("names ollama pull and lists the served models for a missing model", () => {
    expect(
      describeLocalModelRefusal(
        { readiness: LocalModelReadiness.ModelMissing, servedModels: ["llava:latest", "gemma3:4b"] },
        OLLAMA_TARGET,
      ),
    ).toBe(
      "http://localhost:11434/v1 does not serve qwen2.5vl. Pull it (Ollama: `ollama pull qwen2.5vl`), then choose this source again. Served: llava:latest, gemma3:4b.",
    );
  });

  it("leaves Ollama's commands out for an endpoint on another port", () => {
    const refusal = describeLocalModelRefusal(
      { readiness: LocalModelReadiness.ModelMissing, servedModels: [] },
      LM_STUDIO_TARGET,
    );

    expect(refusal).not.toContain("ollama");
    expect(refusal).toContain("Served: none.");
  });

  it("points at the hidden key prompt when the endpoint answers 401", () => {
    const refusal = describeLocalModelRefusal(
      { readiness: LocalModelReadiness.EndpointError, servedModels: [], httpStatus: 401 },
      LM_STUDIO_TARGET,
    );

    expect(refusal).toContain("http://localhost:1234/v1/models answered 401");
    expect(refusal).toContain("hidden prompt");
  });
});
