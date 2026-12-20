import { DbOrder, OrderItemsSnapshot, OrderLine } from '../types';

export type OrderBucket = 'verify' | 'active' | 'completed' | 'rejected';

export interface ParsedReceiptItem {
  name: string;
  variant?: string;
  quantity: number;
  unitPrice: number | null;
  lineTotal: number | null;
}

export interface ParsedReceiptData {
  items: ParsedReceiptItem[];
  freeItem?: string;
  unavailable: boolean;
}

export interface PrintJob {
  order: DbOrder;
  mode: 'kot' | 'order';
  reprintNumber: number;
  isVoid: boolean;
}

export const KOT_PRINTS_STORAGE_KEY = 'vg_kot_prints';

/**
 * Stable per-order identifier for React keys, loading sets, and print logs.
 */
export function getOrderKey(order: Pick<DbOrder, 'id' | 'order_code'>): string {
  if (order.id !== undefined && order.id !== null) {
    return String(order.id);
  }
  return String(order.order_code || '');
}

/**
 * Stable identifier for localStorage KOT print tracking.
 */
export function getKotStorageKey(order: Pick<DbOrder, 'id' | 'order_code'>): string {
  return order.order_code ? String(order.order_code) : String(order.id ?? '');
}

/**
 * Mutually exclusive, collectively exhaustive order pipeline bucket classifier.
 */
export function getOrderBucket(order: DbOrder): OrderBucket {
  const status = String(order.status || '').trim().toLowerCase();
  const paymentStatus = String(order.payment_status || 'pending').trim().toLowerCase();

  // Priority 1: Terminal completed orders
  if (status === 'completed') {
    return 'completed';
  }

  // Priority 2: Rejected orders (either order-level or payment-level rejection)
  if (status === 'rejected' || status === 'cancelled' || paymentStatus === 'rejected') {
    return 'rejected';
  }

  // Priority 3: Strictly prepaid UPI — non-terminal orders awaiting Soundbox confirmation
  if (paymentStatus !== 'confirmed') {
    return 'verify';
  }

  // Priority 4: Paid, non-terminal orders active for kitchen preparation/dispatch
  return 'active';
}

/**
 * NaN-safe timestamp parser for deterministic sorting.
 */
export function getCreatedTimestamp(order: Pick<DbOrder, 'created_at'>): number {
  if (!order.created_at) return 0;
  const parsed = Date.parse(order.created_at);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Timezone-safe YYYY-MM-DD key in Asia/Kolkata (IST) using Intl.DateTimeFormat.
 * Returns null for invalid dates so comparisons remain strictly guarded.
 */
export function getIstDateKey(input: number | string | Date | null | undefined): string | null {
  if (input === null || input === undefined || input === '') return null;
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) return null;

  try {
    const formatter = new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    const parts = formatter.formatToParts(date);
    const year = parts.find((p) => p.type === 'year')?.value;
    const month = parts.find((p) => p.type === 'month')?.value;
    const day = parts.find((p) => p.type === 'day')?.value;
    if (!year || !month || !day) return null;
    return `${year}-${month}-${day}`;
  } catch {
    return null;
  }
}

/**
 * Formats an ISO timestamp into local IST time (e.g., "06:41 PM").
 */
export function formatIstTime(dateStr?: string | null): string {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return '';
  }
}

/**
 * Formats an ISO timestamp into full IST date + time for receipts.
 */
export function formatIstDateTime(dateStr?: string | null): string {
  if (!dateStr) return '';
  const date = new Date(dateStr);
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(date);
  } catch {
    return '';
  }
}

/**
 * Client-safe relative age helper derived strictly from state-driven nowMs.
 */
export function formatRelativeAge(dateStr: string | null | undefined, nowMs: number | null): string {
  if (!dateStr || nowMs === null) return '';
  const ts = Date.parse(dateStr);
  if (Number.isNaN(ts)) return '';
  const diffMins = Math.max(0, Math.floor((nowMs - ts) / 60000));
  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  return `${Math.floor(diffHours / 24)}d ago`;
}

/**
 * Extracts a clickable Google Maps URL from raw address_notes first, or falls back to maps_link.
 */
export function extractGoogleMapsUrl(
  rawNotes?: string | null,
  mapsLink?: string | null
): string | null {
  const raw = String(rawNotes || '');
  const match = raw.match(
    /https?:\/\/(?:www\.)?(?:maps\.google\.com|google\.com\/maps|goo\.gl\/maps|maps\.app\.goo\.gl)[^\s|,)"']*/i
  );
  if (match && match[0]) {
    return match[0];
  }
  const fallback = String(mapsLink || '').trim();
  if (/^https?:\/\//i.test(fallback)) {
    return fallback;
  }
  return null;
}

/**
 * Strips System GPS Pin prefixes and raw Google Maps URLs from address_notes for clean display & printing.
 */
export function cleanAddressNotes(rawNotes?: string | null): string {
  if (!rawNotes) return '';
  let cleaned = String(rawNotes);
  cleaned = cleaned.replace(/System\s+GPS\s+Pin\s*:\s*https?:\/\/[^\s|,)"]+/gi, '');
  cleaned = cleaned.replace(
    /https?:\/\/(?:www\.)?(?:maps\.google\.com|google\.com\/maps|goo\.gl\/maps|maps\.app\.goo\.gl)[^\s|,)"]*/gi,
    ''
  );
  cleaned = cleaned
    .replace(/\s*[|•·]+\s*/g, ', ')
    .replace(/^[,\s-]+|[,\s-]+$/g, '')
    .replace(/,\s*,+/g, ',')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return cleaned;
}

/**
 * Converts SKU variant suffix (e.g. "dish-284:full") into a title-cased label ("Full").
 */
export function formatVariantFromSku(sku?: string | null): string | undefined {
  if (!sku || !sku.includes(':')) return undefined;
  const suffix = sku.split(':').slice(1).join(':').trim();
  if (!suffix || suffix.toLowerCase() === 'default') return undefined;
  return suffix
    .replace(/[_-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');
}

function normalizeSnapshotObject(raw: unknown): OrderItemsSnapshot | null {
  if (!raw) return null;
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const candidate = obj as Partial<OrderItemsSnapshot>;
  if (!Array.isArray(candidate.lines)) return null;
  return {
    lines: candidate.lines,
    subtotal: Number(candidate.subtotal) || 0,
    discount: Number(candidate.discount) || 0,
    packing_fee: Number(candidate.packing_fee) || 0,
    final_total: Number(candidate.final_total) || 0,
    free_item: typeof candidate.free_item === 'string' ? candidate.free_item.trim() : undefined,
  };
}

/**
 * Parses items from items_snapshot first, falling back to items_json ONLY when items_snapshot is missing/null/invalid.
 */
export function parseOrderItemsForPrint(order: DbOrder): ParsedReceiptData {
  try {
    const snap = normalizeSnapshotObject(order.items_snapshot);
    if (snap) {
      const items: ParsedReceiptItem[] = snap.lines.map((line: Partial<OrderLine>) => {
        const qty = Math.max(1, Math.floor(Number(line.quantity) || 1));
        const unitPrice = typeof line.unit_price === 'number' ? line.unit_price : null;
        const lineTotal =
          typeof line.line_total === 'number'
            ? line.line_total
            : unitPrice !== null
            ? unitPrice * qty
            : null;
        return {
          name: String(line.name || line.sku || 'Item').trim(),
          variant: formatVariantFromSku(line.sku),
          quantity: qty,
          unitPrice,
          lineTotal,
        };
      });
      return {
        items,
        freeItem: snap.free_item ? snap.free_item : undefined,
        unavailable: false,
      };
    }

    const rawJson = String(order.items_json || '').trim();
    if (!rawJson) {
      return { items: [], unavailable: true };
    }

    if (rawJson.startsWith('[')) {
      try {
        const parsed = JSON.parse(rawJson);
        if (!Array.isArray(parsed)) {
          return { items: [], unavailable: true };
        }
        const items: ParsedReceiptItem[] = parsed.map((entry: Record<string, unknown>) => {
          const qty = Math.max(1, Math.floor(Number(entry.qty ?? entry.quantity ?? 1) || 1));
          const unitPrice = typeof entry.price === 'number' ? entry.price : (typeof entry.unit_price === 'number' ? entry.unit_price : null);
          const lineTotal =
            typeof entry.itemTotal === 'number'
              ? entry.itemTotal
              : typeof entry.line_total === 'number'
              ? entry.line_total
              : unitPrice !== null
              ? unitPrice * qty
              : null;
          const skuStr = typeof entry.sku === 'string' ? entry.sku : undefined;
          const variantRaw = typeof entry.variant === 'string' && entry.variant.trim() ? entry.variant.trim() : formatVariantFromSku(skuStr);
          return {
            name: String(entry.name || 'Item').trim(),
            variant: variantRaw,
            quantity: qty,
            unitPrice,
            lineTotal,
          };
        });
        return { items, unavailable: false };
      } catch {
        return { items: [], unavailable: true };
      }
    }

    // Legacy / formatted text fallback (matches on-screen split(', '))
    const tokens = rawJson
      .split(', ')
      .map((s) => s.trim())
      .filter(Boolean);

    if (tokens.length === 0) {
      return { items: [], unavailable: true };
    }

    const items: ParsedReceiptItem[] = [];
    let freeItem: string | undefined;

    for (const token of tokens) {
      const freeMatch = token.match(/^\d+\s*x\s+(.+?)\s*\(\s*(?:Rs\.?|₹)\s*0\s+Free Item\s*\)$/i);
      if (freeMatch && freeMatch[1]) {
        freeItem = freeMatch[1].trim();
        continue;
      }

      const itemMatch = token.match(/^(\d+)\s*x\s+(.+?)(?:\s*\(\s*(?:Rs\.?|₹)\s*([\d,.]+)\s*\))?$/i);
      if (itemMatch) {
        const qty = Math.max(1, parseInt(itemMatch[1], 10) || 1);
        const name = itemMatch[2].trim();
        const totalNum = itemMatch[3] ? Number(itemMatch[3].replace(/,/g, '')) : NaN;
        const lineTotal = Number.isFinite(totalNum) ? totalNum : null;
        const unitPrice = lineTotal !== null ? Math.round(lineTotal / qty) : null;
        items.push({ name, quantity: qty, unitPrice, lineTotal });
      } else {
        items.push({ name: token, quantity: 1, unitPrice: null, lineTotal: null });
      }
    }

    return { items, freeItem, unavailable: false };
  } catch (err) {
    console.error('Failed to parse order items for receipt:', err);
    return { items: [], unavailable: true };
  }
}

/**
 * Reads per-order KOT print counts safely from localStorage.
 */
export function loadKotPrintCounts(): Record<string, number> {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return {};
  }
  try {
    const raw = localStorage.getItem(KOT_PRINTS_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const safeMap: Record<string, number> = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
        safeMap[key] = Math.floor(val);
      }
    }
    return safeMap;
  } catch {
    return {};
  }
}

/**
 * Persists updated per-order KOT print counts safely to localStorage.
 */
export function saveKotPrintCounts(counts: Record<string, number>): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') {
    return;
  }
  try {
    localStorage.setItem(KOT_PRINTS_STORAGE_KEY, JSON.stringify(counts));
  } catch {
    // Restricted storage (e.g. private mode / quota) must never throw
  }
}
