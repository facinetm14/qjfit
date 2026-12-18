// Session-only capability: no CV, criteria, score or personal data is saved here.
const RECEIPT_KEY = 'qjfit:pending-match';
const TTL_MS = 10 * 60 * 1000;
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export interface MatchReceipt {
  readonly id: string;
  readonly startedAt: number;
}

export function isMatchReceiptFresh(receipt: MatchReceipt): boolean {
  return Number.isFinite(receipt.startedAt)
    && receipt.startedAt <= Date.now() && Date.now() - receipt.startedAt < TTL_MS;
}

export function readMatchReceipt(): MatchReceipt | null {
  try {
    const value: unknown = JSON.parse(window.sessionStorage.getItem(RECEIPT_KEY) ?? 'null');
    if (value && typeof value === 'object' && 'id' in value && 'startedAt' in value
      && typeof value.id === 'string' && UUID_V4.test(value.id)
      && typeof value.startedAt === 'number' && isMatchReceiptFresh({ id: value.id, startedAt: value.startedAt })) {
      return { id: value.id, startedAt: value.startedAt };
    }
    writeMatchReceipt(null);
  } catch {
    // Private mode / SSR may make storage unavailable.
  }
  return null;
}

export function writeMatchReceipt(receipt: MatchReceipt | null) {
  try {
    if (!receipt) window.sessionStorage.removeItem(RECEIPT_KEY);
    else window.sessionStorage.setItem(RECEIPT_KEY, JSON.stringify({ id: receipt.id, startedAt: receipt.startedAt }));
  } catch {
    // In-memory retries remain possible even when storage is disabled.
  }
}
