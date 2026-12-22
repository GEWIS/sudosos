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
 * Documents controller handlers in the OpenAPI specification.
 *
 * @module internal/openapi
 */

import type { Response } from 'express';
import { z } from 'zod';
import type { ApiTag } from './tags';

/**
 * A response without a body (description only), or a body with its description. The content
 * type defaults to `application/json`.
 */
type ResponseDoc = string | readonly [schema: z.ZodType, description: string, contentType?: string];
export type ResponseDocs = Record<number, ResponseDoc>;

/** The contents of a file that is sent as the response body. */
export const FileContents = z.custom<Buffer>().meta({ type: 'string' });

interface RequestBodyDoc {
  schema: z.ZodType;
  description?: string;
  /** Defaults to true. */
  required?: boolean;
  /** Defaults to `application/json`. */
  contentType?: string;
}

export interface OperationDoc<R extends ResponseDocs> {
  method: 'get' | 'post' | 'patch' | 'put' | 'delete';
  /** The path below the API base path, with parameters in braces: `/banners/{id}`. */
  path: string;
  /** Unique name of the operation. The generated clients use it as the method name. */
  operationId: string;
  summary: string;
  description?: string;
  tag: ApiTag;
  params?: z.ZodRawShape;
  query?: z.ZodRawShape;
  headers?: z.ZodRawShape;
  body?: RequestBodyDoc;
  responses: R;
  /** Whether the operation can be called without a token. */
  public?: boolean;
}

/** The operations of all loaded controllers. */
export const operations: OperationDoc<ResponseDocs>[] = [];

type DocumentedBody<R extends ResponseDocs> = {
  [Status in keyof R]: R[Status] extends readonly [infer Schema extends z.ZodType, string, string?]
    ? z.output<Schema> : never
}[keyof R];

type IsAny<T> = 0 extends 1 & T ? true : false;

type CheckedBody<Body, Documented> = IsAny<Body> extends true
  ? { error: 'Type the response parameter as Response<Body>, or Response<never> without a body' }
  : [Body] extends [Documented] ? unknown : { error: 'The response body is not documented', body: Body };

type DocumentedHandler<R extends ResponseDocs> = <Body>(
  target: object,
  key: string,
  handler: TypedPropertyDescriptor<(req: any, res: Response<Body>) => Promise<void> | void>
  & CheckedBody<Body, DocumentedBody<R>>,
) => void;

/**
 * Documents a controller handler. The handler has to type its response as `Response<Body>`,
 * and does not compile when `Body` is not one of the documented response bodies.
 */
export function Operation<const R extends ResponseDocs>(doc: OperationDoc<R>): DocumentedHandler<R> {
  return () => {
    operations.push(doc);
  };
}
