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
 * A `UserSetting` is one preference of a {@link users!User | User}, stored as a key-value pair.
 * The frontends use these settings; the backend only stores them.
 *
 * ### Keys
 * {@link IUserSettings} lists the keys. Defaults are in `src/user-settings/user-settings-defaults.ts`.
 * - `betaEnabled`: whether the user opted in to dashboard beta features.
 * - `dashboardTheme`: the organ theme the dashboard shows, as a {@link DashboardTheme}.
 * - `language`: the preferred language, one of {@link SUPPORTED_LANGUAGES}.
 * - `themeChoice`: the theme the user picked in the wallet, as a {@link ThemeChoice}. `auto` lets
 *   the frontend pick the theme of the user's organs; `default` is the plain SudoSOS theme; `organ`
 *   is the theme of the organ in `organId`. The frontend falls back to `auto` when the user is no
 *   longer a member of that organ. The legacy dashboard uses `dashboardTheme` instead.
 *
 * A user only has rows for settings they changed. {@link UserSettingsStore} fills in the defaults.
 * `GET /users/{id}/settings` returns all settings. `PATCH /users/{id}/settings` updates the given
 * keys.
 *
 * For API interactions, refer to the [Swagger Documentation](https://sudosos.gewis.nl/api/api-docs/#/users).
 *
 * @module internal/user-settings
 * @mergeTarget
 */

import { Column, Entity, Index, JoinColumn, ManyToOne, Unique } from 'typeorm';
import BaseEntity from './base-entity';
import User from './user/user';

export interface DashboardTheme {
  organId: number;
  organName: string;
}

export const THEME_CHOICE_MODES = ['auto', 'default', 'organ'] as const;

export type ThemeChoiceMode = typeof THEME_CHOICE_MODES[number];

export interface ThemeChoice {
  mode: ThemeChoiceMode;
  organId?: number;
}

export const SUPPORTED_LANGUAGES = ['nl-NL', 'en-US'] as const;

export type SupportedLanguage = typeof SUPPORTED_LANGUAGES[number];

export interface IUserSettings {
  betaEnabled: boolean;
  dashboardTheme: DashboardTheme | null;
  language: SupportedLanguage | undefined;
  themeChoice: ThemeChoice;
}

/**
 * Key-value store for user-specific settings
 */
@Entity()
@Unique(['userId', 'key'])
@Index(['userId', 'key'])
export default class UserSetting<T extends keyof IUserSettings = keyof IUserSettings> extends BaseEntity {
  @Column({
    type: 'integer',
    nullable: false,
  })
  public userId: number;

  @ManyToOne(() => User, { nullable: false, onDelete: 'CASCADE' })
  @JoinColumn({ name: 'userId' })
  public user: User;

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
      from(value: string | null): IUserSettings[T] | null {
        if (value == null) return null;
        return JSON.parse(value);
      },
      to(value: IUserSettings[T] | null | undefined): string | null {
        if (value == null) return null;
        return JSON.stringify(value);
      },
    },
  })
  public value: IUserSettings[T];
}
