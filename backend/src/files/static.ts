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
 * This is the module page of the uploaded static files.
 *
 * @module internal/files
 */

import express from 'express';
import type { Application } from 'express';
import {
  BANNER_IMAGE_LOCATION,
  INVOICE_PDF_LOCATION,
  PAYOUT_REQUEST_PDF_LOCATION,
  PRODUCT_IMAGE_LOCATION,
  SELLER_PAYOUT_PDF_LOCATION,
  WRITE_OFF_PDF_LOCATION,
} from './storage';

const UPLOADED_FILE_ROUTES: ReadonlyArray<{ url: string, location: string }> = [
  { url: '/static/products', location: PRODUCT_IMAGE_LOCATION },
  { url: '/static/banners', location: BANNER_IMAGE_LOCATION },
  { url: '/static/invoices', location: INVOICE_PDF_LOCATION },
  { url: '/static/payouts', location: PAYOUT_REQUEST_PDF_LOCATION },
  { url: '/static/sellerPayouts', location: SELLER_PAYOUT_PDF_LOCATION },
  { url: '/static/writeOffs', location: WRITE_OFF_PDF_LOCATION },
];

/**
 * Mount the uploaded files under their public URLs in every environment.
 *
 * Production serves the same paths from the shared data volume through ingress,
 * so this keeps development and test environments on the same URL contract.
 */
export default function registerUploadedFileRoutes(app: Application): void {
  for (const { url, location } of UPLOADED_FILE_ROUTES) {
    app.use(url, express.static(location));
  }
}
