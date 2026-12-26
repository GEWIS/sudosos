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

import fs from 'fs';
import path from 'path';
import { escapeHtml } from './escape';
import { BAC_FOOTER_CSS, bacFooterHtml } from './bac-footer.html';
import { WATERMARK_CSS, watermarkHtml } from './watermark.html';

const bacLogo = fs.readFileSync(path.resolve(__dirname, '../../static/pdf/bac_logo.svg'), 'utf-8');

export interface IPdfBase {
  pageTitle: string;
  headerTitle: string,
  headerRightTitle: string,
  headerRightSub: string,
  meta: string,
  details: string,
  /** Diagonal stamp on every page, e.g. "CANCELLED". */
  watermark?: string,
}

/** The VAT inside an amount. The amounts are formatted for display. */
export interface IVatAmounts {
  percentage: number;
  exclVat: string;
  vat: string;
}

const NO_VAT_NOTE = `No VAT is due on balance top-ups, payouts, or transfers between accounts.
        VAT only becomes applicable when a balance is used to purchase goods or services.`;

/**
 * Explanation block used on balance-movement documents (transfers, payouts,
 * write-offs): SudoSOS balance is a Multi Purpose Voucher.
 * @param title - The heading of the block, as HTML.
 * @param intro - What the document records, as HTML.
 * @param vatNote - What the block says about VAT, as HTML. By default that none is due.
 */
export function balanceNoticeHtml(title: string, intro: string, vatNote = NO_VAT_NOTE): string {
  return `
    <div style="margin-bottom: 1.5em; padding: 1em; background: #F9F9F9; border-left: 4px solid var(--primary); border-radius: 4px;">
      <h3 style="margin: 0 0 0.5em 0; font-size: 16px; color: var(--ink);">${title}</h3>
      <p style="margin: 0; font-size: 13px; line-height: 1.6; color: var(--muted);">
        ${intro}
        Balances in SudoSOS qualify as Multi Purpose Vouchers (MPV) under
        <a href="https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32016L1065" target="_blank" rel="noopener noreferrer">
          Directive (EU) 2016/1065
        </a>.
        ${vatNote}
      </p>
    </div>`;
}

/**
 * A single-row amount table plus grand total, as used by transfer-style documents.
 * All values are escaped here, so callers pass them raw.
 * @param description - What the amount is for.
 * @param amount - The total, including any VAT.
 * @param vat - The VAT inside the amount. When omitted, the document shows no VAT.
 */
export function singleAmountHtml(description: string, amount: string, vat?: IVatAmounts): string {
  const amt = escapeHtml(amount);
  const vatRows = vat ? `
        <tr>
          <td class="label">Amount excluding VAT</td>
          <td class="amt">${escapeHtml(vat.exclVat)}</td>
        </tr>
        <tr>
          <td class="label">VAT ${vat.percentage}%</td>
          <td class="amt">${escapeHtml(vat.vat)}</td>
        </tr>` : '';
  return `
    <table class="items" role="table">
      <thead>
        <tr>
          <td>Description</td>
          <td class="total">Amount</td>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>${escapeHtml(description)}</td>
          <td class="total">${amt}</td>
        </tr>
      </tbody>
    </table>

    <div class="totals">
      <table>${vatRows}
        <tr>
          <td class="label grand">${vat ? 'Total including VAT' : 'Total'}</td>
          <td class="amt grand">${amt}</td>
        </tr>
      </table>
    </div>`;
}

export function createBasePdf(options: IPdfBase): string {
  return `
<!doctype html>
<html lang="en">
<head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width,initial-scale=1" />
    <title>${options.pageTitle}</title>
    <link rel="preconnect" href="https://fonts.googleapis.com">
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
    <link href="https://fonts.googleapis.com/css2?family=Lato:ital,wght@0,100;0,300;0,400;0,700;0,900;1,100;1,300;1,400;1,700;1,900&display=swap" rel="stylesheet">
    <style>
        :root{
            --primary:#004b31;
            --primary-900:#074a33;
            --ink:#111111;
            --muted:#6B6B6B;
            --paper:#FFFFFF;
            --bg:#F3F3F5;
            --accent:#293065;
            --radius:10px;
            --max-width:800px;
            --padding:28px;
            --mono: "Lato", ui-monospace, Menlo, Monaco, Consolas, "Courier New", monospace;
            --sans: "Lato", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial;
        }
        
        @page { size: 210mm 297mm !important; margin: 0 !important; }
        html,body{height:auto;margin:0;background:var(--bg);font-family:var(--sans);-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale}

        .page-wrap{
            width:210mm;
            border-collapse:collapse;
            background:var(--paper);
        }

        .page-head-cell,.page-body-cell{padding:0;border:0;}
        .page-body-cell{vertical-align:top;}

        .head{display:flex;align-items:center;gap:18px;padding:var(--padding);background:linear-gradient(90deg,var(--primary),var(--primary-900));color:white;}
        .brand{display:flex;align-items:center;gap:14px}
        .brand svg{height:70px;width:70px;}
        .brand h1{font-size:18px;margin:0;letter-spacing:0.2px}
        .brand p{margin:0;font-size:12px;opacity:0.95}
        .head-right{margin-left:auto;text-align:right}
        .head-right .title{font-weight:700;font-size:16px}
        .head-right .sub{font-size:12px;opacity:0.95}

        .body{padding:26px;padding-bottom:110px;}
        .meta{display:grid;grid-template-columns:repeat(auto-fit, minmax(250px, 1fr));gap:18px;margin-bottom:18px}
        .card{background:linear-gradient(180deg, #FFFFFF, #FCFCFC);border:1px solid #EFEFEF;padding:16px;border-radius:10px}
        .card h3{margin:0 0 6px 0;font-size:13px;color:var(--muted)}
        .card p{margin:0;font-weight:600;color:var(--ink)}

        .items{width:100%;border-collapse:collapse;margin-top:10px}
        .items thead td{font-size:12px;color:var(--muted);padding:10px 12px;border-bottom:1px solid #EFEFEF}
        .items tbody td{padding:12px;font-size:13px;border-bottom:1px solid #F5F5F5}
        .items tbody tr{break-inside:avoid;page-break-inside:avoid}
        .items .qty{width:60px;text-align:center;font-family:var(--sans)}
        .items .unit{width:100px;text-align:right}
        .items .total{width:120px;text-align:right;font-weight:700}

        .totals{display:flex;justify-content:flex-end;margin-top:18px;break-inside:avoid;page-break-inside:avoid}
        .totals table{border-collapse:collapse;width:320px}
        .totals td{padding:8px 12px}
        .totals .label{color:var(--muted);font-size:13px}
        .totals .amt{font-weight:700;text-align:right}
        .grand{font-size:18px;color:var(--accent)}

        ${BAC_FOOTER_CSS}
        ${WATERMARK_CSS}
        /* Absolutely positioned against the initial containing block, i.e.
           the bottom of the first page only, like the invoice cover page.
           The repeating <tfoot> spacer keeps rows clear of it. */
        .foot {
            position: absolute;
            bottom: 0;
            left: 0;
            width: 210mm;
            box-sizing: border-box;
            background: #FFFFFF;
        }

        .small{font-size:11px;color:#8A8A8A;margin-top:12px}

        @media print{
            html,body{background:white}
        }
        @media (max-width:720px){.meta{grid-template-columns:1fr}.head-right{text-align:left;margin-top:8px}}
    </style>
</head>
<body>
${watermarkHtml(options.watermark)}
<table class="page-wrap" role="document">
    <thead>
        <tr>
            <td class="page-head-cell">
                <header class="head">
                    <div class="brand">
                        <div style="height:70px;width:70px;flex-shrink:0" role="img" aria-label="SudoSOS - BAr Committee GEWIS logo">${bacLogo}</div>
                        <div>
                            <h1>${options.headerTitle}</h1>
                        </div>
                    </div>
                    <div class="head-right">
                        <div class="title">${options.headerRightTitle}</div>
                        <div class="sub">${options.headerRightSub}</div>
                    </div>
                </header>
            </td>
        </tr>
    </thead>
    <tbody>
        <tr>
            <td class="page-body-cell">
                <main class="body">
                    <div class="meta">
                        ${options.meta}
                    </div>

                    <section aria-label="details">
                        ${options.details}
                    </section>
                </main>
            </td>
        </tr>
    </tbody>
    <tfoot>
        <tr>
            <td style="padding:0;border:0;height:110px;"></td>
        </tr>
    </tfoot>
</table>

<footer class="foot bac-foot">${bacFooterHtml()}
</footer>
</body>
</html>
`;
}
