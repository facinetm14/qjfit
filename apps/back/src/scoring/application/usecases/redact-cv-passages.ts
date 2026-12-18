interface Passage {
  readonly start: number;
  readonly end: number;
}

// Three consecutive words catch copied prose while allowing short skill labels
// such as "Machine Learning" to appear in both the CV and the saved results.
function* passages(text: string): Iterable<Passage> {
  let first: RegExpMatchArray | undefined;
  let second: RegExpMatchArray | undefined;
  for (const word of text.matchAll(/[\p{L}\p{M}\p{N}]+/gu)) {
    if (first?.index !== undefined && word.index !== undefined) {
      yield { start: first.index, end: word.index + word[0].length };
    }
    first = second;
    second = word;
  }
}

export function buildCvPassageRedactor(
  cvMarkdown: string,
  declaredExcerpts: ReadonlySet<string>,
): (text: string) => string {
  const cvPassages = new Set<string>();
  for (const { start, end } of passages(cvMarkdown)) {
    cvPassages.add(cvMarkdown.slice(start, end));
  }

  return (text) => {
    const matches = [...passages(text)].filter(({ start, end }) =>
      cvPassages.has(text.slice(start, end)),
    );
    // A curly single quote inside a word is an apostrophe.
    for (const quote of text.matchAll(/«[^»]+»|“[^”]+”|"[^"]+"|‘[^‘]+?’(?![\p{L}\p{M}\p{N}])/gu)) {
      const interior = quote[0].slice(1, -1);
      const excerpt = interior.trim();
      if (quote.index !== undefined && excerpt && cvMarkdown.includes(excerpt)) {
        const start = quote.index + 1 + interior.indexOf(excerpt);
        matches.push({ start, end: start + excerpt.length });
      }
    }
    for (const excerpt of declaredExcerpts) {
      let start = text.indexOf(excerpt);
      while (start !== -1) {
        matches.push({ start, end: start + excerpt.length });
        start = text.indexOf(excerpt, start + 1);
      }
    }

    let redacted = "";
    let cursor = 0;
    for (const { start, end } of matches.sort((a, b) => a.start - b.start)) {
      if (start >= cursor) redacted += text.slice(cursor, start) + "…";
      cursor = Math.max(cursor, end);
    }
    return redacted + text.slice(cursor);
  };
}
