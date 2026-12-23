/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */

/**
 * This is the module page of the organ-settings store.
 *
 * @module internal/organ-settings
 */

import { In } from 'typeorm';
import WithManager, { runInTransaction } from '../database/with-manager';
import OrganSetting, { IOrganSettings } from '../entity/organ-setting';
import OrganSettingsDefaults from './organ-settings-defaults';
import { OrganBrandingResponse, OrganSettingsResponse } from '../controller/response/organ-settings-response';
import User from '../entity/user/user';
import AuditService from '../service/audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';

/**
 * The theme of one organ, as shown to the organ's members and on its points of sale.
 */
export interface OrganBranding {
  organId: number;
  theme: string;
  themeTier: IOrganSettings['themeTier'];
}

export type OrganSettingsUpdate = { [K in keyof IOrganSettings]?: IOrganSettings[K] | null };

/**
 * Store of organ-specific settings, which are key-value pairs stored in the database.
 * Like UserSettingsStore, this always queries the database so settings are up-to-date.
 */
export default class OrganSettingsStore extends WithManager {
  /**
   * Get all settings of an organ. Returns defaults for settings that don't exist or are null.
   * @param organId - The ID of the organ
   */
  public async getAllSettings(organId: number): Promise<IOrganSettings> {
    const settings = await this.manager.find(OrganSetting, { where: { organId } });
    const result: IOrganSettings = { ...OrganSettingsDefaults };

    settings.forEach((setting) => {
      if (setting.value != null) {
        (result as Record<keyof IOrganSettings, unknown>)[setting.key] = setting.value;
      }
    });

    return result;
  }

  /**
   * Update or create a single organ setting without writing an audit entry. If value is null,
   * the row is deleted, so the default applies again.
   * @param organId - The ID of the organ
   * @param key - The setting key
   * @param value - The setting value
   */
  private async setSetting<T extends keyof IOrganSettings>(
    organId: number, key: T, value: IOrganSettings[T] | null,
  ): Promise<void> {
    const setting = await this.manager.findOne(OrganSetting, { where: { organId, key } });

    if (value == null) {
      if (setting) await this.manager.remove(setting);
      return;
    }

    if (setting) {
      setting.value = value;
      await this.manager.save(setting);
      return;
    }

    await this.manager.save(this.manager.create(OrganSetting, { organId, key, value }));
  }

  /**
   * Update multiple organ settings at once. Undefined values are ignored; null values reset the
   * setting to its default. The changed settings are recorded in the audit log.
   * @param organId - The ID of the organ
   * @param settings - Partial settings object with key-value pairs to update
   * @param actor - The user changing the settings, recorded in the audit log.
   */
  public async setSettings(organId: number, settings: OrganSettingsUpdate, actor: User): Promise<void> {
    return runInTransaction(this.manager, async (manager) => {
      const store = new OrganSettingsStore(manager);
      const before = await store.getAllSettings(organId);
      const entries = Object.entries(settings) as [keyof IOrganSettings, IOrganSettings[keyof IOrganSettings] | null][];
      for (const [key, value] of entries) {
        if (value === undefined) continue;
        await store.setSetting(organId, key, value);
      }

      const after = await store.getAllSettings(organId);
      const changes = AuditService.diff({ ...before }, { ...after });
      if (changes) {
        await new AuditService(manager).log(actor, {
          action: AuditAction.ORGAN_UPDATE_SETTINGS,
          entityType: AuditEntityType.USER,
          entityId: organId,
          changes,
        });
      }
    });
  }

  /**
   * Get the branding of the given organs in one query. Organs without a theme are left out.
   * @param organIds - The IDs of the organs
   * @returns The branding of each organ with a theme, sorted by organ ID
   */
  public async getBranding(organIds: number[]): Promise<OrganBranding[]> {
    if (organIds.length === 0) return [];

    const rows = await this.manager.find(OrganSetting, {
      where: { organId: In(organIds), key: In(['theme', 'themeTier']) },
    });

    const branding = new Map<number, Partial<IOrganSettings>>();
    rows.forEach((row) => {
      if (row.value == null) return;
      const entry = branding.get(row.organId) ?? {};
      (entry as Record<keyof IOrganSettings, unknown>)[row.key] = row.value;
      branding.set(row.organId, entry);
    });

    return Array.from(branding.entries())
      .filter(([, entry]) => entry.theme != null)
      .map(([organId, entry]) => ({
        organId,
        theme: entry.theme as string,
        themeTier: entry.themeTier ?? OrganSettingsDefaults.themeTier,
      }))
      .sort((a, b) => a.organId - b.organId);
  }

  /**
   * Convert IOrganSettings to OrganSettingsResponse
   * @param settings - The organ settings to convert
   */
  public static asOrganSettingsResponse(settings: IOrganSettings): OrganSettingsResponse {
    return {
      theme: settings.theme,
      themeTier: settings.themeTier,
    };
  }

  /**
   * Convert OrganBranding to OrganBrandingResponse
   * @param branding - The branding to convert
   */
  public static asOrganBrandingResponse(branding: OrganBranding): OrganBrandingResponse {
    return {
      organId: branding.organId,
      theme: branding.theme,
      themeTier: branding.themeTier,
    };
  }
}
