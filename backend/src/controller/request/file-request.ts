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
 * This is the module page of the file-request.
 *
 * @module internal/files
 */

import { z } from 'zod';

export const FileRequest = z.object({
  file: z.string().meta({ description: 'The file to upload', format: 'binary' }),
}).meta({ id: 'FileRequest', description: 'Multipart body for image uploads. The file goes in the `file` form field. `format: binary` is how OpenAPI 3 describes a file in multipart/form-data.' });
export type FileRequest = z.infer<typeof FileRequest>;
