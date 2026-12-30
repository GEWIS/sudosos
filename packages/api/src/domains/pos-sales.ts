import {
  hashKey,
  keepPreviousData,
  skipToken,
  useQuery,
  useQueryClient,
  type Query,
  type QueryClient,
  type QueryKey,
} from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  getBalanceId,
  getIndividualUser,
  getRecentlyChargedUsers,
  getTransactions,
  getUsersTransactions,
  searchUsers,
} from '../generated/sdk.gen';
import type {
  BalanceResponse,
  PaginatedBaseTransactionResponse,
  PointOfSaleAssociateUsersResponse,
  TransactionResponse,
  UserResponse,
  UserSearchResponse,
} from '../generated/types.gen';
import { unwrap, type ApiError, type SdkResult } from '../http';
import type { LiveRoomState } from '../live/live-client';
import { useLiveRoom } from '../live/live-provider';
import { withAnswerLimit } from './answer-limit';
import { pointOfSaleAssociatesOptions } from './points-of-sale';
import {
  applySaleEvent,
  mergeLoadedSales,
  posSaleOf,
  saleEventForBuyer,
  withLatestSales,
  type PosSale,
  type SaleEvent,
  type SalesList,
} from './pos-sales.pure';
import { asPerson, CARD_PREFIX, tillUserKey, type TillPerson } from './till-user';

const SALES_COUNT = 50;
const RELOAD_INTERVAL_MS = 10_000;
const TYPING_PAUSE_MS = 150;
const SEARCH_ANSWER_LIMIT_MS = 5_000;

interface LoadedSales extends SalesList {
  room: LiveRoomState;
}

const NOTHING: SalesList = { sales: [], gone: {} };

const arrivedSinceRequest = new WeakMap<Query<LoadedSales>, SalesList>();

const alwaysLoad = { staleTime: 0, gcTime: 0, networkMode: 'always' } as const;
const salesListDefaults = { ...alwaysLoad, retry: false, structuralSharing: false } as const;

const posSalesKey = (posId: number) => ['pos-sales', posId] as const;
const buyerSalesKey = (posId: number, buyerId: number) => ['buyer-sales', posId, buyerId] as const;
const ownSalesKey = (userId: number) => [...tillUserKey(userId), 'sales'] as const;

function followSale(
  client: QueryClient,
  queryKey: QueryKey,
  event: SaleEvent,
  countsAsUpdate: boolean,
): void {
  const query = client.getQueryCache().find<LoadedSales>({ queryKey });
  if (!query) return;
  arrivedSinceRequest.set(query, applySaleEvent(arrivedSinceRequest.get(query) ?? NOTHING, event));
  client.setQueryData<LoadedSales>(
    queryKey,
    (data) => data && { ...data, ...applySaleEvent(data, event) },
    { updatedAt: countsAsUpdate ? Date.now() : query.state.dataUpdatedAt },
  );
}

async function loadSales(
  client: QueryClient,
  queryKey: QueryKey,
  request: () => Promise<SdkResult<PaginatedBaseTransactionResponse>>,
): Promise<SalesList> {
  const query = client.getQueryCache().find<LoadedSales>({ queryKey });
  if (query) {
    const gone = arrivedSinceRequest.get(query)?.gone ?? {};
    arrivedSinceRequest.set(query, { sales: [], gone });
  }
  const { records } = await unwrap(request());
  const arrived = (query && arrivedSinceRequest.get(query)) ?? NOTHING;
  return mergeLoadedSales(arrived, records.map(posSaleOf));
}

function useSalesList({
  posId,
  queryKey,
  request,
  enabled = true,
  eventFor = (event) => event,
}: {
  posId: number;
  queryKey: QueryKey;
  request: (signal: AbortSignal) => Promise<SdkResult<PaginatedBaseTransactionResponse>>;
  enabled?: boolean;
  eventFor?: (event: SaleEvent) => SaleEvent;
}) {
  const client = useQueryClient();
  const onEvent = (event: SaleEvent) => followSale(client, queryKey, eventFor(event), live);
  const onSaved = (transaction: TransactionResponse) =>
    onEvent({ type: 'saved', sale: posSaleOf(transaction) });
  const room = useLiveRoom(enabled ? `pos:${posId}:transactions` : null, {
    'transaction:created': onSaved,
    'transaction:updated': onSaved,
    'transaction:deleted': ({ id, version }) => onEvent({ type: 'deleted', id, version }),
  });

  const { data, dataUpdatedAt, errorUpdatedAt, refetch } = useQuery<LoadedSales, ApiError>({
    ...salesListDefaults,
    queryKey,
    queryFn: async ({ signal }) => ({
      ...(await loadSales(client, queryKey, () => request(signal))),
      room,
    }),
    enabled: false,
  });

  const live = room.status === 'live' && data?.room === room;
  const joining = room.status === 'joining';
  const waiting = joining && data === undefined;
  const queryHash = hashKey(queryKey);

  useEffect(() => {
    if (!enabled || live || waiting) return;
    const load = () => {
      void client.cancelQueries({ predicate: (query) => query.queryHash === queryHash });
      void refetch();
    };
    if (!joining) load();
    const timer = setInterval(load, RELOAD_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [client, enabled, joining, live, queryHash, refetch, room, waiting]);

  return {
    sales: data?.sales,
    failed: errorUpdatedAt > dataUpdatedAt,
    live,
    updatedAt: dataUpdatedAt,
  };
}

export function usePosSales(posId: number): {
  sales: PosSale[] | undefined;
  failed: boolean;
  live: boolean;
  updatedAt: number;
  add: (sale: PosSale) => void;
} {
  const client = useQueryClient();
  const list = useSalesList({
    posId,
    queryKey: posSalesKey(posId),
    request: (signal) =>
      getTransactions({
        path: { id: posId },
        query: { take: SALES_COUNT, includeProducts: true },
        signal,
      }),
  });
  const add = useCallback(
    (sale: PosSale) => {
      const { id } = sale.buyer;
      for (const key of [posSalesKey(posId), buyerSalesKey(posId, id), ownSalesKey(id)]) {
        followSale(client, key, { type: 'saved', sale }, false);
      }
    },
    [client, posId],
  );
  return { ...list, add };
}

export function useBuyerSales({
  posId,
  buyerId,
  person,
}: {
  posId: number;
  buyerId: number | null;
  person: TillPerson | null;
}): { sales: PosSale[] | undefined; failed: boolean } {
  const id = buyerId ?? 0;
  const query = { fromId: id, take: SALES_COUNT, includeProducts: true };
  const { sales, failed } = useSalesList({
    posId,
    queryKey: person ? ownSalesKey(id) : buyerSalesKey(posId, id),
    request: (signal) =>
      person
        ? getUsersTransactions({
            path: { id },
            query,
            headers: { Authorization: `Bearer ${person.token}` },
            signal,
          })
        : getTransactions({ path: { id: posId }, query, signal }),
    enabled: buyerId !== null && (person === null || person.user.id === buyerId),
    eventFor: (event) => saleEventForBuyer(event, id),
  });
  return { sales, failed };
}

interface FoundBuyers {
  searched: string;
  rows: UserSearchResponse[];
}

function useTextAfterTyping(typed: string): string {
  const [text, setText] = useState(typed);
  useEffect(() => {
    if (typed === text) return;
    const timer = setTimeout(() => setText(typed), TYPING_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [typed, text]);
  return text;
}

function holdsCard(text: string): boolean {
  return text.toLowerCase().includes(CARD_PREFIX);
}

export function useBuyerSearch(
  posId: number,
  search: string,
): {
  buyers: UserSearchResponse[] | undefined;
  searched: string | undefined;
  failed: boolean;
  reload: () => void;
} {
  const typed = useTextAfterTyping(search.trim());
  const text = holdsCard(typed) ? null : typed;
  const {
    data: found,
    isError: failed,
    refetch,
  } = useQuery<FoundBuyers, ApiError>({
    ...alwaysLoad,
    queryKey: ['buyer-search', posId, text],
    queryFn:
      text === null
        ? skipToken
        : async ({ signal }) => {
            const query = { pointOfSaleId: posId, search: text || undefined };
            const { records } = await withAnswerLimit(
              SEARCH_ANSWER_LIMIT_MS,
              (limited) => unwrap(searchUsers({ query, signal: limited })),
              signal,
            );
            return { searched: text, rows: records };
          },
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const { data: list } = useQuery<LoadedSales, ApiError>({
    ...salesListDefaults,
    queryKey: posSalesKey(posId),
    queryFn: skipToken,
  });
  const buyers = useMemo(
    () => (found && list ? withLatestSales(found.rows, list) : found?.rows),
    [found, list],
  );
  const reload = useCallback(() => void refetch(), [refetch]);
  if (text === null) return { buyers: [], searched: typed, failed: false, reload };
  return { buyers, searched: found?.searched, failed, reload };
}

export function useSelfServiceBuyerSearch(
  person: TillPerson | null,
  search: string,
): {
  buyers: UserSearchResponse[] | undefined;
  searched: string | undefined;
  failed: boolean;
  reload: () => void;
} {
  const typed = useTextAfterTyping(search.trim());
  const text = holdsCard(typed) ? null : typed;
  const queryKey =
    text === ''
      ? ([...tillUserKey(person?.user.id ?? 0), 'recently-charged'] as const)
      : (['buyer-search', 'self-service', text] as const);
  const {
    data: found,
    isError: failed,
    refetch,
  } = useQuery<FoundBuyers, ApiError>({
    ...alwaysLoad,
    queryKey,
    queryFn:
      text === null || person === null
        ? skipToken
        : async ({ signal }) => {
            const { records } = await withAnswerLimit(
              SEARCH_ANSWER_LIMIT_MS,
              (limited) =>
                unwrap(
                  text === ''
                    ? getRecentlyChargedUsers({ headers: asPerson(person), signal: limited })
                    : searchUsers({ query: { search: text }, signal: limited }),
                ),
              signal,
            );
            return { searched: text, rows: records };
          },
    placeholderData: keepPreviousData,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const reload = useCallback(() => void refetch(), [refetch]);
  if (text === null) return { buyers: [], searched: typed, failed: false, reload };
  if (person === null) return { buyers: undefined, searched: undefined, failed: false, reload };
  return { buyers: found?.rows, searched: found?.searched, failed, reload };
}

export function useTillBuyer(userId: number | null): {
  ofAge?: boolean;
  canGoIntoDebt?: boolean;
  balanceCents?: number;
  failed: boolean;
  reload: (onBalance?: (balanceCents: number | undefined) => void) => void;
} {
  const id = userId ?? 0;
  const enabled = userId !== null;
  const user = useQuery<UserResponse, ApiError>({
    ...alwaysLoad,
    queryKey: [...tillUserKey(id), 'buyer'],
    queryFn: ({ signal }) => unwrap(getIndividualUser({ path: { id }, signal })),
    enabled,
  });
  const balance = useQuery<BalanceResponse, ApiError>({
    ...alwaysLoad,
    queryKey: [...tillUserKey(id), 'balance'],
    queryFn: ({ signal }) => unwrap(getBalanceId({ path: { id }, signal })),
    enabled,
  });
  const { refetch: reloadUser } = user;
  const { refetch: reloadBalance } = balance;
  const reload = useCallback(
    (onBalance?: (balanceCents: number | undefined) => void) => {
      if (!enabled) return;
      void reloadUser();
      void reloadBalance().then(({ isSuccess, data }) =>
        onBalance?.(isSuccess ? data.amount.amount : undefined),
      );
    },
    [enabled, reloadUser, reloadBalance],
  );
  return {
    ofAge: user.data?.ofAge,
    canGoIntoDebt: user.data?.canGoIntoDebt,
    balanceCents: balance.data?.amount.amount,
    failed: user.isError || balance.isError,
    reload,
  };
}

export function useCashiers(posId: number): {
  associates: PointOfSaleAssociateUsersResponse | undefined;
  failed: boolean;
  reload: () => void;
} {
  const { data, isError, refetch } = useQuery(pointOfSaleAssociatesOptions(posId));
  const reload = useCallback(() => void refetch(), [refetch]);
  return { associates: data, failed: isError, reload };
}
