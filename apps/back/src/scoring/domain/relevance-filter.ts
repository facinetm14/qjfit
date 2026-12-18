import { evidenceFamilyForTarget, hasSpecializedDuty, positiveDutySpans, statesOnlyShortRequirements } from "@jobs/domain/specialized-job-duty.js";
import type { CvContext } from "@cv/domain/cv-context.entity.js";
import type { Job } from "@jobs/domain/job.entity.js";
import { extractJobDescriptionEvidence } from "@jobs/domain/job-description-evidence.js";
import { extractDepartmentCode, resolveRegion } from "@shared/domain/french-region.js";
import { isRecruitmentRole, matchesRoleEvidence, withoutRecruitmentDuty } from "./job-role-evidence.js";

// Weights only rank jobs that already cleared the hard gates below — they
// never decide whether a job is relevant at all, only how relevant.
const TECH_STACK_WEIGHT = 1;
const STRONG_ROLE_MATCH_WEIGHT = 4;
const ROLE_FAMILY_MATCH_WEIGHT = 2;
const LOCATION_MATCH_WEIGHT = 2;
const CONTRACT_TYPE_MATCH_WEIGHT = 1;

// A CV's location can be a real place ("Paris") or a remote-work preference
// ("Remote"/"Télétravail") — the latter can never literally appear in a
// job's `location` field (a physical address), so gating on it would reject
// the entire pool.
const REMOTE_LOCATION_VALUES = new Set(["remote", "télétravail", "teletravail"]);

/**
 * What the role gate needs from an embedding provider — a narrow,
 * domain-owned shape rather than an import of
 * scoring/application/ports/embedding-provider.port.ts, so this file stays
 * free of dependencies on outer layers (see AGENTS.md rule 13). The real
 * `EmbeddingProviderPort` satisfies this structurally; the application layer
 * is what wires a concrete adapter through at the call site.
 */
export interface RoleSimilarityProvider {
  embed(text: string): Promise<readonly number[]>;
}

function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
  let dot = 0;
  const length = Math.min(a.length, b.length);
  for (let i = 0; i < length; i += 1) {
    dot += (a[i] ?? 0) * (b[i] ?? 0);
  }
  return dot;
}

function countTechStackOverlap(cvContext: CvContext, text: string): number {
  const description = text.toLowerCase();
  return cvContext.techStack.filter((tech) =>
    description.includes(tech.toLowerCase()),
  ).length;
}

type RoleMatchTier = "strong" | "family" | "none";

async function classifyTitleMatch(
  targetRole: string,
  title: string,
  embeddingProvider: RoleSimilarityProvider,
  similarityThreshold: number,
): Promise<RoleMatchTier> {
  if (title.toLowerCase().includes(targetRole.toLowerCase())) {
    return "strong";
  }

  const [targetRoleEmbedding, titleEmbedding] = await Promise.all([
    embeddingProvider.embed(targetRole),
    embeddingProvider.embed(title),
  ]);
  return cosineSimilarity(targetRoleEmbedding, titleEmbedding) >= similarityThreshold ? "family" : "none";
}

// Region-aware containment: a literal substring match still covers today's
// city-level case (a job's "XX - City" location already contains the city
// name), and additionally resolves the job's department code to its region
// so a CV stating regional mobility (e.g. "Île-de-France") matches any job
// in that region, not just one whose location string repeats it verbatim
// (which France Travail's connector format never does). If the CV's stated
// location doesn't resolve against either table, this degrades to the
// plain substring check — the same behavior as before this resolution
// existed — rather than rejecting the job outright.
function hasLocationOverlap(cvContext: CvContext, job: Job): boolean {
  if (!cvContext.location) {
    return false;
  }
  if (job.remotePolicy === "Full" &&
    /\b(?:depuis|dans|partout en) (?:toute la France|France)|\bFrance entière\b/iu.test(job.description)) {
    return true;
  }
  const cvLocation = cvContext.location.toLowerCase();
  if (job.location.toLowerCase().includes(cvLocation)) {
    return true;
  }

  const departmentCode = extractDepartmentCode(job.location);
  const jobRegion = departmentCode ? resolveRegion(departmentCode) : null;
  return jobRegion !== null && jobRegion.toLowerCase() === cvLocation;
}

function statesPhysicalLocation(cvContext: CvContext): boolean {
  return !!cvContext.location && !REMOTE_LOCATION_VALUES.has(cvContext.location.toLowerCase());
}

// Hard gate mirroring the role gate above, but only for an actual city/
// region preference — see REMOTE_LOCATION_VALUES for why a remote
// preference is exempted instead of gated on.
function passesLocationGate(cvContext: CvContext, job: Job): boolean {
  if (!statesPhysicalLocation(cvContext)) {
    return true;
  }
  return hasLocationOverlap(cvContext, job);
}

function hasContractTypeOverlap(cvContext: CvContext, job: Job): boolean {
  if (cvContext.contractTypes.length === 0) {
    return false;
  }
  return cvContext.contractTypes.includes(job.contractType);
}

/**
 * The pre-filter bounds scoring cost using local title, duty and attribute
 * evidence (PRD §3.4 step 1). The stub embedding provider compares title
 * spellings through character trigrams.
 *
 * Role and (physical) location are hard gates: a stated preference that
 * doesn't match zeroes the score outright, regardless of any other
 * overlap. Contract type is intentionally NOT a gate — every job currently
 * has contractType "Other" (the France Travail connector doesn't map a
 * real contract type yet), so gating on it would zero out the entire pool
 * for any CV that states one. It stays a bonus-only signal until that's
 * fixed, and until then never actually fires.
 */
export async function computeRelevanceScore(
  cvContext: CvContext,
  job: Job,
  embeddingProvider: RoleSimilarityProvider,
  roleSimilarityThreshold: number,
): Promise<number> {
  const family = cvContext.targetRole ? evidenceFamilyForTarget(cvContext.targetRole) : null;
  const descriptionEvidence = extractJobDescriptionEvidence(job.description, family ?? undefined);
  if (descriptionEvidence.length === 0) {
    return 0;
  }

  if (!passesLocationGate(cvContext, job)) {
    return 0;
  }

  const { targetRole, techStack } = cvContext;
  const targetsRecruitment = targetRole !== null && isRecruitmentRole(targetRole);
  const relevantEvidence = targetsRecruitment
    ? descriptionEvidence
    : descriptionEvidence.map((clause) => ({ ...clause, text: withoutRecruitmentDuty(clause.text) }));
  const stackOverlap = countTechStackOverlap(cvContext, relevantEvidence.map(({ text }) => text).join("\n"));
  let score = stackOverlap * TECH_STACK_WEIGHT;

  if (targetRole) {
    const roleEvidence = relevantEvidence.filter(({ text }) => text && matchesRoleEvidence(targetRole, techStack, text));
    const involvesRecruitment = isRecruitmentRole(job.title) ||
      relevantEvidence.some(({ text }, index) => text !== descriptionEvidence[index]?.text);
    const specialtyDuty = family !== null && relevantEvidence.some(({ kind, text }) =>
      kind === "duty" && hasSpecializedDuty(text, family)
    );
    if (!targetsRecruitment && involvesRecruitment && !(family === "backend" && specialtyDuty) && !roleEvidence.some(({ kind }) => kind === "duty")) {
      return 0;
    }
    const groundedAdjacentDuty = stackOverlap > 0 && roleEvidence.some(({ kind, text }) =>
      kind === "duty" && positiveDutySpans(text).some(span => matchesRoleEvidence(targetRole, techStack, span))
    );
    // These role families have dedicated mission checks: a job title that
    // merely repeats them must not admit payroll, video or sales duties.
    if (family !== null && family !== "backend" && !specialtyDuty && !groundedAdjacentDuty) return 0;

    const titleMatch = await classifyTitleMatch(targetRole, job.title, embeddingProvider, roleSimilarityThreshold);
    // A requirement-only posting with the exact title remains qualified for
    // scoring, but requirements cannot override an unrelated real duty.
    const backendRequirementsOnly = job.title.trim().toLowerCase() === targetRole.trim().toLowerCase() &&
      statesOnlyShortRequirements(job.description);
    if (family === "backend" && !specialtyDuty && !backendRequirementsOnly) return 0;
    if (titleMatch === "strong") {
      score += STRONG_ROLE_MATCH_WEIGHT;
    } else if (titleMatch === "family" || specialtyDuty || (roleEvidence.length > 0 && stackOverlap > 0)) {
      score += ROLE_FAMILY_MATCH_WEIGHT;
    } else {
      return 0;
    }
  }

  if (hasLocationOverlap(cvContext, job)) {
    score += LOCATION_MATCH_WEIGHT;
  }

  if (hasContractTypeOverlap(cvContext, job)) {
    score += CONTRACT_TYPE_MATCH_WEIGHT;
  }

  return score;
}

export interface RelevantJob {
  readonly job: Job;
  readonly relevanceScore: number;
}

// Carries each job's relevanceScore forward instead of collapsing it to a
// pass/fail — the recency tiebreak (step 2) needs it to rank a job matching
// on several signals above one matching on a single generic one (e.g. just
// "Paris"), which a flat >0 filter can't distinguish between.
export async function filterRelevantJobs(
  cvContext: CvContext,
  jobs: readonly Job[],
  embeddingProvider: RoleSimilarityProvider,
  roleSimilarityThreshold: number,
): Promise<readonly RelevantJob[]> {
  const entries = await Promise.all(
    jobs.map(async (job) => ({
      job,
      relevanceScore: await computeRelevanceScore(
        cvContext,
        job,
        embeddingProvider,
        roleSimilarityThreshold,
      ),
    })),
  );
  return entries.filter((entry) => entry.relevanceScore > 0);
}
