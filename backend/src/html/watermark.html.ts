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
 * Diagonal watermark shared by PDF templates, e.g. CANCELLED on a voided
 * document. The CSS fixes the stamp to the centre of every page.
 */

import { escapeHtml } from './escape';

export const WATERMARK_CSS = `
  .watermark { position:fixed; top:50%; left:50%; transform:translate(-50%, -50%) rotate(-35deg); font-size:84pt; font-weight:800; letter-spacing:12px; color:rgba(185, 28, 28, 0.18); pointer-events:none; white-space:nowrap; z-index:1000; text-transform:uppercase }`;

/**
 * Render the watermark element, or an empty string when there is no text.
 * The text is escaped here, so callers pass it raw.
 */
export function watermarkHtml(text?: string): string {
  if (!text) return '';
  return `<div class="watermark">${escapeHtml(text)}</div>`;
}
