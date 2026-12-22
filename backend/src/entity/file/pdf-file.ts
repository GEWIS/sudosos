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
 * This is the module page of pdf-file.
 *
 * @module internal/files
 */

import { Column, Entity } from 'typeorm';
import BaseFile from './base-file';

/**
 * @typedef {BaseFile} Pdf
 */
@Entity()
export default class Pdf extends BaseFile {
  /** Hash of the printed parameters. A document that changed in something else keeps its pdf. */
  @Column()
  public hash: string;

  /** The `version` of the document this pdf shows. The pdf with the highest one is the current pdf. */
  @Column({ type: 'integer' })
  public documentVersion: number;
}

