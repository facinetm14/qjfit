// Read only explicit minima from the posting, not title seniority words or
// provider-specific range codes. Conflicting alternatives require review.
const QUALIFIED = "[\\t ]*(?:de[\\t ]+|d['’][\\t ]*|of[\\t ]+)?exp[ée]rience";
const MEASURE = "(\\d{1,2})[\\t ]*(ans?|ann[ée]es?|years?|mois|months?)";
const MINIMUMS = [
  new RegExp("(?:^|[^\\p{L}\\p{N}-])(?:au moins|minimum(?: de)?|at least|minimum of|no less than)[\\t ]+" + MEASURE + QUALIFIED, "giu"),
  new RegExp("(?:^|[^\\p{L}\\p{N}-])" + MEASURE + QUALIFIED + "[\\t ]+(?:au minimum|minimum|min\\.)", "giu"),
  new RegExp("(?:^|[^\\p{L}\\p{N}-])(?:exp[ée]rience(?: professionnelle)?[\\t ]+)?(\\d{1,2})\\+[\\t ]*(ans?|ann[ée]es?|years?|mois|months?)" + QUALIFIED, "giu"),
  new RegExp("(?:^|[^\\p{L}\\p{N}-])" + MEASURE + "[\\t ]+(?:au minimum|minimum)[\\t ]+(?:d['’]|of[\\t ]+)?exp[ée]rience", "giu"),
];

const AMBIGUOUS = /\b(?:ou|or|selon|depending|unless|sauf|à défaut|équivalent|equivalent|souhait(?:é|ée)|preferred|not required|non obligatoire)\b/iu;

export function explicitJobMinimumExperienceMonths(description: string): number | null {
  const values = new Set<number>();
  const sentences = description.split(/\r\n?|\n|(?<=[.!?])\s+/u);
  for (const [index, sentence] of sentences.entries()) {
    const continuation = (sentences[index + 1] ?? "").trim().replace(/^[-*•]\s+/u, "");
    if (AMBIGUOUS.test(sentence) || /^(?:ou|or|à défaut|sauf|unless|alternatively)(?!\p{L})/iu.test(continuation)) continue;
    for (const pattern of MINIMUMS) {
      for (const match of sentence.matchAll(pattern)) {
        const amount = Number(match[1]);
        const unit = (match[2] ?? "").toLowerCase();
        if (Number.isFinite(amount)) values.add(amount * (/^(?:moi|month)/u.test(unit) ? 1 : 12));
      }
    }
  }
  return values.size === 1 ? ([...values][0] ?? null) : null;
}
