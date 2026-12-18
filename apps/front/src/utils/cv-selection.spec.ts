import { describe, expect, it } from "vitest";
import { createCvSelection } from "./cv-selection.js";

type ReadResult = { kind: "ok"; preview: string } | { kind: "error"; message: string };

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: () => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = () => rej(new Error("network")); });
  return { promise, resolve, reject };
}

function fixture() {
  let chosen: { file: string; preview: string; masks: string[] } | null = { file: "A.pdf", preview: "A masqué", masks: ["adresse"] };
  const manualFilters = { remotePolicy: "Hybrid", minimumSalary: 42_000 };
  let pending = false;
  let error: string | null = null;
  let recheckNotice = false;
  const next = new Map<string, ReturnType<typeof deferred<ReadResult>>>();
  const coordinator = createCvSelection({
    validate: (file: string) => file.endsWith(".pdf") ? null : "Format refusé",
    read: file => {
      const reading = deferred<ReadResult>();
      next.set(file, reading);
      return reading.promise;
    },
    onPending: active => { pending = active; },
    onError: message => { error = message; },
    onAccept: (file, preview) => {
      recheckNotice = (chosen?.masks.length ?? 0) > 0;
      chosen = { file, preview, masks: [] };
    },
  });
  return {
    ...coordinator, next, manualFilters,
    removeAccepted() { coordinator.cancel(); chosen = null; },
    get chosen() { return chosen; }, get pending() { return pending; },
    get error() { return error; }, get recheckNotice() { return recheckNotice; },
  };
}

describe("latest CV selection", () => {
  it("only commits C when B's later failure resolves out of order", async () => {
    const state = fixture();
    const b = state.select("B.pdf");
    const c = state.select("C.pdf");
    expect(state.pending).toBe(true);
    expect(state.chosen?.file).toBe("A.pdf");
    state.next.get("C.pdf")!.resolve({ kind: "ok", preview: "Texte C" });
    expect((await c).kind).toBe("accepted");
    state.next.get("B.pdf")!.reject();
    expect((await b).kind).toBe("superseded");
    expect(state.pending).toBe(false);
    expect(state.error).toBe(null);
    expect(state.chosen).toEqual({ file: "C.pdf", preview: "Texte C", masks: [] });
    expect(state.recheckNotice).toBe(true);
  });

  it("keeps A and its masks when the newest C is unreadable, even if B succeeds", async () => {
    const state = fixture();
    const b = state.select("B.pdf");
    const c = state.select("C.pdf");
    state.next.get("B.pdf")!.resolve({ kind: "ok", preview: "Texte B" });
    expect((await b).kind).toBe("superseded");
    expect(state.pending).toBe(true);
    state.next.get("C.pdf")!.resolve({ kind: "error", message: "PDF illisible" });
    expect((await c).kind).toBe("rejected");
    expect(state.pending).toBe(false);
    expect(state.error).toBe("PDF illisible");
    expect(state.chosen).toEqual({ file: "A.pdf", preview: "A masqué", masks: ["adresse"] });
  });

  it("makes a format failure supersede prior reads synchronously", async () => {
    const state = fixture();
    const b = state.select("B.pdf");
    expect((await state.select("C.txt")).kind).toBe("rejected");
    state.next.get("B.pdf")!.resolve({ kind: "ok", preview: "Texte B" });
    expect((await b).kind).toBe("superseded");
    expect(state.error).toBe("Format refusé");
    expect(state.chosen?.file).toBe("A.pdf");
  });

  it("invalidates the pending candidate on removal", async () => {
    const state = fixture();
    const b = state.select("B.pdf");
    state.removeAccepted();
    state.next.get("B.pdf")!.resolve({ kind: "ok", preview: "Texte B" });
    expect((await b).kind).toBe("superseded");
    expect(state.pending).toBe(false);
    expect(state.error).toBe(null);
    expect(state.chosen).toBe(null);
    expect(state.manualFilters).toEqual({ remotePolicy: "Hybrid", minimumSalary: 42_000 });
  });
});
