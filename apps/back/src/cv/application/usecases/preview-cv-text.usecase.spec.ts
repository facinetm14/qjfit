import type {
  CvFile,
  CvTextExtractorPort,
} from "@cv/application/ports/cv-text-extractor.port.js";
import { CV_MAX_FILE_SIZE_BYTES } from "@cv/domain/cv-upload.entity.js";
import { PreviewCvTextUseCase } from "./preview-cv-text.usecase.js";

class FakeCvTextExtractor implements CvTextExtractorPort {
  calls: CvFile[] = [];

  constructor(private readonly text: string) {}

  async extract(file: CvFile): Promise<string> {
    this.calls.push(file);
    return this.text;
  }
}

function pdfFile(buffer = Buffer.from("%PDF-1.4 fake cv")): CvFile {
  return { buffer, mimeType: "application/pdf" };
}

describe("PreviewCvTextUseCase", () => {
  it("returns the structured, anonymized markdown that will be sent to the provider", async () => {
    const extractor = new FakeCvTextExtractor(
      [
        "Jean Dupont",
        "jean.dupont@example.com | 06 12 34 56 78 | https://linkedin.com/in/jeandupont",
        "",
        "EXPERIENCE",
        "",
        "Backend Engineer at Acme",
      ].join("\n"),
    );
    const usecase = new PreviewCvTextUseCase(extractor);

    const result = await usecase.execute({ cvFile: pdfFile() });

    expect(result.markdown).toBe(
      ["Jean Dupont", "", "## EXPERIENCE", "", "Backend Engineer at Acme"].join(
        "\n",
      ),
    );
    expect(extractor.calls).toHaveLength(1);
  });

  it("rejects an unsupported file type before extracting it", async () => {
    const extractor = new FakeCvTextExtractor("Backend Developer");
    const usecase = new PreviewCvTextUseCase(extractor);

    await expect(
      usecase.execute({
        cvFile: { buffer: Buffer.from("x"), mimeType: "application/x-msdownload" },
      }),
    ).rejects.toThrow("application/x-msdownload");
    expect(extractor.calls).toHaveLength(0);
  });

  it("rejects an oversized file before extracting it", async () => {
    const extractor = new FakeCvTextExtractor("Backend Developer");
    const usecase = new PreviewCvTextUseCase(extractor);

    await expect(
      usecase.execute({
        cvFile: pdfFile(Buffer.alloc(CV_MAX_FILE_SIZE_BYTES + 1)),
      }),
    ).rejects.toThrow();
    expect(extractor.calls).toHaveLength(0);
  });

  it("rejects a CV with no readable text instead of returning empty markdown", async () => {
    const usecase = new PreviewCvTextUseCase(
      new FakeCvTextExtractor("   \n  "),
    );

    await expect(
      usecase.execute({ cvFile: pdfFile() }),
    ).rejects.toThrow("No readable text was found in this CV.");
  });
});
