import type { EntityManager } from '@mikro-orm/core';

/**
 * Who may not see a trip's Costs. The owner of a trip can hide them from chosen members
 * (`trips.cost_hidden_user_ids`, a JSON array of user ids; NULL = nobody is hidden).
 *
 * Kept as one in-process map next to the column rather than read per call, because the
 * WebSocket fan-out that has to honour it is synchronous. The map is loaded once at boot
 * for every trip that restricts anyone and rewritten on every change, so a trip that is not
 * in it has no restriction. The owner is never hidden, whatever the column says.
 */
const hiddenByTrip = new Map<number, Set<number>>();

/** Parses the stored column; anything that is not an array of ids is "nobody hidden". */
export function parseHiddenUserIds(raw: unknown): number[] {
  if (typeof raw !== 'string' || !raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return [...new Set(parsed.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  } catch {
    return [];
  }
}

/** True when this member may not see the trip's costs. Synchronous: it reads the map only. */
export function areCostsHiddenFrom(tripId: number | string, userId: number | string | undefined | null): boolean {
  if (userId == null) return false;
  return hiddenByTrip.get(Number(tripId))?.has(Number(userId)) ?? false;
}

/** The ids hidden on a trip (a copy), for the owner's settings view. */
export function hiddenUserIdsOf(tripId: number | string): number[] {
  return [...(hiddenByTrip.get(Number(tripId)) ?? [])];
}

/** Fills the map from the database. Run once at start-up. */
export async function loadCostVisibility(em: EntityManager): Promise<void> {
  let rows: Array<{ id: number; user_id: number; cost_hidden_user_ids: string | null }>;
  try {
    rows = (await em.getConnection().execute(
      'SELECT id, user_id, cost_hidden_user_ids FROM trips WHERE cost_hidden_user_ids IS NOT NULL',
    )) as typeof rows;
  } catch (err) {
    // A database that has no trips table yet (an app booted before its migrations ran) has no
    // trips, so nobody is hidden. Any other failure is not swallowed: starting with an empty
    // map would show hidden costs to the members they were hidden from.
    if (!/no such table/i.test(String((err as Error)?.message ?? err))) throw err;
    hiddenByTrip.clear();
    return;
  }
  hiddenByTrip.clear();
  for (const row of rows) {
    const ids = parseHiddenUserIds(row.cost_hidden_user_ids).filter((id) => id !== row.user_id);
    if (ids.length) hiddenByTrip.set(row.id, new Set(ids));
  }
}

/**
 * Stores the hidden members of a trip and updates the map. The owner is dropped from the
 * list. Returns the ids actually stored. The caller has already checked that the acting
 * user owns the trip and that every id is a member of it.
 */
export async function storeHiddenUserIds(
  em: EntityManager,
  tripId: number,
  ownerId: number,
  userIds: number[],
): Promise<number[]> {
  const ids = [...new Set(userIds)].filter((id) => Number.isInteger(id) && id > 0 && id !== ownerId);
  await em.getConnection().execute('UPDATE trips SET cost_hidden_user_ids = ? WHERE id = ?', [
    ids.length ? JSON.stringify(ids) : null,
    tripId,
  ]);
  if (ids.length) hiddenByTrip.set(tripId, new Set(ids));
  else hiddenByTrip.delete(tripId);
  return ids;
}

/** Test seam: forget everything. */
export function resetCostVisibility(): void {
  hiddenByTrip.clear();
}

/**
 * A booking mirrors the price of its expense into `metadata.price` / `metadata.priceCurrency`.
 * That is a cost too, so it goes with the Costs for a hidden member. Works on a row whose
 * `metadata` is the stored JSON string or an object; anything else comes back untouched.
 */
export function scrubReservationPrice<T>(row: T): T {
  if (!row || typeof row !== 'object') return row;
  const meta = (row as { metadata?: unknown }).metadata;
  if (meta == null) return row;
  const object = typeof meta === 'string' ? safeJsonObject(meta) : meta;
  if (!object || typeof object !== 'object' || Array.isArray(object)) return row;
  const { price: _price, priceCurrency: _priceCurrency, ...rest } = object as Record<string, unknown>;
  if (!('price' in (object as object)) && !('priceCurrency' in (object as object))) return row;
  return { ...row, metadata: typeof meta === 'string' ? JSON.stringify(rest) : rest };
}

/** The bookings of a list, scrubbed when the viewer is hidden from costs, else the same array. */
export function scrubReservationPrices<T>(tripId: number | string, viewerId: number | undefined | null, rows: T[]): T[] {
  return areCostsHiddenFrom(tripId, viewerId) ? rows.map((r) => scrubReservationPrice(r)) : rows;
}

/** The same for a realtime payload that carries one booking or several. */
export function scrubReservationPayload(payload: Record<string, unknown>): Record<string, unknown> {
  const out = { ...payload };
  if (out.reservation) out.reservation = scrubReservationPrice(out.reservation);
  if (Array.isArray(out.reservations)) out.reservations = out.reservations.map((r) => scrubReservationPrice(r));
  return out;
}

function safeJsonObject(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
