import { Container } from "inversify";
import { TYPES } from "@composition-root/container/types.js";
import { OpenRouterScoringProviderAdapter } from "./openrouter-scoring-provider.adapter.js";
import { ScoringProviderOverloadedError } from "../../../application/ports/scoring-provider.port.js";
import type { Job } from "@jobs/domain/job.entity.js";

function job(id: string, overrides: Partial<Job> = {}): Job {
  return {
    id,
    title: `Job ${id}`,
    company: "Acme",
    location: "Paris",
    contractType: "Other",
    remotePolicy: "Unknown",
    description: "Some description.",
    url: `https://example.com/jobs/${id}`,
    source: "france-travail",
    sourceJobId: id,
    dedupKey: id,
    fetchedAt: new Date("2026-08-01T00:00:00.000Z"),
    ...overrides,
  };
}

type FetchResponse = {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
};

function chatCompletionResponse(content: string): FetchResponse {
  return {
    ok: true,
    status: 200,
    json: async () => ({
      choices: [{ message: { content } }],
    }),
  };
}

function buildAdapter(fetcher: jest.Mock): OpenRouterScoringProviderAdapter {
  return new OpenRouterScoringProviderAdapter(
    {
      apiKey: "test-key",
      model: "minimax/minimax-m3:free",
      baseUrl: "https://openrouter.ai/api/v1",
      fetcher: fetcher as never,
    },
    { info: jest.fn() },
  );
}

const scoreResultPayload = [
  {
    jobId: "job-1",
    score: 82,
    summary: "Strong match.",
    matchReasons: ["FastAPI"],
    missingSkills: ["Kubernetes"],
    seniorityFit: "good",
    redFlags: [],
  },
];

describe("OpenRouterScoringProviderAdapter", () => {
  it.each(["headers", "body"])("aborts stalled %s before the recovery probe lease can expire", async (phase) => {
    jest.useFakeTimers();
    try {
      const stalled = new Promise<never>(() => {});
      const fetcher = jest.fn(async (_url: string, _init: RequestInit) =>
        phase === "headers" ? stalled : { ok: true, status: 200, json: () => stalled });
      const score = buildAdapter(fetcher).scoreBatch("Fictional CV", [job("job-1")]);
      let outcome: unknown;
      void score.catch((error: unknown) => { outcome = error; });
      await jest.advanceTimersByTimeAsync(100_000);
      expect(outcome).toEqual(new Error("OpenRouter scoring request timed out"));
      expect(fetcher.mock.calls[0]?.[1].signal?.aborted).toBe(true);
    } finally { jest.useRealTimers(); }
  });

  it("sends the CV once and every job in the batch in a single request", async () => {
    const fetcher = jest.fn().mockResolvedValue(
      chatCompletionResponse(JSON.stringify(scoreResultPayload)),
    );
    const adapter = buildAdapter(fetcher);
    const jobs = [job("job-1"), job("job-2")];

    await adapter.scoreBatch("## CV\nSenior backend engineer.", jobs);

    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(url).toBe("https://openrouter.ai/api/v1/chat/completions");
    expect(init.method).toBe("POST");
    expect(init.headers.Authorization).toBe("Bearer test-key");
    expect(init.headers["Content-Type"]).toBe("application/json");

    const body = JSON.parse(init.body);
    expect(body.model).toBe("minimax/minimax-m3:free");
    expect(body.provider).toEqual({ max_price: { prompt: 0, completion: 0 } });
    const userMessage = body.messages.find((m: { role: string }) => m.role === "user");
    expect(userMessage.content).toContain("Senior backend engineer");
    expect(userMessage.content).toContain("job-1");
    expect(userMessage.content).toContain("job-2");
  });

  it("asks the model for exact CV evidence for each attributed skill", async () => {
    const fetcher = jest.fn().mockResolvedValue(
      chatCompletionResponse(JSON.stringify(scoreResultPayload)),
    );
    const adapter = buildAdapter(fetcher);

    await adapter.scoreBatch("Déploiement de trois services FastAPI.", [job("job-1")]);

    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    const prompt: string = body.messages.find((message: { role: string }) => message.role === "system").content;
    const example = JSON.parse(prompt.slice(prompt.indexOf("[\n"), prompt.indexOf("\n\nRules:")));
    expect(example[0].skillEvidence).toEqual([
      { skill: "FastAPI", level: "Autonome", excerpt: "Déploiement de trois services FastAPI." },
    ]);
    expect(prompt).toMatch(/for each skill attributed to the candidate/i);
    expect(prompt).toMatch(/copy.*exactly from the supplied CV/i);
    expect(prompt).toMatch(/at most 200 characters/i);
    expect(prompt).toMatch(/verbatim CV excerpts exclusively in "skillEvidence"/i);
  });

  it("packs duties and late mandatory alternatives into the 2,000-character description", async () => {
    const fetcher = jest.fn().mockResolvedValue(
      chatCompletionResponse(JSON.stringify(scoreResultPayload)),
    );
    const adapter = buildAdapter(fetcher);
    await adapter.scoreBatch("CV fictif.", [job("job-1", {
      description: [
        "Contexte de l’entreprise. ".repeat(120),
        "Missions : Développer une API HTTP.",
        "Certification C1 obligatoire.",
        "Ou équivalence reconnue si le client l’accepte.",
        "Terraform est un plus.",
      ].join("\r\n"),
    })]);
    const body = JSON.parse(fetcher.mock.calls[0][1].body);
    const userMessage = body.messages.find((m: { role: string }) => m.role === "user").content as string;
    const transmitted = userMessage.split("\n  description: ")[1];
    expect(transmitted?.length).toBeLessThanOrEqual(2_000);
    expect(transmitted).toContain("Développer une API HTTP.");
    expect(transmitted).toContain("Certification C1 obligatoire.\nOu équivalence reconnue");
  });

  it("sends documented months separately and preserves unknown minima without inventing levels", async () => {
    const fetcher = jest.fn().mockResolvedValue(chatCompletionResponse(JSON.stringify(scoreResultPayload)));
    await buildAdapter(fetcher).scoreBatch("CV fictif.", [
      job("job-1", { description: "Développer une API. Au moins 2 ans d’expérience." }),
      job("job-2", { description: "Développer une API. Niveau senior." }),
    ], {
      targetRole: "Backend Engineer",
      documentedExperience: { directMonths: 12, adjacentMonths: 96, hasPersonalProjectEvidence: true },
    });
    const request = JSON.parse(fetcher.mock.calls[0][1].body);
    const content = request.messages.find((m: { role: string }) => m.role === "user").content as string;
    expect(content).toContain("Documented direct professional experience: 12 months; adjacent professional experience: 96 months.");
    expect(content).toContain("stated experience minimum: 24 months");
    expect(content).toContain("stated experience minimum: unknown");
  });

  it("parses a well-formed JSON array response", async () => {
    const fetcher = jest.fn().mockResolvedValue(
      chatCompletionResponse(JSON.stringify(scoreResultPayload)),
    );
    const adapter = buildAdapter(fetcher);

    const result = await adapter.scoreBatch("cv", [job("job-1")]);

    expect(result).toEqual(scoreResultPayload);
  });

  it("strips a markdown JSON code fence before parsing", async () => {
    const fenced = "```json\n" + JSON.stringify(scoreResultPayload) + "\n```";
    const fetcher = jest.fn().mockResolvedValue(chatCompletionResponse(fenced));
    const adapter = buildAdapter(fetcher);

    const result = await adapter.scoreBatch("cv", [job("job-1")]);

    expect(result).toEqual(scoreResultPayload);
  });

  it("throws when the HTTP response is not ok, dropping the whole batch", async () => {
    const fetcher = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
      json: async () => ({}),
    });
    const adapter = buildAdapter(fetcher);

    await expect(adapter.scoreBatch("cv", [job("job-1")])).rejects.toThrow();
  });

  it("throws when the model content is not valid JSON, dropping the whole batch", async () => {
    const fetcher = jest.fn().mockResolvedValue(
      chatCompletionResponse("not json at all"),
    );
    const adapter = buildAdapter(fetcher);

    await expect(adapter.scoreBatch("cv", [job("job-1")])).rejects.toThrow(
      "OpenRouter response content is not valid JSON",
    );
  });

  it("records the billed cost even when the response yields no usable scores", async () => {
    const info = jest.fn();
    const container = new Container();
    container.bind(TYPES.Logger).toConstantValue({ info });
    container.bind(TYPES.OpenRouterScoringProviderAdapterOptions).toConstantValue({
      apiKey: "test-key",
      model: "openai/gpt-4",
      baseUrl: "https://openrouter.ai/api/v1",
      // https://openrouter.ai/docs/api/api-reference/chat/create-a-chat-completion
      fetcher: async (): Promise<FetchResponse> => ({
        ok: true,
        status: 200,
        json: async () => ({
          id: "chatcmpl-123",
          model: "openai/gpt-4",
          choices: [{ message: { content: "Unexpected result instead of a score array." } }],
          usage: { prompt_tokens: 10, completion_tokens: 15, total_tokens: 25, cost: 0.0012 },
        }),
      }),
    });
    container.bind(OpenRouterScoringProviderAdapter).toSelf();
    const adapter = container.get(OpenRouterScoringProviderAdapter);

    await expect(adapter.scoreBatch("cv", [job("job-1")])).rejects.toThrow();

    expect(info).toHaveBeenCalledTimes(1);
    expect(info).toHaveBeenCalledWith(
      { generationId: "chatcmpl-123", model: "openai/gpt-4", costCredits: 0.0012 },
      "OpenRouter scoring usage",
    );
  });
});

describe("OpenRouter overload signals", () => {
  it.each([[429, "90"], [503, null]] as const)("preserves status %i and Retry-After without reading the raw body", async (status, retryAfter) => {
    const json = jest.fn(async () => { throw new Error("never read response body"); });
    const headers = new Headers(retryAfter === null ? {} : { "Retry-After": retryAfter });
    const fetcher = jest.fn(async () => ({ ok: false, status, headers, json }));
    const request = buildAdapter(fetcher).scoreBatch("CV fictif", [job("job-1")]);
    await expect(request).rejects.toBeInstanceOf(ScoringProviderOverloadedError);
    await expect(request).rejects.toMatchObject({ status, retryAfter });
    expect(json).not.toHaveBeenCalled();
  });
});
