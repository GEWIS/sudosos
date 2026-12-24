import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import {
  getAllAuditLogEntriesQueryKey,
  getAllProductsQueryKey,
  getSingleProductCategoryQueryKey,
  getSingleVatGroupQueryKey,
} from '../generated/@tanstack/react-query.gen';
import { createSudososQueryClient } from '../query-client';
import { allVatGroupsOptions, createVatGroupOptions, updateVatGroupOptions } from './vat-groups';

const CURRENT = { id: 4, name: 'Low 9%', percentage: 9, hidden: true, deleted: false };

let calls: { method: string; path: string; body: unknown }[];

beforeEach(() => {
  configureApiClient({ baseUrl: 'http://api.test' });
  calls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: Request) => {
      const text = await input.clone().text();
      calls.push({
        method: input.method,
        path: new URL(input.url).pathname,
        body: text ? JSON.parse(text) : undefined,
      });
      return Response.json(CURRENT);
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

function seededClient() {
  const client = createSudososQueryClient();
  const affected = [
    allVatGroupsOptions().queryKey,
    getSingleVatGroupQueryKey({ path: { id: 4 } }),
    getAllProductsQueryKey({ query: { vatGroupId: 4 } }),
    getAllAuditLogEntriesQueryKey({ query: { entityType: ['VatGroup'] } }),
  ];
  const unaffected = getSingleProductCategoryQueryKey({ path: { id: 1 } });
  for (const key of [...affected, unaffected]) client.setQueryData(key as never, {} as never);
  const isInvalidated = (key: readonly unknown[]) => client.getQueryState(key)?.isInvalidated;
  return {
    client,
    affected: () => affected.map(isInvalidated),
    unaffected: () => isInvalidated(unaffected),
  };
}

describe('VAT group changes', () => {
  it('sends the current values of the fields that do not change', async () => {
    const { client, affected, unaffected } = seededClient();
    await client.getMutationCache().build(client, updateVatGroupOptions(client)).execute({ id: 4, patch: { deleted: true } });
    expect(calls).toEqual([
      { method: 'GET', path: '/vat-groups/4', body: undefined },
      { method: 'PUT', path: '/vat-groups/4', body: { name: 'Low 9%', hidden: true, deleted: true } },
    ]);
    expect(affected()).toEqual([true, true, true, true]);
    expect(unaffected()).toBe(false);
  });

  it('refreshes groups, products and the audit log after a create', async () => {
    const { client, affected } = seededClient();
    const body = { name: 'Low 9%', percentage: 9, hidden: false, deleted: false };
    await client.getMutationCache().build(client, createVatGroupOptions(client)).execute({ body });
    expect(calls).toEqual([{ method: 'POST', path: '/vat-groups', body }]);
    expect(affected()).toEqual([true, true, true, true]);
  });
});
