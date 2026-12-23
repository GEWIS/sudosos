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
 * @module internal/swagger
 */

import { randomUUID } from 'crypto';
import { promises as fs } from 'fs';
import * as path from 'path';
import express from 'express';
import swaggerUi from 'swagger-ui-express';
import Validator, { SwaggerSpecification } from 'swagger-model-validator';
import expressJSDocSwagger from 'express-jsdoc-swagger';
import { Logger } from 'log4js';
import Config from '../config';
import { getConfiguredLogger } from '../helpers/logging';

export default class Swagger {
  private static logger: Logger;

  /**
   * Generate Swagger specification on-demand and serve it.
   * @param app - The express application to mount on.
   * @param filesPattern - Glob pattern to find your jsdoc files
   * @returns The generated Swagger specification with the model validator attached.
   */
  public static generateSpecification(app: express.Application, filesPattern: string[]): Promise<SwaggerSpecification> {
    const config = Config.get();
    Swagger.logger ??= getConfiguredLogger('SwaggerGenerator');
    return new Promise((resolve, reject) => {
      const options = {
        info: {
          version: process.env.npm_package_version ? process.env.npm_package_version : 'v1.0.0',
          title: process.env.npm_package_name ? process.env.npm_package_name : 'SudoSOS',
          description: process.env.npm_package_description ? process.env.npm_package_description : 'SudoSOS',
        },
        'schemes': [
          'http',
          'https',
        ],
        servers: [
          {
            url: `http://${config.app.apiHost}${config.app.apiBasePath}`,
            description: 'Development server',
          },
        ],
        security: {
          JWT: {
            type: 'http',
            scheme: 'bearer',
            bearerFormat: 'JWT',
          },
        },
        baseDir: __dirname,
        filesPattern,
        exposeApiDocs: true,
        apiDocsPath: '/api-docs.json',
      };

      const instance = expressJSDocSwagger(app)(options);

      instance.on('finish', (swaggerObject) => {
        Swagger.logger.trace('swagger.generate.finished');

        // Fix express-jsdoc-swagger bug: enum is emitted on the array schema instead of on items,
        // which causes openapi-generator-cli to ignore the enum values for array item typing.
        for (const swaggerPath of Object.values(swaggerObject.paths ?? {})) {
          for (const operation of Object.values(swaggerPath)) {
            for (const param of (operation as any)?.parameters ?? []) {
              const schema = param?.schema;
              if (schema?.type === 'array' && schema.enum && schema.items && !schema.items.enum) {
                schema.items.enum = schema.enum;
                delete schema.enum;
              }
            }
          }
        }

        new Validator(swaggerObject);
        instance.removeAllListeners();
        resolve(swaggerObject);
      });

      instance.on('error', (error) => {
        Swagger.logger.error('swagger.generate.failed', error);
        instance.removeAllListeners();
        reject(error);
      });
    });
  }

  /**
   * Writes the specification to `out/swagger.json`. The file is replaced in one step, because
   * other processes, such as parallel test workers, can read it at the same time.
   */
  private static async writeSpecification(specification: SwaggerSpecification): Promise<void> {
    const file = path.join(process.cwd(), 'out/swagger.json');
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
      await fs.writeFile(temporary, JSON.stringify(specification), { encoding: 'utf-8' });
      await fs.rename(temporary, file);
    } catch (e) {
      Swagger.logger.error('swagger.write.failed', e);
    }
  }

  /**
   * Imports a pre-generated Swagger specification file.
   * @param file - The path to the Swagger JSON file.
   */
  public static async importSpecification(file = 'out/swagger.json'): Promise<SwaggerSpecification> {
    const contents = await fs.readFile(file, 'utf-8');
    const swaggerSpec = JSON.parse(contents);

    new Validator(swaggerSpec);
    return swaggerSpec;
  }

  /**
   * Initializes the Swagger specification for the current environment and serves it.
   * In production or compiled JavaScript it imports a pre-generated specification;
   * otherwise it generates one on demand and writes it to `out/swagger.json`.
   * @param app - The express application which will serve the specification.
   */
  public static async initialize(app: express.Application): Promise<SwaggerSpecification> {
    const config = Config.get();
    // When running compiled JS (not ts-node), there are no .ts source files for the spec
    // generator to scan, so we must always import a pre-generated spec. In ts-node mode,
    // only do so in production so developers get a live-generated spec locally.
    const isCompiledJs = __filename.endsWith('.js');
    if (isCompiledJs || config.app.isProduction) {
      const specification = await Swagger.importSpecification();
      specification.info = {
        version: process.env.npm_package_version ? process.env.npm_package_version : 'v1.0.0',
        title: process.env.npm_package_name ? process.env.npm_package_name : 'SudoSOS',
        description: process.env.npm_package_description ? process.env.npm_package_description : 'SudoSOS',
      };
      specification.servers = [
        {
          url: `https://${config.app.apiHost}${config.app.apiBasePath}`,
          description: 'Production server',
        },
      ];
      app.use('/api-docs.json', (_, res) => res.json(specification));
      app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(specification));
      return specification;
    }

    const specification = await Swagger.generateSpecification(app, [
      '../controller/*.ts',
      '../helpers/pagination.ts',

      '../controller/request/*.ts',
      '../controller/response/*.ts',
      '../controller/response/**/*.ts',
      '../gewis/controller/**/*.ts',
    ]);
    await Swagger.writeSpecification(specification);
    return specification;
  }
}

if (require.main === module) {
  const app = express();

  void fs.mkdir('out', { recursive: true })
    .then(async () => { await Swagger.initialize(app); });
}
