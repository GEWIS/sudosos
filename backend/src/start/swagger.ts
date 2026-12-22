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
 * This is the module page of the swagger-service.
 *
 * @module internal/swagger
 */

import express from 'express';
import swaggerUi from 'swagger-ui-express';
import Config from '../config';
import { generateDocument } from '../openapi/document';

/**
 * Generates the OpenAPI specification. It only contains the controllers that are loaded.
 */
export function generateSpecification() {
  const { app } = Config.get();
  return generateDocument({
    info: {
      version: process.env.npm_package_version || 'v1.0.0',
      title: process.env.npm_package_name || 'SudoSOS',
      description: process.env.npm_package_description || 'SudoSOS',
    },
    servers: [{
      url: `${app.isProduction ? 'https' : 'http'}://${app.apiHost}${app.apiBasePath}`,
      description: app.isProduction ? 'Production server' : 'Development server',
    }],
  });
}

/**
 * Serves the OpenAPI specification on `/api-docs.json` and the Swagger UI on `/api-docs`.
 * @param app - The express application which will serve the specification.
 */
export default function serveSpecification(app: express.Application): void {
  const specification = generateSpecification();
  app.use('/api-docs.json', (_, res) => res.json(specification));
  app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(specification));
}
