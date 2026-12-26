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
 * This is the module page of the point-of-sale-request-spec.
 *
 * @module internal/spec/point-of-sale-request-spec
 */

import {
  createArrayRule, isFail,
  Specification, toFail,
  toPass, validateSpecification,
  ValidationError,
} from '../../../helpers/specification-validation';
import { In } from 'typeorm';
import Container from '../../../entity/container/container';
import PointOfSale from '../../../entity/point-of-sale/point-of-sale';
import { BasePointOfSaleParams, CreatePointOfSaleParams, UpdatePointOfSaleParams } from '../point-of-sale-request';
import { ContainerParams } from '../container-request';
import stringSpec from './string-spec';
import {
  CONTAINER_NOT_PUBLIC,
  INVALID_CONTAINER_ID,
} from './validation-errors';
import { rolesCannotBeSystemDefault, rolesMustExist, userMustExist } from './general-validators';
import { baseContainerRequestSpec } from './container-request-spec';

/**
 * Tests if the given param is either a valid container ID or ContainerRequest
 * @param p
 */
async function validContainerRequestOrId(p: number | ContainerParams) {
  if (typeof p === 'number') {
    const product = await Container.findOne({ where: { id: p } });
    if (!product) return toFail(INVALID_CONTAINER_ID(p));
    return toPass(p);
  }
  return validateSpecification(p, baseContainerRequestSpec());
}

/**
 * Check that every container a point of sale gets is public or owned by the owner
 * of the point of sale.
 * @param containers - The containers in the request
 * @param posOwnerId - The owner of the point of sale
 */
async function containersAttachable(
  containers: (number | ContainerParams)[] | undefined, posOwnerId: number,
) {
  if (!Array.isArray(containers)) return toPass(containers);
  const ids = containers.filter((c): c is number => typeof c === 'number');
  if (ids.length === 0) return toPass(containers);

  const found = await Container.find({ where: { id: In(ids) }, relations: { owner: true } });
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

  const pointOfSale = await PointOfSale.findOne({ where: { id: p.id }, relations: { owner: true } });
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
  [stringSpec(), 'name', new ValidationError('Name:')],
  [[createArrayRule([validContainerRequestOrId])], 'containers', new ValidationError('Containers:')],
  [[rolesMustExist, rolesCannotBeSystemDefault], 'cashierRoleIds', new ValidationError('cashierRoleIds:')],
];

export function createPointOfSaleRequestSpecFactory(): Specification<CreatePointOfSaleParams, ValidationError> {
  return [
    ...(basePointOfSaleRequestSpec<CreatePointOfSaleParams>()),
    [[userMustExist], 'ownerId', new ValidationError('ownerId:')],
    createContainersAttachable,
  ];
}

export function updatePointOfSaleRequestSpecFactory(): Specification<UpdatePointOfSaleParams, ValidationError> {
  return [
    ...(basePointOfSaleRequestSpec<UpdatePointOfSaleParams>()),
    updateContainersAttachable,
  ];
}
