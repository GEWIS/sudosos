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
 * This is the module page of the put-file-in-response.
 *
 * @module internal/files
 */

import { Response } from 'express';
import mime from 'mime-types';
import BaseFile from '../entity/file/base-file';

/**
 * An attachment Content-Disposition header for a user-chosen file name. The quoted
 * `filename` gets an ASCII-only copy for old clients, and `filename*` the exact name, so
 * that quotes, line breaks or semicolons in the name cannot change the header.
 * @param downloadName - The name the browser should save the file as.
 */
export function attachmentDisposition(downloadName: string): string {
  const ascii = downloadName.replace(/[^\x20-\x7e]|["\\]/g, '_');
  const encoded = encodeURIComponent(downloadName)
    .replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export default function putFileInResponse(res: Response, file: BaseFile, data: Buffer) {
  res.setHeader('Content-Type', mime.lookup(file.location) || 'application/octet-stream');
  res.setHeader('Content-Length', data.byteLength.toString());
  res.setHeader('Content-Disposition', attachmentDisposition(file.downloadName));
  res.status(200);

  res.send(data);
}
