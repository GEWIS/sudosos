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
 * @module internal/errors
 */

export type VatGroupNotDeletableCode = 'VAT_GROUP_IN_USE' | 'VAT_GROUP_CONFIGURED';

/**
 * Thrown when a VAT group cannot be deleted: a product still uses it, or it is the high VAT
 * group in the server settings.
 * Carries the machine-readable code the controller answers with.
 */
export class VatGroupNotDeletableError extends Error {
  constructor(public readonly code: VatGroupNotDeletableCode, message: string) {
    super(message);
    this.name = 'VatGroupNotDeletableError';
  }
}
