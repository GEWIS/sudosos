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
 * An `OrganSetting` is one setting of an organ, stored as a key-value pair. An organ is a
 * {@link users!User | User} with type {@link users!UserType.ORGAN | ORGAN}.
 *
 * ### Keys
 * {@link IOrganSettings} lists the keys. Defaults are in `src/organ-settings/organ-settings-defaults.ts`.
 * - `theme`: the key of the theme the organ's members and points of sale use, or `null` for none.
 *   The backend does not know what a theme looks like. The frontends own the theme catalog and
 *   fall back to their default theme for a key they do not know.
 * - `themeTier`: how strongly the organ's theme is preferred when a user is a member of several
 *   organs with a theme. A `fraternity` theme wins over a `committee` theme.
 *
 * ### Where the settings are used
 * - Authentication responses list the theme of every organ of the user in `organBranding`.
 * - A point of sale without authentication uses the theme of its owner. See
 *   {@link internal/services!PointOfSaleService | PointOfSaleService}.
 *
 * An organ only has rows for settings that were changed. {@link OrganSettingsStore} fills in the
 * defaults. `GET /users/{id}/organ-settings` returns all settings of an organ.
 * `PATCH /users/{id}/organ-settings` updates the given keys. Only admins can use these endpoints.
 *
 * For API interactions, refer to the [Swagger Documentation](https://sudosos.gewis.nl/api/api-docs/#/users).
 *
 * @module internal/organ-settings
 * @mergeTarget
 */

import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm';
import BaseEntity from './base-entity';
import User from './user/user';

export const THEME_TIERS = ['fraternity', 'committee'] as const;

export type ThemeTier = typeof THEME_TIERS[number];

/**
 * Theme keys are lowercase slugs, like `grolsch-green`.
 */
export const THEME_KEY_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const THEME_KEY_MAX_LENGTH = 32;

export interface IOrganSettings {
  theme: string | null;
  themeTier: ThemeTier;
}

/**
 * Key-value store for organ-specific settings
 */
@Entity()
@Unique(['organId', 'key'])
@Index(['organId', 'key'])
export default class OrganSetting<T extends keyof IOrganSettings = keyof IOrganSettings> extends BaseEntity {
  @Column({
    type: 'integer',
    nullable: false,
  })
  public organId: number;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'organId' })
  public organ: User;

  @Column({
    type: 'varchar',
    length: 64,
    nullable: false,
  })
  public key: T;

  /**
   * JSON-stored value
   */
  @Column({
    type: 'text',
    nullable: true,
    transformer: {
      from(value: string | null): IOrganSettings[T] | null {
        if (value == null) return null;
        return JSON.parse(value);
      },
      to(value: IOrganSettings[T] | null | undefined): string | null {
        if (value == null) return null;
        return JSON.stringify(value);
      },
    },
  })
  public value: IOrganSettings[T];
}
