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
 * This is the module page of the rbac-error.
 *
 * @module internal/errors
 */

export const RBAC_ERROR_CODES = [
  'ROLE_NOT_FOUND',
  'PERMISSION_NOT_FOUND',
  'SYSTEM_DEFAULT_ROLE',
  'DUPLICATE_PERMISSIONS',
  'INVALID_ROLE_NAME',
  'DUPLICATE_ROLE_NAME',
  'RESERVED_ROLE_NAME',
  'INVALID_PERMISSION',
  'UNKNOWN_PERMISSION',
  'ROLE_ESCALATION',
  'ROLE_MANAGEMENT_LOCKOUT',
] as const;

export type RbacErrorCode = typeof RBAC_ERROR_CODES[number];

export const RBAC_ASSIGNMENT_ERROR_CODES = [
  'USER_NOT_FOUND',
  'ROLE_NOT_FOUND',
  'SYSTEM_DEFAULT_ROLE',
  'ROLE_ESCALATION',
  'ROLE_MANAGEMENT_LOCKOUT',
] as const;

export type RbacAssignmentErrorCode = typeof RBAC_ASSIGNMENT_ERROR_CODES[number];

const rbacErrorCodeSet = new Set<string>(RBAC_ERROR_CODES);
const rbacAssignmentErrorCodeSet = new Set<string>(RBAC_ASSIGNMENT_ERROR_CODES);

/**
 * A rejected RBAC write. Carries the machine-readable code and HTTP status the
 * controller answers with.
 */
export class RbacError<Code extends string = RbacErrorCode | RbacAssignmentErrorCode> extends Error {
  public constructor(
    public readonly code: Code,
    message: string,
    public readonly status: 400 | 403 | 404 | 409,
  ) {
    super(message);
    this.name = 'RbacError';
  }
}

/**
 * Narrow an unknown error to an {@link RbacError} carrying a code valid for
 * `RbacErrorResponse`.
 */
export function isRbacWriteError(error: unknown): error is RbacError<RbacErrorCode> {
  return error instanceof RbacError && rbacErrorCodeSet.has(error.code);
}

/**
 * Narrow an unknown error to an {@link RbacError} carrying a code valid for
 * role-assignment endpoints on `UserController`.
 */
export function isRbacAssignmentError(error: unknown): error is RbacError<RbacAssignmentErrorCode> {
  return error instanceof RbacError && rbacAssignmentErrorCodeSet.has(error.code);
}
