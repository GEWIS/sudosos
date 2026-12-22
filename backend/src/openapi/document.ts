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
 * Generates the OpenAPI specification from the documented operations and their Zod schemas.
 *
 * @module internal/openapi
 */

import { z } from 'zod';
import { OperationDoc, operations, ResponseDocs } from './operation';
import { API_TAGS } from './tags';

type JsonSchema = z.core.JSONSchema.BaseSchema;

interface DocumentInfo {
  info: { title: string, version: string, description: string };
  servers: { url: string, description: string }[];
}

/**
 * Converts schemas to OpenAPI in a single pass, so that every named schema (`.meta({ id })`)
 * that they use ends up in the components exactly once.
 */
class SchemaCollector {
  private readonly shape: Record<string, z.ZodType> = {};

  private converted: JsonSchema;

  /** Adds a schema, and returns the key to read the result with. */
  public add(schema: z.ZodType): string {
    const key = String(Object.keys(this.shape).length);
    this.shape[key] = schema;
    return key;
  }

  /** Converts everything that was added, and returns the named schemas. */
  public convert(): Record<string, JsonSchema> {
    const json = JSON.stringify(z.toJSONSchema(z.object(this.shape), {
      target: 'openapi-3.0',
      io: 'input',
      unrepresentable: 'any',
      override: ({ jsonSchema }) => {
        // `z.int()` is limited to the integers that JavaScript can represent.
        if (jsonSchema.minimum === Number.MIN_SAFE_INTEGER) delete jsonSchema.minimum;
        if (jsonSchema.maximum === Number.MAX_SAFE_INTEGER) delete jsonSchema.maximum;
      },
    }));
    this.converted = JSON.parse(json.replaceAll('"#/definitions/', '"#/components/schemas/'));

    // A recursive field can end up in an unnamed definition (`__schema0`). Put it back in place.
    const named = Object.entries(this.converted.definitions as Record<string, JsonSchema>)
      .filter(([name]) => !name.startsWith('__schema'));
    named.forEach(([, schema]) => {
      const properties = (schema.properties ?? {}) as Record<string, JsonSchema>;
      Object.entries(properties).forEach(([key, field]) => {
        const name = field.$ref?.split('/').pop();
        if (name?.startsWith('__schema')) properties[key] = (this.converted.definitions as Record<string, JsonSchema>)[name];
      });
    });
    return Object.fromEntries(named);
  }

  public get(key: string): JsonSchema {
    return this.converted.properties[key] as JsonSchema;
  }

  public isRequired(key: string): boolean {
    return this.converted.required?.includes(key) ?? false;
  }
}

/**
 * Adds the schemas of an operation to the collector.
 * @returns a function that builds the operation once the schemas are converted.
 */
function prepareOperation(doc: OperationDoc<ResponseDocs>, schemas: SchemaCollector) {
  const parameters = Object.entries({ path: doc.params, query: doc.query, header: doc.headers })
    .flatMap(([location, shape]) => Object.entries(shape ?? {})
      .map(([name, schema]) => ({ in: location, name, key: schemas.add(schema as z.ZodType) })));
  const body = doc.body && { ...doc.body, key: schemas.add(doc.body.schema) };
  const responses = Object.entries(doc.responses).map(([status, response]) => {
    if (typeof response === 'string') return { status, description: response };
    const [schema, description, contentType = 'application/json'] = response;
    return { status, description, contentType, key: schemas.add(schema) };
  });

  return () => ({
    operationId: doc.operationId,
    summary: doc.summary,
    description: doc.description,
    tags: [doc.tag],
    security: doc.public ? [] : [{ JWT: [] as string[] }],
    parameters: parameters.map(({ key, ...parameter }) => {
      const { description, ...schema } = schemas.get(key);
      return { ...parameter, required: schemas.isRequired(key), description, schema };
    }),
    requestBody: body && {
      description: body.description,
      required: body.required ?? true,
      content: { [body.contentType ?? 'application/json']: { schema: schemas.get(body.key) } },
    },
    responses: Object.fromEntries(responses.map(({ status, description, contentType, key }) => [status, {
      description,
      content: contentType && { [contentType]: { schema: schemas.get(key) } },
    }])),
  });
}

/**
 * Generates the specification of all operations whose controllers are loaded.
 */
export function generateDocument({ info, servers }: DocumentInfo) {
  const schemas = new SchemaCollector();
  const prepared = operations.map((doc) => ({ doc, build: prepareOperation(doc, schemas) }));
  const components = schemas.convert();

  const paths: Record<string, Record<string, ReturnType<ReturnType<typeof prepareOperation>>>> = {};
  prepared.forEach(({ doc, build }) => {
    paths[doc.path] ??= {};
    paths[doc.path][doc.method] = build();
  });

  return {
    openapi: '3.0.0',
    info,
    servers,
    security: [{ JWT: [] as string[] }],
    tags: Object.entries(API_TAGS).map(([name, description]) => ({ name, description })),
    paths,
    components: {
      schemas: components,
      securitySchemes: { JWT: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    },
  };
}
