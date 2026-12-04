import { inject, injectable } from "inversify";
import type {
  CvFile,
  CvTextExtractorPort,
} from "@cv/application/ports/cv-text-extractor.port.js";
import { buildAnonymizedMarkdownCv } from "@cv/domain/convert-cv-to-markdown.js";
import { extractCvContext } from "@cv/domain/extract-cv-context.js";
import { validateCvUpload } from "@cv/domain/validate-cv-upload.js";
import { EmptyCvTextError } from "@cv/domain/errors/empty-cv-text.error.js";
import { PORT_TYPES } from "@shared/application/tokens.js";

export interface PreviewCvTextInput {
  readonly cvFile: CvFile;
}

export interface PreviewCvTextOutput {
  readonly markdown: string;
  readonly targetRole: string | null;
}

/**
 * Builds the exact markdown sent to the scoring provider, for the visitor to
 * inspect before running a match. Deliberately does not touch the rate limiter:
 * previewing is not an analysis and must never consume a daily attempt.
 */
@injectable()
export class PreviewCvTextUseCase {
  constructor(
    @inject(PORT_TYPES.CvTextExtractor)
    private readonly cvTextExtractor: CvTextExtractorPort,
  ) {}

  async execute(input: PreviewCvTextInput): Promise<PreviewCvTextOutput> {
    validateCvUpload({
      mimeType: input.cvFile.mimeType,
      sizeBytes: input.cvFile.buffer.length,
    });

    const text = await this.cvTextExtractor.extract(input.cvFile);
    const markdown = buildAnonymizedMarkdownCv(text);
    if (!markdown.trim()) {
      throw new EmptyCvTextError();
    }
    return { markdown, targetRole: extractCvContext(markdown).targetRole };
  }
}
