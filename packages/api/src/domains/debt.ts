import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import {
  getSingleWriteOffOptions,
  pingQueryKey,
  returnAllFineHandoutEventsOptions,
  returnSingleFineHandoutEventOptions,
} from '../generated/@tanstack/react-query.gen';
import {
  calculateFines,
  createFineReport,
  createInactiveAdministrativeCostReport,
  createWriteOff,
  deleteFine,
  deleteFineHandout,
  deleteFineReport,
  deleteInactiveAdministrativeCost,
  deleteInactiveAdministrativeCostReport,
  downloadStoredFineReportPdfVersion,
  downloadStoredInactiveAdministrativeCostReportPdfVersion,
  downloadWriteOffPdf,
  getAllBalance,
  getAllInactiveAdministrativeCosts,
  getAllWriteOffs,
  getFineReport,
  getInactiveAdministrativeCostReport,
  getInactiveAdministrativeCostsEligibleUsers,
  getStoredFineReport,
  getStoredFineReportPdf,
  getStoredFineReportPdfs,
  getStoredInactiveAdministrativeCostReport,
  getStoredInactiveAdministrativeCostReportPdf,
  getStoredInactiveAdministrativeCostReportPdfs,
  handoutFines,
  handoutInactiveAdministrativeCostsUsers,
  listFineReports,
  listInactiveAdministrativeCostReports,
  notifyAboutDebt,
  notifyAboutFutureFines,
  notifyInactiveAdministrativeCostsUsers,
  returnAllFineHandoutEvents,
  updateFineReport,
  updateInactiveAdministrativeCostReport,
} from '../generated/sdk.gen';
import type {
  BalanceResponse,
  BaseFineHandoutEventResponse,
  BaseUserResponse,
  DebtorErrorResponse,
  DineroObject,
  FineHandoutEventResponse,
  FineReportPreviewResponse,
  FineReportResponse,
  InactiveAdministrativeCostErrorResponse,
  InactiveAdministrativeCostReportPreviewResponse,
  InactiveAdministrativeCostReportResponse,
  InactiveAdministrativeCostResponse,
  OpenDepositsErrorResponse,
  PdfVersionResponse,
  UserToFineResponse,
  UserToInactiveAdministrativeCostResponse,
  WriteOffErrorResponse,
  WriteOffResponse,
} from '../generated/types.gen';
import { ApiError } from '../http';
import { splitFineRound, type FineRoundCandidate } from './fine-round.pure';

export type DebtErrorCode =
  | DebtorErrorResponse['code']
  | WriteOffErrorResponse['code']
  | OpenDepositsErrorResponse['code']
  | InactiveAdministrativeCostErrorResponse['code'];

export type DebtorUserType = 'MEMBER' | 'LOCAL_USER';
export const DEBTOR_USER_TYPES: readonly DebtorUserType[] = ['MEMBER', 'LOCAL_USER'];

export const DEBT_PAGE_SIZE = 20;
export const DEBT_CANDIDATES_PAGE_SIZE = 50;
const FULL_LIST_PAGE_SIZE = 500;

export interface PageParams {
  page: number;
  pageSize?: number;
}

export interface DebtorFilters {
  userTypes: readonly DebtorUserType[];
  hasFine?: boolean;
  active: boolean;
}

export interface WriteOffsPeriod {
  fromDate?: string;
  tillDate?: string;
}

export interface FineRoundCandidatesParams {
  previousDate: string;
  measurementDate: string | null;
  userTypes: readonly DebtorUserType[];
  canReadBalances: boolean;
}

export interface FineRoundCandidates {
  measuredAt: string;
  fined: FineRoundCandidate[];
  warned: FineRoundCandidate[];
}

export type AdministrativeCostCandidateKind = 'notification' | 'handout';

export interface AdministrativeCostCandidates {
  users: UserToInactiveAdministrativeCostResponse[];
  fee: DineroObject;
}

export type DebtReportKind = 'fines' | 'administrativeCosts';

export interface DebtReportRange {
  fromDate: string;
  toDate: string;
}

export interface FineReportFigures {
  handedOut: DineroObject;
  waived: DineroObject;
  waivedCount: number;
}

export interface DebtReportFigures extends DebtReportRange {
  count: number;
  totalInclVat: DineroObject;
  totalExclVat: DineroObject;
  vatAmount: DineroObject;
  vatPercentage: number;
  fines?: FineReportFigures;
}

export interface DebtReport extends DebtReportFigures {
  id: number;
  createdAt?: string;
  reference: string;
  createdBy: BaseUserResponse;
  cancelledAt: string | null;
}

export interface HandOutFineRoundVariables {
  fineUserIds: readonly number[];
  warnUserIds: readonly number[];
  previousDate: string;
}

export interface HandOutFineRoundResult {
  round: FineHandoutEventResponse;
  skippedCount: number;
  warningsFailed: boolean;
}

export interface UserIdsVariables {
  userIds: readonly number[];
}

export interface RunAdministrativeCostsVariables {
  notificationUserIds: readonly number[];
  handoutUserIds: readonly number[];
}

export interface RunAdministrativeCostsResult extends NotifyInactiveUsersResult {
  costs: InactiveAdministrativeCostResponse[];
  notificationsFailed: boolean;
  notificationError?: unknown;
}

export interface NotifyInactiveUsersResult {
  notNotifiedIds: number[] | null;
}

export interface StoreDebtReportVariables extends DebtReportRange {
  reference: string;
}

const FRESH = { staleTime: 0, refetchOnWindowFocus: true, retry: false } as const;
const WRITE = { retry: false, networkMode: 'always' } as const;

const NOTIFICATION_CHECK_INTERVAL_MS = 500;
const NOTIFICATION_CHECKS = 20;

const FINE_CANDIDATES_ID = 'calculateFines';
const FEE_CANDIDATES_ID = 'getInactiveAdministrativeCostsEligibleUsers';

const REPORT_QUERY_IDS = {
  fines: {
    preview: 'getFineReport',
    list: 'listFineReports',
    detail: 'getStoredFineReport',
    pdfs: 'getStoredFineReportPdfs',
  },
  administrativeCosts: {
    preview: 'getInactiveAdministrativeCostReport',
    list: 'listInactiveAdministrativeCostReports',
    detail: 'getStoredInactiveAdministrativeCostReport',
    pdfs: 'getStoredInactiveAdministrativeCostReportPdfs',
  },
} as const satisfies Record<DebtReportKind, Record<string, string>>;

const AUDIT_LOG_ID = 'getAllAuditLogEntries';
const FINE_ROUND_IDS = ['returnAllFineHandoutEvents', 'returnSingleFineHandoutEvent'] as const;
const FEE_IDS = ['getAllInactiveAdministrativeCosts'] as const;
const WRITE_OFF_IDS = ['getAllWriteOffs', 'getSingleWriteOff'] as const;
const USER_IDS = ['getAllUsers', 'getIndividualUser'] as const;
const CLOSE_USER_IDS = [
  ...USER_IDS,
  'getAllPayoutRequests',
  'getSinglePayoutRequest',
  'getAllPaymentRequests',
  'getSinglePaymentRequest',
  'getUsersPaymentRequests',
  'getUserAuthenticatorStatus',
] as const;

const MONEY_IDS = [
  'getAllBalance',
  'getBalanceId',
  'getBalances',
  'calculateTotalBalances',
  'getUsersFinancialMutations',
  'getAllTransfers',
  'getSingleTransfer',
  'getUsersTransfers',
  'getTransferSummary',
  'getTransferAggregate',
  AUDIT_LOG_ID,
  FINE_CANDIDATES_ID,
  FEE_CANDIDATES_ID,
  REPORT_QUERY_IDS.fines.preview,
  REPORT_QUERY_IDS.administrativeCosts.preview,
] as const;

function invalidateIds(client: QueryClient, ids: readonly string[]) {
  return Promise.all(ids.map((id) => client.invalidateQueries({ queryKey: [{ _id: id }] })));
}

function hasStatus(error: unknown, ...statuses: number[]): boolean {
  return error instanceof ApiError && statuses.includes(error.status);
}

function maybeInvalidatePing(client: QueryClient, error: unknown) {
  if (hasStatus(error, 503)) void client.invalidateQueries({ queryKey: pingQueryKey() });
}

function unique(ids: readonly number[]): number[] {
  return [...new Set(ids)];
}

function pageQuery({ page, pageSize = DEBT_PAGE_SIZE }: PageParams) {
  return { take: pageSize, skip: (page - 1) * pageSize };
}

interface Paginated<T> {
  _pagination: { count: number };
  records: T[];
}

async function fetchEveryPage<TPage extends Paginated<{ id: number }>>(
  pageSize: number,
  load: (query: { take: number; skip: number }) => Promise<TPage>,
  isComplete: (found: ReadonlyMap<number, unknown>) => boolean = () => false,
): Promise<{ records: TPage['records']; lastPage: TPage }> {
  const found = new Map<number, TPage['records'][number]>();
  let skip = 0;
  for (;;) {
    const lastPage = await load({ take: pageSize, skip });
    for (const record of lastPage.records) found.set(record.id, record);
    skip += lastPage.records.length;
    if (lastPage.records.length === 0 || skip >= lastPage._pagination.count || isComplete(found)) {
      return { records: [...found.values()], lastPage };
    }
  }
}

export function debtorsOptions(filters: DebtorFilters) {
  const query = { ...filters, userTypes: [...filters.userTypes] };
  return {
    queryKey: [{ _id: 'getAllBalance', everyDebtor: true, ...query }],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<BalanceResponse[]> => {
      if (query.userTypes.length === 0) return [];
      const { records } = await fetchEveryPage(FULL_LIST_PAGE_SIZE, async (page) => {
        const { data } = await getAllBalance({
          query: { ...page, ...query, maxBalance: -1, orderBy: 'amount', orderDirection: 'ASC' },
          signal,
          throwOnError: true,
        });
        return data;
      });
      return records;
    },
    ...FRESH,
  };
}

export function useDebtors(filters: DebtorFilters, enabled = true) {
  return useQuery({ ...debtorsOptions(filters), enabled });
}

export function allFineRoundsOptions() {
  return {
    queryKey: [{ _id: 'returnAllFineHandoutEvents', everyRound: true }],
    queryFn: async ({
      signal,
    }: {
      signal: AbortSignal;
    }): Promise<BaseFineHandoutEventResponse[]> => {
      const { records } = await fetchEveryPage(FULL_LIST_PAGE_SIZE, async (query) => {
        const { data } = await returnAllFineHandoutEvents({ query, signal, throwOnError: true });
        return data;
      });
      return records;
    },
    ...FRESH,
  };
}

export function useAllFineRounds(enabled = true) {
  return useQuery({ ...allFineRoundsOptions(), enabled });
}

export function fineRoundsOptions(params: PageParams) {
  return { ...returnAllFineHandoutEventsOptions({ query: pageQuery(params) }), ...FRESH };
}

export function useFineRounds(params: PageParams, enabled = true) {
  return useQuery({ ...fineRoundsOptions(params), enabled });
}

export function fineRoundOptions(id: number) {
  return { ...returnSingleFineHandoutEventOptions({ path: { id } }), ...FRESH };
}

export function useFineRound(id: number, enabled = true) {
  return useQuery({ ...fineRoundOptions(id), enabled });
}

function fetchEligible(
  referenceDates: string[],
  userTypes: readonly DebtorUserType[],
  signal: AbortSignal,
): Promise<UserToFineResponse[]> {
  return fetchEveryPage(DEBT_CANDIDATES_PAGE_SIZE, async (page) => {
    const { data } = await calculateFines({
      query: { ...page, referenceDates, userTypes: [...userTypes], active: true },
      signal,
      throwOnError: true,
    });
    return data;
  }).then(({ records }) => records);
}

async function fetchBalancesOn(
  date: string,
  userTypes: readonly DebtorUserType[],
  ids: readonly number[],
  signal: AbortSignal,
): Promise<Map<number, BalanceResponse>> {
  if (ids.length === 0) return new Map();
  const { records } = await fetchEveryPage(
    FULL_LIST_PAGE_SIZE,
    async (page) => {
      const { data } = await getAllBalance({
        query: {
          ...page,
          date,
          userTypes: [...userTypes],
          active: true,
          orderBy: 'id',
          orderDirection: 'ASC',
        },
        signal,
        throwOnError: true,
      });
      return data;
    },
    (found) => ids.every((id) => found.has(id)),
  );
  return new Map(records.map((record) => [record.id, record]));
}

export function fineRoundCandidatesOptions(params: FineRoundCandidatesParams) {
  return {
    queryKey: [{ _id: FINE_CANDIDATES_ID, ...params, userTypes: [...params.userTypes] }],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<FineRoundCandidates> => {
      const now = new Date().toISOString();
      const measuredAt = params.measurementDate ?? now;
      if (params.userTypes.length === 0) return { measuredAt, fined: [], warned: [] };
      const inDebtOn = measuredAt === now ? [now] : [measuredAt, now];
      const [inDebtNow, inDebtOnBoth] = await Promise.all([
        fetchEligible(inDebtOn, params.userTypes, signal),
        fetchEligible([params.previousDate, ...inDebtOn], params.userTypes, signal),
      ]);
      const { fined, warned } = splitFineRound(inDebtNow, inDebtOnBoth);
      const previousBalances = params.canReadBalances
        ? await fetchBalancesOn(
            params.previousDate,
            params.userTypes,
            warned.map(({ id }) => id),
            signal,
          )
        : new Map<number, BalanceResponse>();
      return {
        measuredAt,
        fined,
        warned: warned.map((candidate) => ({
          ...candidate,
          previousBalance: previousBalances.get(candidate.id)?.amount ?? null,
        })),
      };
    },
    ...FRESH,
  };
}

export function useFineRoundCandidates(params: FineRoundCandidatesParams, enabled = true) {
  return useQuery({ ...fineRoundCandidatesOptions(params), enabled });
}

async function sendWarnings(userIds: readonly number[]): Promise<void> {
  await notifyAboutFutureFines({
    body: { userIds: unique(userIds), referenceDate: new Date().toISOString() },
    throwOnError: true,
  });
}

export const handOutFineRoundOptions = (client: QueryClient) => ({
  ...WRITE,
  mutationFn: async ({
    fineUserIds,
    warnUserIds,
    previousDate,
  }: HandOutFineRoundVariables): Promise<HandOutFineRoundResult> => {
    const userIds = unique(fineUserIds);
    const { data: round } = await handoutFines({
      body: { userIds, referenceDate: previousDate },
      throwOnError: true,
    });
    const finedIds = new Set(round.fines.map((fine) => fine.user.id));
    let warningsFailed = false;
    if (warnUserIds.length > 0) {
      try {
        await sendWarnings(warnUserIds);
      } catch (error) {
        maybeInvalidatePing(client, error);
        warningsFailed = true;
      }
    }
    return {
      round,
      skippedCount: userIds.filter((id) => !finedIds.has(id)).length,
      warningsFailed,
    };
  },
  onSuccess: () => invalidateIds(client, [...FINE_ROUND_IDS, ...MONEY_IDS]),
  onError: (error: unknown) => {
    if (hasStatus(error, 0, 409, 502, 504)) {
      return invalidateIds(client, [...FINE_ROUND_IDS, ...MONEY_IDS]);
    }
    if (hasStatus(error, 400)) {
      return invalidateIds(client, [...FINE_ROUND_IDS, FINE_CANDIDATES_ID]);
    }
    return undefined;
  },
});

export function useHandOutFineRound() {
  return useMutation(handOutFineRoundOptions(useQueryClient()));
}

export const sendFineWarningsOptions = (client: QueryClient) => ({
  ...WRITE,
  mutationFn: ({ userIds }: UserIdsVariables) => sendWarnings(userIds),
  onSuccess: () => invalidateIds(client, [FINE_CANDIDATES_ID]),
  onError: (error: unknown) =>
    hasStatus(error, 400) ? invalidateIds(client, [FINE_CANDIDATES_ID]) : undefined,
});

export function useSendFineWarnings() {
  return useMutation(sendFineWarningsOptions(useQueryClient()));
}

export const sendDebtRemindersOptions = (client: QueryClient) => ({
  ...WRITE,
  mutationFn: async ({ userIds }: UserIdsVariables): Promise<void> => {
    await notifyAboutDebt({ body: { userIds: unique(userIds) }, throwOnError: true });
  },
  onError: (error: unknown) =>
    hasStatus(error, 400) ? invalidateIds(client, ['getAllBalance']) : undefined,
});

export function useSendDebtReminders() {
  return useMutation(sendDebtRemindersOptions(useQueryClient()));
}

export const deleteFineOptions = (client: QueryClient) => ({
  ...WRITE,
  mutationFn: async ({ id }: { id: number }): Promise<void> => {
    await deleteFine({ path: { id }, throwOnError: true });
  },
  onSuccess: () => invalidateIds(client, [...FINE_ROUND_IDS, ...MONEY_IDS]),
  onError: (error: unknown) =>
    hasStatus(error, 404, 409) ? invalidateIds(client, FINE_ROUND_IDS) : undefined,
});

export function useDeleteFine() {
  return useMutation(deleteFineOptions(useQueryClient()));
}

export const deleteFineRoundOptions = (client: QueryClient) => ({
  ...WRITE,
  mutationFn: async ({ id }: { id: number }): Promise<void> => {
    await deleteFineHandout({ path: { id }, throwOnError: true });
  },
  onSuccess: () =>
    Promise.all([
      invalidateIds(client, ['returnAllFineHandoutEvents', ...MONEY_IDS]),
      client.invalidateQueries({
        queryKey: [{ _id: 'returnSingleFineHandoutEvent' }],
        refetchType: 'none',
      }),
    ]),
  onError: (error: unknown) =>
    hasStatus(error, 404, 409) ? invalidateIds(client, FINE_ROUND_IDS) : undefined,
});

export function useDeleteFineRound() {
  return useMutation(deleteFineRoundOptions(useQueryClient()));
}

export function writeOffsOptions(period: WriteOffsPeriod) {
  return {
    queryKey: [{ _id: 'getAllWriteOffs', ...period }],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<WriteOffResponse[]> => {
      const { records } = await fetchEveryPage(FULL_LIST_PAGE_SIZE, async (page) => {
        const { data } = await getAllWriteOffs({
          query: { ...page, ...period },
          signal,
          throwOnError: true,
        });
        return data;
      });
      return records;
    },
    ...FRESH,
  };
}

export function useWriteOffs(period: WriteOffsPeriod, enabled = true) {
  return useQuery({ ...writeOffsOptions(period), enabled });
}

export function writeOffOptions(id: number) {
  return { ...getSingleWriteOffOptions({ path: { id } }), ...FRESH };
}

export function useWriteOff(id: number, enabled = true) {
  return useQuery({ ...writeOffOptions(id), enabled });
}

export const createWriteOffOptions = (client: QueryClient) => ({
  ...WRITE,
  mutationFn: async ({ toId }: { toId: number }): Promise<WriteOffResponse> => {
    const { data } = await createWriteOff({ body: { toId }, throwOnError: true });
    return data;
  },
  onSuccess: () => invalidateIds(client, [...WRITE_OFF_IDS, ...MONEY_IDS, ...CLOSE_USER_IDS]),
  onError: (error: unknown) => {
    if (hasStatus(error, 404)) {
      return invalidateIds(client, [
        'getAllBalance',
        'getBalanceId',
        ...WRITE_OFF_IDS,
        ...USER_IDS,
      ]);
    }
    if (hasStatus(error, 409)) return invalidateIds(client, ['getAllBalance', 'getBalanceId']);
    return undefined;
  },
});

export function useCreateWriteOff() {
  return useMutation(createWriteOffOptions(useQueryClient()));
}

export function administrativeCostCandidatesOptions(kind: AdministrativeCostCandidateKind) {
  return {
    queryKey: [{ _id: FEE_CANDIDATES_ID, kind }],
    queryFn: async ({ signal }: { signal: AbortSignal }): Promise<AdministrativeCostCandidates> => {
      const { records, lastPage } = await fetchEveryPage(
        DEBT_CANDIDATES_PAGE_SIZE,
        async (page) => {
          const { data } = await getInactiveAdministrativeCostsEligibleUsers({
            query: { ...page, notification: kind === 'notification' },
            signal,
            throwOnError: true,
          });
          return data;
        },
      );
      return { users: records, fee: lastPage.administrativeCostValue };
    },
    ...FRESH,
  };
}

export function useAdministrativeCostCandidates(
  kind: AdministrativeCostCandidateKind,
  enabled = true,
) {
  return useQuery({ ...administrativeCostCandidatesOptions(kind), enabled });
}

export function administrativeCostsOptions() {
  return {
    queryKey: [{ _id: 'getAllInactiveAdministrativeCosts' }],
    queryFn: async ({
      signal,
    }: {
      signal: AbortSignal;
    }): Promise<InactiveAdministrativeCostResponse[]> => {
      const { records } = await fetchEveryPage(FULL_LIST_PAGE_SIZE, async (query) => {
        const { data } = await getAllInactiveAdministrativeCosts({
          query,
          signal,
          throwOnError: true,
        });
        return data;
      });
      return records;
    },
    ...FRESH,
  };
}

export function useAdministrativeCosts(enabled = true) {
  return useQuery({ ...administrativeCostsOptions(), enabled });
}

async function notifyInactiveUsers(
  client: QueryClient,
  userIds: readonly number[],
): Promise<NotifyInactiveUsersResult> {
  const requested = new Set(userIds);
  await notifyInactiveAdministrativeCostsUsers({
    body: { userIds: [...requested] },
    throwOnError: true,
  });
  for (let check = 1; ; check += 1) {
    const list = await client
      .fetchQuery(administrativeCostCandidatesOptions('notification'))
      .catch(() => null);
    if (!list) return { notNotifiedIds: null };
    const notNotifiedIds = list.users.map(({ id }) => id).filter((id) => requested.has(id));
    if (notNotifiedIds.length === 0 || check === NOTIFICATION_CHECKS) return { notNotifiedIds };
    await new Promise((resolve) => setTimeout(resolve, NOTIFICATION_CHECK_INTERVAL_MS));
  }
}

export const notifyInactiveUsersOptions = (client: QueryClient) => ({
  ...WRITE,
  mutationFn: ({ userIds }: UserIdsVariables) => notifyInactiveUsers(client, userIds),
  onSettled: () => invalidateIds(client, [FEE_CANDIDATES_ID]),
});

export function useNotifyInactiveUsers() {
  return useMutation(notifyInactiveUsersOptions(useQueryClient()));
}

export const runAdministrativeCostsOptions = (client: QueryClient) => ({
  ...WRITE,
  mutationFn: async ({
    notificationUserIds,
    handoutUserIds,
  }: RunAdministrativeCostsVariables): Promise<RunAdministrativeCostsResult> => {
    let costs: InactiveAdministrativeCostResponse[] = [];
    if (handoutUserIds.length > 0) {
      const { data } = await handoutInactiveAdministrativeCostsUsers({
        body: { userIds: unique(handoutUserIds) },
        throwOnError: true,
      });
      costs = data;
    }
    if (notificationUserIds.length === 0) {
      return { costs, notNotifiedIds: [], notificationsFailed: false };
    }
    if (handoutUserIds.length === 0) {
      const { notNotifiedIds } = await notifyInactiveUsers(client, notificationUserIds);
      return { costs, notNotifiedIds, notificationsFailed: false };
    }
    try {
      const { notNotifiedIds } = await notifyInactiveUsers(client, notificationUserIds);
      return { costs, notNotifiedIds, notificationsFailed: false };
    } catch (error) {
      maybeInvalidatePing(client, error);
      return { costs, notNotifiedIds: null, notificationsFailed: true, notificationError: error };
    }
  },
  onSuccess: () => invalidateIds(client, [...FEE_IDS, ...MONEY_IDS]),
  onError: (error: unknown) => {
    if (hasStatus(error, 0, 502, 504)) {
      return invalidateIds(client, [...FEE_IDS, ...MONEY_IDS]);
    }
    if (hasStatus(error, 400)) return invalidateIds(client, [...FEE_IDS, FEE_CANDIDATES_ID]);
    return undefined;
  },
});

export function useRunAdministrativeCosts() {
  return useMutation(runAdministrativeCostsOptions(useQueryClient()));
}

export const deleteAdministrativeCostOptions = (client: QueryClient) => ({
  ...WRITE,
  mutationFn: async ({ id }: { id: number }): Promise<void> => {
    await deleteInactiveAdministrativeCost({ path: { id }, throwOnError: true });
  },
  onSuccess: () => invalidateIds(client, [...FEE_IDS, ...MONEY_IDS]),
  onError: (error: unknown) =>
    hasStatus(error, 404, 409) ? invalidateIds(client, FEE_IDS) : undefined,
});

export function useDeleteAdministrativeCost() {
  return useMutation(deleteAdministrativeCostOptions(useQueryClient()));
}

function asFineFigures(report: FineReportPreviewResponse | FineReportResponse): DebtReportFigures {
  return {
    fromDate: report.fromDate,
    toDate: report.toDate,
    count: report.count,
    totalInclVat: report.totalInclVat,
    totalExclVat: report.totalExclVat,
    vatAmount: report.vatAmount,
    vatPercentage: report.vatPercentage,
    fines: {
      handedOut: report.handedOut,
      waived: report.waived,
      waivedCount: report.waivedCount,
    },
  };
}

function asFeeFigures(
  report:
    InactiveAdministrativeCostReportPreviewResponse | InactiveAdministrativeCostReportResponse,
): DebtReportFigures {
  return {
    fromDate: report.fromDate,
    toDate: report.toDate,
    count: report.count,
    totalInclVat: report.totalAmountInclVat,
    totalExclVat: report.totalAmountExclVat,
    vatAmount: report.vatAmount,
    vatPercentage: report.vatPercentage,
  };
}

function asStoredReport(
  report: FineReportResponse | InactiveAdministrativeCostReportResponse,
  figures: DebtReportFigures,
): DebtReport {
  return {
    ...figures,
    id: report.id,
    createdAt: report.createdAt,
    reference: report.reference,
    createdBy: report.createdBy,
    cancelledAt: report.cancelledAt ?? null,
  };
}

const asFineReport = (report: FineReportResponse) => asStoredReport(report, asFineFigures(report));
const asFeeReport = (report: InactiveAdministrativeCostReportResponse) =>
  asStoredReport(report, asFeeFigures(report));

interface DebtReportApi {
  preview: (range: DebtReportRange, signal: AbortSignal) => Promise<DebtReportFigures>;
  list: (signal: AbortSignal) => Promise<DebtReport[]>;
  get: (id: number, signal: AbortSignal) => Promise<DebtReport>;
  pdfVersions: (id: number, signal: AbortSignal) => Promise<PdfVersionResponse[]>;
  store: (body: StoreDebtReportVariables) => Promise<DebtReport>;
  updateReference: (id: number, reference: string) => Promise<DebtReport>;
  cancel: (id: number) => Promise<void>;
  downloadCurrent: (id: number) => Promise<Blob>;
  downloadVersion: (id: number, pdfId: number) => Promise<Blob>;
}

const REPORT_API: Record<DebtReportKind, DebtReportApi> = {
  fines: {
    preview: async ({ fromDate, toDate }, signal) => {
      const query = { fromDate, tillDate: toDate };
      const { data } = await getFineReport({ query, signal, throwOnError: true });
      return asFineFigures(data);
    },
    list: async (signal) => {
      const { records } = await fetchEveryPage(FULL_LIST_PAGE_SIZE, async (query) => {
        const { data } = await listFineReports({ query, signal, throwOnError: true });
        return data;
      });
      return records.map(asFineReport);
    },
    get: async (id, signal) => {
      const { data } = await getStoredFineReport({ path: { id }, signal, throwOnError: true });
      return asFineReport(data);
    },
    pdfVersions: async (id, signal) => {
      const { data } = await getStoredFineReportPdfs({ path: { id }, signal, throwOnError: true });
      return data;
    },
    store: async (body) => {
      const { data } = await createFineReport({ body, throwOnError: true });
      return asFineReport(data);
    },
    updateReference: async (id, reference) => {
      const { data } = await updateFineReport({
        path: { id },
        body: { reference },
        throwOnError: true,
      });
      return asFineReport(data);
    },
    cancel: async (id) => {
      await deleteFineReport({ path: { id }, throwOnError: true });
    },
    downloadCurrent: async (id) => {
      const { data } = await getStoredFineReportPdf({
        path: { id },
        parseAs: 'blob',
        throwOnError: true,
      });
      return data;
    },
    downloadVersion: async (id, pdfId) => {
      const { data } = await downloadStoredFineReportPdfVersion({
        path: { id, pdfId },
        parseAs: 'blob',
        throwOnError: true,
      });
      return data;
    },
  },
  administrativeCosts: {
    preview: async ({ fromDate, toDate }, signal) => {
      const query = { fromDate, tillDate: toDate };
      const { data } = await getInactiveAdministrativeCostReport({
        query,
        signal,
        throwOnError: true,
      });
      return asFeeFigures(data);
    },
    list: async (signal) => {
      const { records } = await fetchEveryPage(FULL_LIST_PAGE_SIZE, async (query) => {
        const { data } = await listInactiveAdministrativeCostReports({
          query,
          signal,
          throwOnError: true,
        });
        return data;
      });
      return records.map(asFeeReport);
    },
    get: async (id, signal) => {
      const { data } = await getStoredInactiveAdministrativeCostReport({
        path: { id },
        signal,
        throwOnError: true,
      });
      return asFeeReport(data);
    },
    pdfVersions: async (id, signal) => {
      const { data } = await getStoredInactiveAdministrativeCostReportPdfs({
        path: { id },
        signal,
        throwOnError: true,
      });
      return data;
    },
    store: async (body) => {
      const { data } = await createInactiveAdministrativeCostReport({ body, throwOnError: true });
      return asFeeReport(data);
    },
    updateReference: async (id, reference) => {
      const { data } = await updateInactiveAdministrativeCostReport({
        path: { id },
        body: { reference },
        throwOnError: true,
      });
      return asFeeReport(data);
    },
    cancel: async (id) => {
      await deleteInactiveAdministrativeCostReport({ path: { id }, throwOnError: true });
    },
    downloadCurrent: async (id) => {
      const { data } = await getStoredInactiveAdministrativeCostReportPdf({
        path: { id },
        parseAs: 'blob',
        throwOnError: true,
      });
      return data;
    },
    downloadVersion: async (id, pdfId) => {
      const { data } = await downloadStoredInactiveAdministrativeCostReportPdfVersion({
        path: { id, pdfId },
        parseAs: 'blob',
        throwOnError: true,
      });
      return data;
    },
  },
};

const REPORTED_RECORD_IDS = {
  fines: FINE_ROUND_IDS,
  administrativeCosts: FEE_IDS,
} as const satisfies Record<DebtReportKind, readonly string[]>;

export function debtReportPreviewOptions(kind: DebtReportKind, range: DebtReportRange) {
  return {
    queryKey: [{ _id: REPORT_QUERY_IDS[kind].preview, ...range }],
    queryFn: ({ signal }: { signal: AbortSignal }) => REPORT_API[kind].preview(range, signal),
    ...FRESH,
  };
}

export function useDebtReportPreview(kind: DebtReportKind, range: DebtReportRange, enabled = true) {
  return useQuery({ ...debtReportPreviewOptions(kind, range), enabled });
}

export function debtReportsOptions(kind: DebtReportKind) {
  return {
    queryKey: [{ _id: REPORT_QUERY_IDS[kind].list }],
    queryFn: ({ signal }: { signal: AbortSignal }) => REPORT_API[kind].list(signal),
    ...FRESH,
  };
}

export function useDebtReports(kind: DebtReportKind, enabled = true) {
  return useQuery({ ...debtReportsOptions(kind), enabled });
}

export function debtReportOptions(kind: DebtReportKind, id: number) {
  return {
    queryKey: [{ _id: REPORT_QUERY_IDS[kind].detail, id }],
    queryFn: ({ signal }: { signal: AbortSignal }) => REPORT_API[kind].get(id, signal),
    ...FRESH,
  };
}

export function useDebtReport(kind: DebtReportKind, id: number, enabled = true) {
  return useQuery({ ...debtReportOptions(kind, id), enabled });
}

export function debtReportPdfVersionsOptions(kind: DebtReportKind, id: number) {
  return {
    queryKey: [{ _id: REPORT_QUERY_IDS[kind].pdfs, id }],
    queryFn: ({ signal }: { signal: AbortSignal }) => REPORT_API[kind].pdfVersions(id, signal),
    ...FRESH,
  };
}

export function useDebtReportPdfVersions(kind: DebtReportKind, id: number, enabled = true) {
  return useQuery({ ...debtReportPdfVersionsOptions(kind, id), enabled });
}

export const storeDebtReportOptions = (client: QueryClient, kind: DebtReportKind) => ({
  ...WRITE,
  mutationFn: (variables: StoreDebtReportVariables) => REPORT_API[kind].store(variables),
  onSuccess: () =>
    invalidateIds(client, [
      REPORT_QUERY_IDS[kind].list,
      REPORT_QUERY_IDS[kind].detail,
      AUDIT_LOG_ID,
      ...REPORTED_RECORD_IDS[kind],
    ]),
  onError: (error: unknown) =>
    hasStatus(error, 409) ? invalidateIds(client, [REPORT_QUERY_IDS[kind].list]) : undefined,
});

export function useStoreDebtReport(kind: DebtReportKind) {
  return useMutation(storeDebtReportOptions(useQueryClient(), kind));
}

function refreshReport(client: QueryClient, kind: DebtReportKind) {
  const { list, detail, pdfs } = REPORT_QUERY_IDS[kind];
  return invalidateIds(client, [list, detail, pdfs]);
}

export const updateDebtReportReferenceOptions = (client: QueryClient, kind: DebtReportKind) => ({
  ...WRITE,
  mutationFn: ({ id, reference }: { id: number; reference: string }) =>
    REPORT_API[kind].updateReference(id, reference),
  onSuccess: () =>
    Promise.all([refreshReport(client, kind), invalidateIds(client, [AUDIT_LOG_ID])]),
  onError: (error: unknown) =>
    hasStatus(error, 404, 409) ? refreshReport(client, kind) : undefined,
});

export function useUpdateDebtReportReference(kind: DebtReportKind) {
  return useMutation(updateDebtReportReferenceOptions(useQueryClient(), kind));
}

export const cancelDebtReportOptions = (client: QueryClient, kind: DebtReportKind) => ({
  ...WRITE,
  mutationFn: ({ id }: { id: number }) => REPORT_API[kind].cancel(id),
  onSuccess: () =>
    Promise.all([
      refreshReport(client, kind),
      invalidateIds(client, [...REPORTED_RECORD_IDS[kind], AUDIT_LOG_ID]),
    ]),
  onError: (error: unknown) =>
    hasStatus(error, 404, 409) ? refreshReport(client, kind) : undefined,
});

export function useCancelDebtReport(kind: DebtReportKind) {
  return useMutation(cancelDebtReportOptions(useQueryClient(), kind));
}

export type DebtPdf =
  | { type: 'writeOff'; id: number }
  | { type: 'report'; kind: DebtReportKind; id: number; pdfId?: number };

export const downloadDebtPdfOptions = (client: QueryClient) => ({
  ...WRITE,
  mutationFn: async (pdf: DebtPdf): Promise<Blob> => {
    if (pdf.type === 'writeOff') {
      const { data } = await downloadWriteOffPdf({
        path: { id: pdf.id },
        parseAs: 'blob',
        throwOnError: true,
      });
      return data;
    }
    const api = REPORT_API[pdf.kind];
    return pdf.pdfId === undefined
      ? api.downloadCurrent(pdf.id)
      : api.downloadVersion(pdf.id, pdf.pdfId);
  },
  onSuccess: (_blob: Blob, pdf: DebtPdf) =>
    pdf.type === 'report' && pdf.pdfId === undefined
      ? invalidateIds(client, [REPORT_QUERY_IDS[pdf.kind].pdfs])
      : undefined,
});

export function useDownloadDebtPdf() {
  return useMutation(downloadDebtPdfOptions(useQueryClient()));
}
