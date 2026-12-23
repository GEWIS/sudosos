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
 * @module helpers
 */

/**
 * To allow for nested errors we need the notation of traversing through errors.
 * The abstraction is that we have a 'Joinable' such that items can be combined.
 */
export interface Joinable {
  value: any,

  join(right: Joinable): Joinable
}

/**
 * The ValidationError combines itself by simply concatenating the string values.
 */
export class ValidationError implements Joinable {
  value: string;

  constructor(message: string) {
    this.value = message;
  }

  join(right: ValidationError): ValidationError {
    if (this.value.length > 0) {
      this.value += ` ${right.value}`;
    } else {
      this.value = right.value;
    }
    return this;
  }
}

export type Fail<F> = { fail: F };
export type Pass<P> = { pass: P };
export type Either<F, P> = Fail<F> | Pass<P>;
export type ValidationRule<T, F> = (val: T) => Either<F, T> | Promise<Either<F, T>>;
export type SubSpecification<T, F> = [Specification<T[any], F>, keyof T, F];
export type Specification<T, F> = (ValidationRule<T, F> | SubSpecification<T, F>)[];

export function isFail<L, R>(value: Either<L, R>): value is Fail<L> {
  return 'fail' in value;
}

export function isPass<L, R>(value: Either<L, R>): value is Pass<R> {
  return 'pass' in value;
}

export function toFail<L>(fail: L): Fail<L> {
  return { fail };
}

export function toPass<R>(pass: R): Pass<R> {
  return { pass };
}

/**
 * Validates `target` against the given specifications in order, stops at the
 * first failure and returns the target when all pass.
 */
export async function validateSpecification<T, F extends Joinable>(target: T,
  specifications: Specification<T, F>): Promise<Either<Joinable, T>> {
  for (let i = 0; i < specifications.length; i += 1) {
    const spec = specifications[i];
    if (Array.isArray(spec)) {
      const [subSpec, property, trace] = spec as SubSpecification<T, F>;
      const result = await validateSpecification(target[property], subSpec);

      if (isFail(result)) {
        return toFail(trace.join(result.fail));
      }
    } else {
      const result = await spec(target);
      if (isFail(result)) return result;
    }
  }
  return toPass(target);
}

/**
 * Creates a validation rule that checks every element of an array against
 * `spec`. A missing array passes.
 */
export function createArrayRule<T>(spec: Specification<T, Joinable>)
: ValidationRule<T[], Joinable> {
  async function arrayTest(array: T[]): Promise< Fail<Joinable> | Pass<T[]>> {
    if (!array) return toPass(array);

    for (let i = 0; i < array.length; i++) {
      const valid = await validateSpecification(array[i], spec);
      if (isFail(valid)) return valid;
    }

    return toPass(array);
  }
  return arrayTest;
}
