import type { RoleExperience } from "@cv/domain/documented-role-experience.js";

export interface ExperienceAssessment {
  readonly requirementFit: "meets-minimum" | "below-minimum" | "cv-experience-unconfirmed" | "offer-level-unspecified";
  readonly adjacentBonus: number;
  /** Apply issue #48's knockout cap afterwards, not inside this use case. */
  readonly scoreBeforeRequirementCap: number;
}

/** minimumMonths comes from an explicit minimum in the offer, never a keyword or source code. */
export function assessExperience(
  experience: RoleExperience,
  minimumMonths: number | null,
  professionalBaseScore: number,
  proposedAdjacentBonus: number,
): ExperienceAssessment {
  const requirementFit = minimumMonths === null || !Number.isFinite(minimumMonths) || minimumMonths < 0
    ? "offer-level-unspecified"
    : minimumMonths === 0 || (experience.directMonths !== null && experience.directMonths >= minimumMonths)
      ? "meets-minimum"
      : experience.directMonths === null ? "cv-experience-unconfirmed" : "below-minimum";
  const adjacentBonus = experience.adjacentMonths !== null && Number.isFinite(proposedAdjacentBonus)
    ? Math.max(0, Math.min(3, Math.trunc(proposedAdjacentBonus)))
    : 0;
  return {
    requirementFit,
    adjacentBonus,
    scoreBeforeRequirementCap: Number.isFinite(professionalBaseScore)
      ? Math.min(100, Math.max(0, professionalBaseScore) + adjacentBonus)
      : adjacentBonus,
  };
}

export const OFFER_LEVEL_UNSPECIFIED = "niveau d’expérience non précisé";
