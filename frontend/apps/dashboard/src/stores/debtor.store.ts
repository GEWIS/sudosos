import { defineStore } from 'pinia';
import type {
  BalanceResponse,
  BaseFineHandoutEventResponse,
  FineHandoutEventResponse,
  UserResponse,
  UserToFineResponse,
} from '@gewis/sudosos-client';
import { UserType } from '@gewis/sudosos-client';
// eslint-disable-next-line import/no-named-as-default
import Dinero from 'dinero.js';
import { fetchAllPages } from '@sudosos/sudosos-frontend-common';
import ApiService from '@/services/ApiService';

// Only these user types can be fined; ORGAN, LOCAL_ADMIN, INVOICE and AUTOMATIC_INVOICE cannot
export const FINEABLE_USER_TYPES: UserType[] = [UserType.Member, UserType.LocalUser];

export enum SortField {
  NAME = 'name',
  FINE = 'fine',
  FINE_SINCE = 'fineSince',
  REFERENCE_BALANCE = 'referenceBalance',
}

export enum SortDirection {
  NONE = 0,
  ASCENDING = -1,
  DESCENDING = 1,
}

export interface DebtorSort {
  field: SortField | null;
  direction: SortDirection | null;
}

export interface DebtorFilter {
  name: string;
}

export interface Debtor {
  fine: UserToFineResponse;
  user: UserResponse;
}

interface FinancialSummary {
  totalNegative: Dinero.DineroObject;
  totalPositive: Dinero.DineroObject;
  total: Dinero.DineroObject;
}

interface DebtorState {
  allDebtors: Debtor[];
  userToFineResponse: UserToFineResponse[];
  isDebtorsLoading: boolean;
  sort: DebtorSort;
  filter: DebtorFilter;
  isFineHandoutEventsLoading: boolean;
  isDeleteLoading: boolean;
  isNotifyLoading: boolean;
  isHandoutLoading: boolean;
  fineHandoutEvents: BaseFineHandoutEventResponse[];
  totalFineHandoutEvents: number;
  summary: FinancialSummary;
}

export const useDebtorStore = defineStore('debtor', {
  state: (): DebtorState => ({
    allDebtors: [],
    userToFineResponse: [],
    isDebtorsLoading: true,
    sort: {
      field: SortField.REFERENCE_BALANCE,
      direction: SortDirection.ASCENDING,
    },
    filter: {
      name: '',
    },
    isFineHandoutEventsLoading: true,
    isDeleteLoading: false,
    isNotifyLoading: false,
    isHandoutLoading: false,
    fineHandoutEvents: [],
    totalFineHandoutEvents: 10,
    summary: {
      totalNegative: { amount: 0, currency: 'EUR', precision: 2 },
      totalPositive: { amount: 0, currency: 'EUR', precision: 2 },
      total: { amount: 0, currency: 'EUR', precision: 2 },
    },
  }),
  getters: {
    debtors(state) {
      const debtors = state.allDebtors.filter((u) => {
        return (u.fine.balances[0].firstName + ' ' + u.fine.balances[0].lastName)
          .toLowerCase()
          .includes(state.filter.name.toLowerCase());
      });
      switch (state.sort.field) {
        case SortField.NAME: {
          debtors.sort((a, b) => {
            const aFullName = (a.fine.balances[0].firstName + ' ' + a.fine.balances[0].lastName).toLowerCase();
            const bFullName = (b.fine.balances[0].firstName + ' ' + b.fine.balances[0].lastName).toLowerCase();

            return (aFullName > bFullName ? 1 : -1) * (state.sort.direction || 1) * -1;
          });
          break;
        }
        case SortField.FINE: {
          debtors.sort((a, b) => {
            return (
              ((a.fine.balances[0].fine?.amount || 0) - (b.fine.balances[0].fine?.amount || 0)) *
              (state.sort.direction || 1)
            );
          });
          break;
        }
        case SortField.FINE_SINCE: {
          debtors.sort((a, b) => {
            const dateA = a.fine.balances[0].fineSince ? new Date(a.fine.balances[0].fineSince) : new Date();
            const dateB = b.fine.balances[0].fineSince ? new Date(b.fine.balances[0].fineSince) : new Date();
            return (dateA.getTime() - dateB.getTime()) * (state.sort.direction || 1) * -1;
          });
          break;
        }
        case SortField.REFERENCE_BALANCE: {
          debtors.sort((a, b) => {
            return (
              (a.fine.balances[0].amount.amount - b.fine.balances[0].amount.amount) * (state.sort.direction || 1) * -1
            );
          });
          break;
        }
      }

      return debtors;
    },
    totalDebt(state): Dinero.DineroObject {
      return {
        amount: state.allDebtors.reduce((accumulator: number, current: Debtor) => {
          return accumulator + current.fine.balances[0].amount.amount;
        }, 0),
        currency: 'EUR',
        precision: 2,
      };
    },
    totalFine(state): Dinero.DineroObject {
      return {
        amount: state.allDebtors.reduce((accumulator: number, current: Debtor) => {
          return accumulator + current.fine.fineAmount.amount; // Use getAmount() to access the value
        }, 0),
        currency: 'EUR',
        precision: 2,
      };
    },
  },
  actions: {
    /**
     * Calculates and populates the user state
     *
     * @param primaryDate The first date for fine calculation
     * @param secondaryDate The second date for fine calculation (usually today)
     * @param userIds Only fetch of these user ids
     */
    async fetchCalculatedFines(primaryDate: Date, secondaryDate?: Date, userIds?: number[]) {
      this.isDebtorsLoading = true;
      const dates = [primaryDate.toISOString()];
      if (secondaryDate) {
        dates.push(secondaryDate.toISOString());
      }

      this.userToFineResponse = await fetchAllPages<UserToFineResponse>((take, skip) =>
        ApiService.debtor.calculateFines({ referenceDates: dates, userTypes: FINEABLE_USER_TYPES, take, skip }),
      );

      await this.fetchDebtors(userIds);
      this.isDebtorsLoading = false;
    },
    /**
     * Fetches the user responses associated with all the UserToFineResponses
     * Useful for retrieving the GEWIS id
     * @param userIds Only fetch these userIds
     */
    async fetchDebtors(userIds?: number[]) {
      const fines = this.userToFineResponse.filter((user) => (userIds ? userIds.includes(user.id) : true));
      const users = await Promise.all(fines.map((fine) => ApiService.user.getIndividualUser({ id: fine.id })));

      this.allDebtors = users.map((user, i) => ({
        user: user.data,
        fine: fines[i],
      }));
    },
    /**
     * Fetch the financial summary of SudoSOS
     */
    async fetchFinancialSummary() {
      if (this.summary.totalPositive.amount != 0) return;

      const allBalances = await fetchAllPages<BalanceResponse>(async (take, skip) => {
        return ApiService.balance.getAllBalance({
          userTypes: FINEABLE_USER_TYPES,
          take,
          skip,
        });
      });

      let totalNegative = Dinero({
        amount: 0,
        currency: 'EUR',
        precision: 2,
      });
      let totalPositive = Dinero({
        amount: 0,
        currency: 'EUR',
        precision: 2,
      });

      for (const balance of allBalances) {
        if (balance.amount.amount <= 0) {
          totalNegative = totalNegative.add(Dinero(balance.amount as Dinero.Options));
        } else {
          totalPositive = totalPositive.add(Dinero(balance.amount as Dinero.Options));
        }
      }
      this.summary.totalNegative = totalNegative.toObject();
      this.summary.totalPositive = totalPositive.toObject();
      this.summary.total = totalNegative.add(totalPositive).toObject();
    },
    /**
     * Fetch the balances of all fineable users in debt. Fetches every page, since the debtor overview
     * filters and sorts in the browser.
     */
    async fetchDebtorBalances(): Promise<BalanceResponse[]> {
      return fetchAllPages<BalanceResponse>((take, skip) =>
        ApiService.balance.getAllBalance({ maxBalance: -1, userTypes: FINEABLE_USER_TYPES, take, skip }),
      );
    },
    async fetchFineHandoutEvents(take: number, skip: number) {
      this.isFineHandoutEventsLoading = true;
      const handoutEvents = await ApiService.debtor.returnAllFineHandoutEvents({ take, skip });

      this.fineHandoutEvents = handoutEvents.data.records;
      this.totalFineHandoutEvents = handoutEvents.data._pagination.count;
      this.isFineHandoutEventsLoading = false;
    },
    /**
     * Fetch the moment of the most recent fine handout, or undefined if there never was one
     */
    async fetchLastHandoutDate(): Promise<Date | undefined> {
      // The backend returns handout events newest first
      const events = await ApiService.debtor.returnAllFineHandoutEvents({ take: 1, skip: 0 });
      const last = events.data.records[0];
      return last && new Date(last.createdAt ?? last.referenceDate);
    },
    async fetchSingleHandoutEvent(id: number): Promise<FineHandoutEventResponse | undefined> {
      return (await ApiService.debtor.returnSingleFineHandoutEvent({ id })).data;
    },
    async deleteFineHandoutEvent(id: number) {
      this.isDeleteLoading = true;
      try {
        await ApiService.debtor.deleteFineHandout({ id });
      } finally {
        this.isDeleteLoading = false;
      }
    },
    async notifyFines(userIds: number[], referenceDate: Date) {
      this.isNotifyLoading = true;
      try {
        await ApiService.debtor.notifyAboutFutureFines({
          handoutFinesRequest: {
            userIds: userIds,
            referenceDate: referenceDate.toISOString(),
          },
        });
      } finally {
        this.isNotifyLoading = false;
      }
    },
    async handoutFines(userIds: number[], referenceDate: Date) {
      this.isHandoutLoading = true;
      try {
        await ApiService.debtor.handoutFines({
          handoutFinesRequest: {
            userIds: userIds,
            referenceDate: referenceDate.toISOString(),
          },
        });
      } finally {
        this.isHandoutLoading = false;
      }
    },
  },
});
