export interface TextRange {
  readonly start: number;
  readonly end: number;
}

export interface HiddenPassage {
  readonly id: number;
  readonly text: string;
  readonly ranges: readonly TextRange[];
}

export function visibleSections(markdown: string, passages: readonly HiddenPassage[]) {
  const ranges = passages.flatMap((passage) => passage.ranges).sort((a, b) => a.start - b.start);
  let start = 0;
  const sections = ranges.map((range) => {
    const section = { start, text: markdown.slice(start, range.start) };
    start = range.end;
    return section;
  });
  return [...sections, { start, text: markdown.slice(start) }];
}

export function asSourceRanges(sections: ReturnType<typeof visibleSections>, selection: TextRange): TextRange[] {
  let offset = 0;
  const ranges: TextRange[] = [];
  for (const section of sections) {
    const start = Math.max(0, selection.start - offset);
    const end = Math.min(section.text.length, selection.end - offset);
    if (start < end) ranges.push({ start: section.start + start, end: section.start + end });
    offset += section.text.length;
  }
  return ranges;
}

export function findRelatedOccurrences(markdown: string, query: string, selection: TextRange | null) {
  if (!query.trim()) return [];
  const pattern = query.trim().split(/\s+/)
    .map((part) => part.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&'))
    .join('\\s+');
  const contextLength = 40;
  return Array.from(markdown.matchAll(new RegExp(pattern, 'giu')), (match) => {
    const start = match.index;
    const end = start + match[0].length;
    const left = Math.max(0, start - contextLength);
    const right = Math.min(markdown.length, end + contextLength);
    return {
      start,
      end,
      before: (left > 0 ? '…' : '') + markdown.slice(left, start),
      text: match[0],
      after: markdown.slice(end, right) + (right < markdown.length ? '…' : '')
    };
  }).filter(({ start, end }) => !selection || end <= selection.start || start >= selection.end);
}
