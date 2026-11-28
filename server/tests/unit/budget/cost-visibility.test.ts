/**
 * The owner's "hide costs from these members" setting: the in-process map every cost read
 * consults, the guard in front of the Costs routes, and the price a booking mirrors from its
 * expense. The map is what the synchronous WebSocket fan-out reads, so it is tested directly.
 */
import {
  areCostsHiddenFrom,
  hiddenUserIdsOf,
  loadCostVisibility,
  parseHiddenUserIds,
  resetCostVisibility,
  scrubReservationPayload,
  scrubReservationPrice,
  scrubReservationPrices,
  storeHiddenUserIds,
} from '../../../src/nest/budget/cost-visibility';
import { CostVisibilityGuard } from '../../../src/nest/budget/cost-visibility.guard';
import type { EntityManager } from '@mikro-orm/core';
import type { ExecutionContext } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** An EntityManager whose connection answers `execute` from a script and records the calls. */
function fakeEm(rows: unknown[] = []) {
  const execute = vi.fn(async (sql: string) => (sql.startsWith('SELECT') ? rows : []));
  return { em: { getConnection: () => ({ execute }) } as unknown as EntityManager, execute };
}

describe('cost visibility', () => {
  beforeEach(() => resetCostVisibility());

  it('hides nobody until an owner hides someone', () => {
    expect(areCostsHiddenFrom(1, 2)).toBe(false);
    expect(areCostsHiddenFrom(1, undefined)).toBe(false);
  });

  it('parses the stored column defensively', () => {
    expect(parseHiddenUserIds('[2,3,3,"4"]')).toEqual([2, 3, 4]);
    expect(parseHiddenUserIds(null)).toEqual([]);
    expect(parseHiddenUserIds('not json')).toEqual([]);
    expect(parseHiddenUserIds('{"a":1}')).toEqual([]);
    expect(parseHiddenUserIds('[0,-1,1.5,"x"]')).toEqual([]);
  });

  it('stores the hidden members, never the owner, and updates the map', async () => {
    const { em, execute } = fakeEm();
    const stored = await storeHiddenUserIds(em, 10, 1, [1, 2, 3, 3]);
    expect(stored).toEqual([2, 3]);
    expect(execute).toHaveBeenCalledWith('UPDATE trips SET cost_hidden_user_ids = ? WHERE id = ?', ['[2,3]', 10]);
    expect(areCostsHiddenFrom(10, 2)).toBe(true);
    expect(areCostsHiddenFrom('10', '3')).toBe(true);
    expect(areCostsHiddenFrom(10, 1)).toBe(false);
    expect(areCostsHiddenFrom(11, 2)).toBe(false);
    expect(hiddenUserIdsOf(10)).toEqual([2, 3]);
  });

  it('un-hiding everyone clears the column and the map', async () => {
    const { em, execute } = fakeEm();
    await storeHiddenUserIds(em, 10, 1, [2]);
    await storeHiddenUserIds(em, 10, 1, []);
    expect(execute).toHaveBeenLastCalledWith('UPDATE trips SET cost_hidden_user_ids = ? WHERE id = ?', [null, 10]);
    expect(areCostsHiddenFrom(10, 2)).toBe(false);
  });

  it('loads every restricting trip at start-up and ignores an owner in the list', async () => {
    const { em } = fakeEm([
      { id: 5, user_id: 1, cost_hidden_user_ids: '[1,2]' },
      { id: 6, user_id: 9, cost_hidden_user_ids: 'garbage' },
    ]);
    await loadCostVisibility(em);
    expect(areCostsHiddenFrom(5, 2)).toBe(true);
    expect(areCostsHiddenFrom(5, 1)).toBe(false);
    expect(hiddenUserIdsOf(6)).toEqual([]);
  });

  it('starts with nobody hidden on a database with no trips table, but fails on any other error', async () => {
    const missing = { getConnection: () => ({ execute: async () => { throw new Error('no such table: trips'); } }) } as unknown as EntityManager;
    await expect(loadCostVisibility(missing)).resolves.toBeUndefined();
    const broken = { getConnection: () => ({ execute: async () => { throw new Error('disk I/O error'); } }) } as unknown as EntityManager;
    await expect(loadCostVisibility(broken)).rejects.toThrow('disk I/O error');
  });

  describe('CostVisibilityGuard', () => {
    const context = (tripId: string, userId: number) =>
      ({
        switchToHttp: () => ({ getRequest: () => ({ params: { tripId }, user: { id: userId } }) }),
      }) as unknown as ExecutionContext;

    it('refuses a hidden member with the same 403 a missing permission gives', async () => {
      await storeHiddenUserIds(fakeEm().em, 10, 1, [2]);
      const guard = new CostVisibilityGuard();
      expect(() => guard.canActivate(context('10', 2))).toThrowError(
        expect.objectContaining({ status: 403, response: { error: 'No permission' } }),
      );
      expect(guard.canActivate(context('10', 3))).toBe(true);
      expect(guard.canActivate(context('10', 1))).toBe(true);
      expect(guard.canActivate(context('11', 2))).toBe(true);
    });
  });

  describe("a booking's mirrored price", () => {
    const stored = (price: unknown) => ({ id: 1, title: 'Hotel', metadata: JSON.stringify({ price, priceCurrency: 'EUR', room: '12' }) });

    it('is removed from a JSON-string metadata, keeping the rest', () => {
      const out = scrubReservationPrice(stored(120));
      expect(JSON.parse(out.metadata)).toEqual({ room: '12' });
      expect(out.title).toBe('Hotel');
    });

    it('is removed from an object metadata without mutating the original', () => {
      const row = { metadata: { price: 5, priceCurrency: 'USD', seat: '3A' } };
      expect(scrubReservationPrice(row).metadata).toEqual({ seat: '3A' });
      expect(row.metadata.price).toBe(5);
    });

    it('leaves a row with no price, no metadata or bad metadata as it is', () => {
      const plain = { metadata: JSON.stringify({ room: '1' }) };
      expect(scrubReservationPrice(plain)).toBe(plain);
      const none = { metadata: null };
      expect(scrubReservationPrice(none)).toBe(none);
      const bad = { metadata: 'not json' };
      expect(scrubReservationPrice(bad)).toBe(bad);
    });

    it('is scrubbed from a list only for a hidden viewer', async () => {
      await storeHiddenUserIds(fakeEm().em, 10, 1, [2]);
      const rows = [stored(10)];
      expect(JSON.parse(scrubReservationPrices(10, 2, rows)[0].metadata)).toEqual({ room: '12' });
      expect(scrubReservationPrices(10, 1, rows)).toBe(rows);
      expect(scrubReservationPrices(10, undefined, rows)).toBe(rows);
    });

    it('is scrubbed from a realtime payload carrying one booking or several', () => {
      const one = scrubReservationPayload({ reservation: stored(1) });
      expect(JSON.parse((one.reservation as { metadata: string }).metadata)).toEqual({ room: '12' });
      const many = scrubReservationPayload({ reservations: [stored(1), stored(2)] });
      for (const r of many.reservations as Array<{ metadata: string }>) expect(JSON.parse(r.metadata)).toEqual({ room: '12' });
    });
  });
});
