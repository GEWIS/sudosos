import {
  type BasePayoutRequestResponse,
  type DineroObject,
  type PaginatedBasePayoutRequestResponse,
  type PayoutRequestRequest,
  type PayoutRequestResponse,
} from '@gewis/sudosos-client';
import { defineStore } from 'pinia';
import { BasePayoutRequestResponseStatusEnum } from '@gewis/sudosos-client';
import apiService from '@/services/ApiService';

export type PayoutResponse = PayoutRequestResponse | BasePayoutRequestResponse;
export const usePayoutStore = defineStore('payout', {
  state: () => ({
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- tsc still needs this without a state return-type annotation
    payouts: {} as Record<number, PayoutResponse>,
    updatedAt: 0,
    pending: 0,
  }),
  getters: {
    getStatePayout:
      (state) =>
      (payoutState: BasePayoutRequestResponseStatusEnum): PayoutResponse[] => {
        return Object.values(state.payouts).filter((payout) => {
          return payout.status === payoutState;
        });
      },
    getPayout:
      (state) =>
      (id: number): PayoutResponse | null => {
        return state.payouts[id] || null;
      },
    getUpdatedAt(): number {
      return this.updatedAt;
    },
    getAllPayouts(): Record<number, PayoutResponse> {
      return this.payouts;
    },
  },
  actions: {
    async fetchPayouts(
      take: number,
      skip: number,
      q: { status?: BasePayoutRequestResponseStatusEnum; fromDate?: string; tillDate?: string },
    ): Promise<PaginatedBasePayoutRequestResponse> {
      const { status, fromDate, tillDate } = q;
      return apiService.payouts
        .getAllPayoutRequests({ status: status ? [status] : undefined, fromDate, tillDate, take, skip })
        .then((res) => {
          res.data.records.forEach((payout: BasePayoutRequestResponse) => {
            this.payouts[payout.id] = payout;
          });
          return res.data;
        });
    },
    async fetchPayout(id: number): Promise<PayoutRequestResponse> {
      return apiService.payouts.getSinglePayoutRequest({ id }).then((res) => {
        this.payouts[id] = res.data;
        return res.data;
      });
    },
    async denyPayout(id: number): Promise<PayoutRequestResponse> {
      return apiService.payouts.denyPayoutRequest({ id }).then((res) => {
        this.payouts[id] = res.data;
        this.pending--;
        this.updatedAt = Date.now();
        return res.data;
      });
    },
    async approvePayout(id: number, amount: DineroObject): Promise<PayoutRequestResponse> {
      return apiService.payouts.approvePayoutRequest({ id, approvePayoutRequestRequest: { amount } }).then((res) => {
        this.payouts[id] = res.data;
        this.pending--;
        this.updatedAt = Date.now();
        return res.data;
      });
    },
    async downloadPdf(id: number): Promise<Blob> {
      const response = await apiService.payouts.downloadPayoutRequestPdf({ id }, { responseType: 'arraybuffer' });
      return new Blob([response.data], { type: 'application/pdf' });
    },
    async createPayout(values: PayoutRequestRequest): Promise<PayoutRequestResponse> {
      return apiService.payouts.createPayoutRequest({ payoutRequestRequest: values }).then((res) => {
        this.payouts[res.data.id] = res.data;
        this.pending++;
        this.updatedAt = Date.now();
        return res.data;
      });
    },
    async fetchPending(): Promise<number> {
      return apiService.payouts.getAllPayoutRequests({ status: ['CREATED'], take: 0, skip: 0 }).then((res) => {
        this.pending = res.data._pagination.count;
        return this.pending;
      });
    },
  },
});
