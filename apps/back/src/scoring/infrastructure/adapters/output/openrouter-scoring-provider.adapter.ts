import { inject, injectable } from "inversify";
import type { Logger } from "pino";
import { z } from "zod";
import { ScoringProviderOverloadedError, type ScoringPreferences, type ScoringProviderPort } from "../../../application/ports/scoring-provider.port.js";
import { MAX_SKILL_EVIDENCE_EXCERPT_LENGTH, MAX_SKILL_EVIDENCE_PER_JOB } from "../../../domain/score.entity.js";
import { buildJobDescriptionContext } from "../../../domain/job-description-context.js";
import { explicitJobMinimumExperienceMonths } from "@jobs/domain/job-minimum-experience.js";
import type { Job } from "@jobs/domain/job.entity.js";
import { TYPES } from "@composition-root/container/types.js";

type FetchResponse = {
  ok: boolean;
  status: number;
  readonly headers?: Pick<Headers, "get">;
  json(): Promise<unknown>;
};

type Fetcher = (
  input: string,
  init: {
    readonly method: string;
    readonly headers: Record<string, string>;
    readonly body: string;
  },
) => Promise<FetchResponse>;

const usageSchema = z.object({
  id: z.string(),
  model: z.string(),
  usage: z.object({ cost: z.number().finite().nonnegative() }),
});

// The adapter does not require `structured_outputs` support, so JSON
// correctness rests on this prompt (few-shot) plus the caller's existing
// per-item validation in application/usecases/validate-score-result.ts.
const SYSTEM_PROMPT = `You are a job-matching scoring assistant. You receive one CV and a batch of job postings. For EACH job, score how well it matches the CV.

Respond with ONLY a JSON array, no prose, no markdown code fence, one object per job, in this exact shape:
[
  {
    "jobId": "job-123",
    "score": 82,
    "summary": "The candidate has practical experience deploying FastAPI services.",
    "matchReasons": ["FastAPI", "remote-friendly"],
    "missingSkills": ["Kubernetes"],
    "seniorityFit": "good",
    "adjacentExperienceBonus": 0,
    "redFlags": [],
    "knockoutGaps": [],
    "optionalQualifications": [],
    "skillEvidence": [
      { "skill": "FastAPI", "level": "Autonome", "excerpt": "Déploiement de trois services FastAPI." }
    ]
  }
]

Rules:
- "score" is an integer 0-100 based on actual duties and required criteria. Leave optional qualifications neutral in this base score; the application adds a small bonus only with verified CV evidence, then applies the knockout ceiling.
- For salary assessment, use only the “fixed annual salary (EUR)” fields; never infer or override them from the offer description.
- List an explicitly disqualifying requirement in "knockoutGaps" only when that complete requirement applies and the supplied CV does not establish it. Keep the offer. Use objects like {"qualification":"Certification X","jobExcerpt":"Certification X obligatoire pour le site principal. Ou équivalence reconnue si le client l’accepte."}. "qualification" is a brief literal name from the posting, not general commentary. "jobExcerpt" quotes the entire relevant requirement group with all conditions, exceptions and alternatives, without repeated headings. If an alternative is satisfied or applicability is unclear, do not report a knockout. A generic section heading, preferred experience, or incomplete description is not proof of a knockout.
- List a documented optional qualification in "optionalQualifications" with the same object shape only when the posting explicitly calls it optional and a verified skillEvidence entry names it in the CV. An absent optional qualification never reduces score or appears as a gap, warning, or summary criticism.
- Job quotations go only into these qualification arrays, never into "skillEvidence". If there are no qualifying entries, return empty arrays.
- Write the summary, match reasons, missing skills and red flags in French.
- "jobId" must exactly match the id given for that job.
- Include every job from the batch, in any order.
- "seniorityFit" is one of: "under-qualified", "good", "over-qualified", "unknown". A verified direct duration that meets a minimum is "good"; do not automatically penalize years beyond a minimum or infer a maximum. An unstated duration is "unknown".
- Use only the documented role-specific professional durations supplied as numeric metadata. Include documented apprenticeships. Never infer professional years from a personal-project date, a technology keyword, or the job title. Project accomplishments can still count.
- Evaluate the direct experience in the base score, excluding any adjacent-experience bonus. Return a separate "adjacentExperienceBonus" (integer from 0 to 3) only if a documented adjacent role materially supports these duties; otherwise 0.
- If nothing is notably missing or wrong, use an empty array for "missingSkills"/"redFlags".
- For each skill attributed to the candidate, include one "skillEvidence" entry with its name, a level supported by the evidence, and one excerpt. Use the same skill name in "matchReasons".
- Attribute at most ${MAX_SKILL_EVIDENCE_PER_JOB} skills per job, prioritizing those most relevant to the offer.
- Copy the excerpt exactly from the supplied CV, using a single continuous passage of at most ${MAX_SKILL_EVIDENCE_EXCERPT_LENGTH} characters. Only attribute a skill at a level supported by a passage. Use an empty "skillEvidence" array when there are no supported skill claims.
- Put verbatim CV excerpts exclusively in "skillEvidence". Use your own words in summaries, reasons, and other fields. Use short labels for skill names and levels.

Example:
CV: "5 years of Python/Django, based in Paris, looking for backend roles."
Job batch:
- id: job-1, title: "Senior Backend Engineer (Python)", company: "Acme", location: "Paris", contractType: "CDI", description: "Django, PostgreSQL, AWS. 5+ years experience."

Expected output:
[
  {
    "jobId": "job-1",
    "score": 88,
    "summary": "Senior backend role in Paris matching the candidate's Python/Django background closely.",
    "matchReasons": ["Python", "Django", "Paris"],
    "missingSkills": ["AWS"],
    "seniorityFit": "good",
    "adjacentExperienceBonus": 0,
    "redFlags": [],
    "knockoutGaps": [],
    "optionalQualifications": [],
    "skillEvidence": [
      { "skill": "Python", "level": "5 ans de pratique", "excerpt": "5 years of Python/Django" },
      { "skill": "Django", "level": "5 ans de pratique", "excerpt": "5 years of Python/Django" }
    ]
  }
]`;

function buildUserMessage(cvMarkdown: string, jobs: readonly Job[], preferences?: ScoringPreferences): string {
  const jobsBlock = jobs.map(job => {
    const description = buildJobDescriptionContext(job.description);
    const minimumExperience = explicitJobMinimumExperienceMonths(job.description);
    const coverage = description.omittedEssentialGroups > 0
      ? "\n  description coverage: partial; at least one duty or requirement group did not fit. Do not infer missing details."
      : "";
    return `- id: ${job.id}\n  title: ${job.title}\n  company: ${job.company}\n  location: ${job.location}\n  contractType: ${job.contractType}\n  fixed annual salary (EUR): ${job.salaryMin ?? "unknown"} to ${job.salaryMax ?? "unknown"}\n  stated experience minimum: ${minimumExperience === null ? "unknown" : minimumExperience + " months"}\n  description: ${description.text}${coverage}`;
  }).join("\n");

  const filters = [];
  if (preferences?.targetRole) filters.push(`Visitor’s target role: ${JSON.stringify(preferences.targetRole)}. Evaluate how central that role is to the duties.`);
  if (preferences?.minimumSalary !== undefined) {
    filters.push(`Visitor’s minimum gross annual fixed salary: EUR ${preferences.minimumSalary}. Override the CV’s salary preference and exclude bonuses and variable pay.`);
  }
  if (preferences?.documentedExperience) {
    const experience = preferences.documentedExperience;
    filters.push(`Documented direct professional experience: ${experience.directMonths ?? "unknown"} months; adjacent professional experience: ${experience.adjacentMonths ?? "unknown"} months. Personal-project achievements documented: ${experience.hasPersonalProjectEvidence ? "yes" : "no documented signal"}.`);
  }
  const context = filters.length ? `${filters.join("\n")}\n\n` : "";
  return `${context}CV:\n${cvMarkdown}\n\nJob batch:\n${jobsBlock}`;
}

function extractJsonArray(content: string): unknown {
  const fenced = /```(?:json)?\s*([\s\S]*?)\s*```/.exec(content);
  const jsonText = fenced ? (fenced[1] ?? content) : content;
  try {
    return JSON.parse(jsonText);
  } catch {
    // JSON.parse can include model-generated text in its error message.
    throw new Error("OpenRouter response content is not valid JSON");
  }
}

export interface OpenRouterScoringProviderAdapterOptions {
  readonly apiKey: string;
  readonly model: string;
  readonly baseUrl: string;
  readonly fetcher?: Fetcher;
}

@injectable()
export class OpenRouterScoringProviderAdapter implements ScoringProviderPort {
  constructor(
    @inject(TYPES.OpenRouterScoringProviderAdapterOptions)
    private readonly options: OpenRouterScoringProviderAdapterOptions,
    @inject(TYPES.Logger) private readonly logger: Pick<Logger, "info">,
  ) {}

  async scoreBatch(cvMarkdown: string, jobs: readonly Job[], preferences?: ScoringPreferences): Promise<readonly unknown[]> {
    const controller = new AbortController();
    const timeout = new Error("OpenRouter scoring request timed out");
    let timer: ReturnType<typeof setTimeout> | undefined;
    let payload: unknown;
    try {
      payload = await Promise.race([
        new Promise<never>((_resolve, reject) => {
          // Bound headers and body together, with margin before the 120s Redis probe lease.
          timer = setTimeout(() => { reject(timeout); controller.abort(timeout); }, 100_000);
        }),
        this.fetchCompletion(cvMarkdown, jobs, preferences, controller.signal),
      ]);
    } finally {
      clearTimeout(timer);
    }
    // A provider charge can outlive a visitor's refunded attempt.
    const usage = usageSchema.safeParse(payload);
    if (usage.success) {
      this.logger.info(
        {
          generationId: usage.data.id,
          model: usage.data.model,
          costCredits: usage.data.usage.cost,
        },
        "OpenRouter scoring usage",
      );
    }

    const content = (payload as { choices?: { message?: { content?: string } }[] })
      .choices?.[0]?.message?.content;
    if (typeof content !== "string") {
      throw new Error("OpenRouter response is missing choices[0].message.content");
    }

    const parsed = extractJsonArray(content);
    if (!Array.isArray(parsed)) {
      throw new Error("OpenRouter response content is not a JSON array");
    }

    return parsed;
  }
  private async fetchCompletion(
    cvMarkdown: string, jobs: readonly Job[], preferences: ScoringPreferences | undefined, signal: AbortSignal,
  ): Promise<unknown> {
    const fetcher = this.options.fetcher ?? fetch;
    const response = await fetcher(`${this.options.baseUrl}/chat/completions`, {
      method: "POST",
      signal,
      headers: {
        Authorization: `Bearer ${this.options.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: this.options.model,
        ...(this.options.model.endsWith(":free") ? {
          provider: { max_price: { prompt: 0, completion: 0 } },
        } : {}),
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: buildUserMessage(cvMarkdown, jobs, preferences) },
        ],
      }),
    });

    if (!response.ok) {
      if (response.status === 429 || response.status === 503) {
        throw new ScoringProviderOverloadedError(response.status, response.headers?.get("retry-after") ?? null);
      }
      throw new Error(`OpenRouter scoring request failed with status ${response.status}`);
    }
    return response.json();
  }

}
