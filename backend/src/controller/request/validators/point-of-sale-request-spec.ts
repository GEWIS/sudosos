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
 * @module internal/spec/point-of-sale-request-spec
 */

import {
  createArrayRule, isFail,
  Specification, toFail,
  toPass,
  ValidationError,
} from '../../../helpers/specification-validation';
import {
  BasePointOfSaleParams,
  CreatePointOfSaleParams,
  UpdatePointOfSaleParams,
  UpdatePointOfSaleWithRevisionParams,
} from '../point-of-sale-request';
import { catalogNameSpec } from './string-spec';
import {
  CONTAINER_NOT_PUBLIC,
  INVALID_CONTAINER_ID,
  INVALID_THEME_KEY,
} from './validation-errors';
import { ownerIsOrgan, rolesCannotBeSystemDefault, rolesMustExist } from './general-validators';
import ContainerService from '../../../service/container-service';
import PointOfSaleService from '../../../service/point-of-sale-service';
import { THEME_KEY_MAX_LENGTH, THEME_KEY_PATTERN } from '../../../entity/organ-setting';

/**
 * Tests if the given param is the ID of an existing container
 * @param p - The ID. Can be null, because the Swagger validation lets null array items through.
 */
async function validContainerId(p: number | null) {
  const container = p === null ? undefined : await new ContainerService().getContainerById(p);
  if (!container) return toFail(INVALID_CONTAINER_ID(p));
  return toPass(p);
}

/**
 * Only the format is checked: the frontends own the theme catalog.
 */
function validThemeKey(p: string | null | undefined) {
  if (p == null || (p.length <= THEME_KEY_MAX_LENGTH && THEME_KEY_PATTERN.test(p))) return toPass(p);
  return toFail(INVALID_THEME_KEY());
}

/**
 * Check that every container a point of sale gets is public or owned by the owner
 * of the point of sale.
 * @param containers - The containers in the request
 * @param posOwnerId - The owner of the point of sale
 */
async function containersAttachable(containers: number[], posOwnerId: number) {
  if (containers.length === 0) return toPass(containers);

  const found = await new ContainerService().getContainersByIds(containers);
  const notAttachable = found.find((c) => !c.public && c.owner.id !== posOwnerId);
  if (notAttachable) return toFail(CONTAINER_NOT_PUBLIC(notAttachable.id));
  return toPass(containers);
}

async function createContainersAttachable<T extends CreatePointOfSaleParams>(p: T) {
  const result = await containersAttachable(p.containers, p.ownerId);
  return isFail(result) ? toFail(new ValidationError('Containers:').join(result.fail)) : toPass(p);
}

async function updateContainersAttachable<T extends UpdatePointOfSaleParams>(p: T) {
  if (p.id == null || Number.isNaN(p.id)) return toPass(p);

  const pointOfSale = await new PointOfSaleService().getSinglePointOfSale(p.id);
  // A missing point of sale is reported as a 404 by the controller.
  if (!pointOfSale) return toPass(p);

  const result = await containersAttachable(p.containers, pointOfSale.owner.id);
  return isFail(result) ? toFail(new ValidationError('Containers:').join(result.fail)) : toPass(p);
}

/**
 * Specification of a basePointOfSale
 * Again we use a function since otherwise it tends to reuse internal ValidationErrors.
 */
const basePointOfSaleRequestSpec:<T extends BasePointOfSaleParams>() =>
Specification<T, ValidationError> = () => [
  [catalogNameSpec(), 'name', new ValidationError('Name:')],
  [[createArrayRule([validContainerId])], 'containers', new ValidationError('Containers:')],
  [[rolesMustExist, rolesCannotBeSystemDefault], 'cashierRoleIds', new ValidationError('cashierRoleIds:')],
  [[validThemeKey], 'themeOverride', new ValidationError('themeOverride:')],
];

export function createPointOfSaleRequestSpecFactory(): Specification<CreatePointOfSaleParams, ValidationError> {
  return [
    ...(basePointOfSaleRequestSpec<CreatePointOfSaleParams>()),
    [[ownerIsOrgan], 'ownerId', new ValidationError('ownerId:')],
    createContainersAttachable,
  ];
}

export function updatePointOfSaleRequestSpecFactory(): Specification<UpdatePointOfSaleWithRevisionParams, ValidationError> {
  return [
    ...(basePointOfSaleRequestSpec<UpdatePointOfSaleWithRevisionParams>()),
    updateContainersAttachable,
  ];
}
