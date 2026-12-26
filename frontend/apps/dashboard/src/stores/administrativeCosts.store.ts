import { defineStore } from 'pinia';
import type {
  BaseInactiveAdministrativeCostResponse,
  CreateInactiveAdministrativeCostRequest,
  HandoutInactiveAdministrativeCostsRequest,
  UserToInactiveAdministrativeCostResponse,
} from '@gewis/sudosos-client';
import { fetchAllPages } from '@sudosos/sudosos-frontend-common';
import ApiService from '@/services/ApiService';

interface AdministrativeCostsState {
  costs: BaseInactiveAdministrativeCostResponse[];
  pagination: {
    take: number;
    skip: number;
    count: number;
  };
  isLoading: boolean;
  isDeleteLoading: boolean;
  isCreateLoading: boolean;
  isNotifyLoading: boolean;
  isHandoutLoading: boolean;
  eligibleUsers: UserToInactiveAdministrativeCostResponse[];
  isEligibleUsersLoading: boolean;
}

export const useAdministrativeCostsStore = defineStore('administrativeCosts', {
  state: (): AdministrativeCostsState => ({
    costs: [],
    pagination: {
      take: 10,
      skip: 0,
      count: 0,
    },
    isLoading: false,
    isDeleteLoading: false,
    isCreateLoading: false,
    isNotifyLoading: false,
    isHandoutLoading: false,
    eligibleUsers: [],
    isEligibleUsersLoading: false,
  }),

  actions: {
    async fetchCosts(filters?: {
      fromId?: number;
      inactiveAdministrativeCostId?: number;
      take?: number;
      skip?: number;
    }) {
      this.isLoading = true;
      try {
        const response = await ApiService.inactiveAdministrativeCosts.getAllInactiveAdministrativeCosts({
          fromId: filters?.fromId,
          inactiveAdministrativeCostId: filters?.inactiveAdministrativeCostId,
        });
        const data = response.data;
        this.costs = data.records || [];
        this.pagination = {
          take: data._pagination?.take || filters?.take || 10,
          skip: data._pagination?.skip || filters?.skip || 0,
          count: data._pagination?.count || 0,
        };
      } finally {
        this.isLoading = false;
      }
    },

    async fetchCost(id: number): Promise<BaseInactiveAdministrativeCostResponse> {
      const response = await ApiService.inactiveAdministrativeCosts.getInactiveAdministrativeCosts({ id });
      return response.data;
    },

    async createCost(
      request: CreateInactiveAdministrativeCostRequest,
    ): Promise<BaseInactiveAdministrativeCostResponse> {
      this.isCreateLoading = true;
      try {
        const response = await ApiService.inactiveAdministrativeCosts.createInactiveAdministrativeCosts({
          createInactiveAdministrativeCostRequest: request,
        });
        return response.data;
      } finally {
        this.isCreateLoading = false;
      }
    },

    async deleteCost(id: number): Promise<void> {
      this.isDeleteLoading = true;
      try {
        await ApiService.inactiveAdministrativeCosts.deleteInactiveAdministrativeCost({ id });
      } finally {
        this.isDeleteLoading = false;
      }
    },

    async fetchEligibleUsers(notification: boolean): Promise<UserToInactiveAdministrativeCostResponse[]> {
      this.isEligibleUsersLoading = true;
      try {
        this.eligibleUsers = await fetchAllPages<UserToInactiveAdministrativeCostResponse>((take, skip) =>
          ApiService.inactiveAdministrativeCosts.getInactiveAdministrativeCostsEligibleUsers({
            notification,
            take,
            skip,
          }),
        );
        return this.eligibleUsers;
      } finally {
        this.isEligibleUsersLoading = false;
      }
    },

    async notifyUsers(request: HandoutInactiveAdministrativeCostsRequest): Promise<void> {
      this.isNotifyLoading = true;
      try {
        await ApiService.inactiveAdministrativeCosts.notifyInactiveAdministrativeCostsUsers({
          handoutInactiveAdministrativeCostsRequest: request,
        });
      } finally {
        this.isNotifyLoading = false;
      }
    },

    async handoutCosts(request: HandoutInactiveAdministrativeCostsRequest): Promise<void> {
      this.isHandoutLoading = true;
      try {
        await ApiService.inactiveAdministrativeCosts.handoutInactiveAdministrativeCostsUsers({
          handoutInactiveAdministrativeCostsRequest: request,
        });
      } finally {
        this.isHandoutLoading = false;
      }
    },
  },
});
