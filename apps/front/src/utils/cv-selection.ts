export type CvSelectionResult<FileType, Preview> =
  | { readonly kind: "accepted"; readonly file: FileType; readonly preview: Preview }
  | { readonly kind: "rejected"; readonly message: string }
  | { readonly kind: "superseded" };

type ReadResult<Preview> = { readonly kind: "ok"; readonly preview: Preview }
  | { readonly kind: "error"; readonly message: string };

export interface CvSelectionDependencies<FileType, Preview> {
  /** Return null only for one acceptable candidate file. */
  readonly validate: (file: FileType) => string | null;
  readonly read: (file: FileType) => Promise<ReadResult<Preview>>;
  readonly onPending: (pending: boolean) => void;
  readonly onError: (message: string | null) => void;
  /** Called synchronously only when the latest candidate is valid and readable. */
  readonly onAccept: (file: FileType, preview: Preview) => void;
}

/**
 * Coordinate candidate reads without touching the currently accepted CV. The
 * caller owns that CV and its masks, committing a replacement in onAccept.
 * Removal invalidates outstanding candidates; network completion cannot restore
 * a removed CV. Validation failure also supersedes any earlier candidate.
 */
export function createCvSelection<FileType, Preview>(dependencies: CvSelectionDependencies<FileType, Preview>) {
  let generation = 0;

  async function select(file: FileType): Promise<CvSelectionResult<FileType, Preview>> {
    const attempt = ++generation;
    dependencies.onPending(true);
    dependencies.onError(null);
    const invalid = dependencies.validate(file);
    if (invalid !== null) {
      dependencies.onError(invalid);
      dependencies.onPending(false);
      return { kind: "rejected", message: invalid };
    }

    let read: ReadResult<Preview>;
    try {
      read = await dependencies.read(file);
    } catch {
      read = { kind: "error", message: "Impossible de lire ce CV. Réessayez avec un autre fichier." };
    }
    if (attempt !== generation) return { kind: "superseded" };
    if (read.kind === "error") {
      dependencies.onError(read.message);
      dependencies.onPending(false);
      return { kind: "rejected", message: read.message };
    }
    dependencies.onAccept(file, read.preview);
    dependencies.onPending(false);
    return { kind: "accepted", file, preview: read.preview };
  }

  function cancel(): void {
    generation += 1;
    dependencies.onError(null);
    dependencies.onPending(false);
  }

  return { select, cancel };
}
