import type { InventoryObservation } from '../discovery.ts';

export const isRecord = (v: unknown): v is Record<string, any> =>
  v !== null && typeof v === 'object' && !Array.isArray(v);
export const validRef = (v: unknown): v is string => typeof v === 'string' &&
  /^[A-Za-z0-9][A-Za-z0-9._:@/+~-]{0,255}$/.test(v) && !v.includes('://') && !v.split('/').includes('..');

export type MetadataRpc = (method: string, params: Record<string, unknown>, signal: AbortSignal) => Promise<unknown>;
export function inventory(values: unknown[], complete = true): InventoryObservation {
  const refs = [...new Set(values.filter(validRef))].slice(0, 2048);
  return { state: complete && values.every(validRef) && new Set(values).size <= 2048 ? 'complete' : 'partial',
    refs, source: 'protocol' };
}
export function inventoryError(): InventoryObservation {
  return { state: 'error', refs: [], source: 'protocol' };
}

/** Bounded, read-only pagination. Never follows an endlessly repeating cursor. */
export async function listPages(rpc: MetadataRpc, method: string, params: Record<string, unknown>,
  field: string, signal: AbortSignal): Promise<{ items: unknown[]; complete: boolean }> {
  const items: unknown[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  for (let page = 0; page < 16; page++) {
    signal.throwIfAborted();
    const response = await rpc(method, { ...params, ...(cursor === undefined ? {} : { cursor }) }, signal);
    if (!isRecord(response) || !Array.isArray(response[field])) throw new Error('invalid list response');
    const batch = response[field];
    items.push(...batch.slice(0, 2048 - items.length));
    const next = response.nextCursor;
    if (batch.length > 2048 || (items.length >= 2048 && (batch.length > 0 || next != null)))
      return { items, complete: false };
    if (next === undefined || next === null) return { items, complete: true };
    if (typeof next !== 'string' || next.length === 0 || next.length > 4096 || cursors.has(next))
      return { items, complete: false };
    cursors.add(next); cursor = next;
  }
  return { items, complete: false };
}
