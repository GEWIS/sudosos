// @vitest-environment happy-dom
import { QueryClientProvider } from '@tanstack/react-query';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../http';
import { configureApiClient } from '../index';
import { createSudososQueryClient } from '../query-client';
import {
  createSellerPayoutOptions,
  deleteSellerPayoutOptions,
  downloadCurrentSellerPayoutPdfOptions,
  downloadSellerPayoutPdfVersionOptions,
  organBalancesToSettleOptions,
  SELLER_PAYOUTS_PAGE_SIZE,
  sellerPayoutDetailOptions,
  sellerPayoutPdfVersionsOptions,
  sellerPayoutPreviewOptions,
  sellerPayoutReportOptions,
  sellerPayoutsListOptions,
  updateSellerPayoutOptions,
  useCreateSellerPayout,
  useDeleteSellerPayout,
  useDownloadCurrentSellerPayoutPdf,
  useDownloadSellerPayoutPdfVersion,
  useOrganBalancesToSettle,
  useSellerPayout,
  useSellerPayoutPdfVersions,
  useSellerPayoutPreview,
  useSellerPayoutReport,
  useSellerPayoutsList,
  useUpdateSellerPayout,
} from './seller-payouts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function requestUrl(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

describe('seller-payouts domain', () => {
  let root: Root | null = null;
  let container: HTMLDivElement | null = null;

  beforeEach(() => {
    configureApiClient({ baseUrl: 'http://api.test/v1' });
  });

  afterEach(async () => {
    if (root) {
      const current = root;
      root = null;
      await act(async () => {
        current.unmount();
      });
    }
    if (container) {
      container.remove();
      container = null;
    }
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('builds staleTime: 0 query options for list, detail, report, pdf versions, preview, and organ balances', () => {
    const list = sellerPayoutsListOptions({
      page: 2,
      requestedById: 10,
      fromDate: '2026-05-01T00:00:00.000Z',
      tillDate: '2026-06-01T00:00:00.000Z',
      reference: 'May 2026',
      reversed: false,
    });
    expect(list.staleTime).toBe(0);
    expect(list.queryKey[0]?.query).toMatchObject({
      take: SELLER_PAYOUTS_PAGE_SIZE,
      skip: SELLER_PAYOUTS_PAGE_SIZE,
      requestedById: 10,
      reference: 'May 2026',
      reversed: false,
    });

    expect(sellerPayoutDetailOptions(7).staleTime).toBe(0);
    expect(sellerPayoutReportOptions(7).staleTime).toBe(0);
    expect(sellerPayoutPdfVersionsOptions(7).staleTime).toBe(0);
    expect(
      sellerPayoutPreviewOptions({
        requestedById: 10,
        startDate: '2026-05-01T00:00:00.000Z',
        endDate: '2026-06-01T00:00:00.000Z',
      }).staleTime,
    ).toBe(0);
    expect(organBalancesToSettleOptions().staleTime).toBe(0);
  });

  it('downloads current and versioned PDFs through authenticated endpoints', async () => {
    const client = createSudososQueryClient();
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();
    const urls: string[] = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        urls.push(requestUrl(input));
        return new Response(new Blob(['%PDF-1.4'], { type: 'application/pdf' }), {
          status: 200,
          headers: { 'content-type': 'application/pdf' },
        });
      }),
    );

    const currentOpts = downloadCurrentSellerPayoutPdfOptions(client);
    const currentRes = await currentOpts.mutationFn(12);
    expect(currentRes.filename).toBe('seller-payout-12.pdf');
    expect(currentRes.blob).toBeInstanceOf(Blob);
    await currentOpts.onSuccess();
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: [{ _id: 'getSellerPayoutReportPdfs' }],
    });

    const versionOpts = downloadSellerPayoutPdfVersionOptions();
    const versionRes = await versionOpts.mutationFn({ id: 12, pdfId: 5 });
    expect(versionRes.filename).toBe('seller-payout-12-5.pdf');
    expect(versionRes.blob).toBeInstanceOf(Blob);

    expect(urls).toEqual([
      'http://api.test/v1/seller-payouts/12/report/pdf/download',
      'http://api.test/v1/seller-payouts/12/report/pdfs/5/download',
    ]);
  });

  it('invalidates affected queries on create/update/delete success and refreshes on 409 conflicts', async () => {
    const client = createSudososQueryClient();
    const spy = vi.spyOn(client, 'invalidateQueries').mockResolvedValue();

    await createSellerPayoutOptions(client).onSuccess();
    expect(spy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getAllSellerPayouts' }] });
    expect(spy).toHaveBeenCalledWith({ queryKey: [{ _id: 'previewSellerPayout' }] });
    expect(spy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getBalanceId' }] });

    spy.mockClear();
    const updateOpts = updateSellerPayoutOptions(client, 7);
    await updateOpts.onSuccess();
    expect(spy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getSingleSellerPayout' }] });

    spy.mockClear();
    expect(updateOpts.onError(new Error('non-api'))).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
    await updateOpts.onError(new ApiError(409, 'rev'));
    expect(spy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getSingleSellerPayout' }] });

    spy.mockClear();
    const deleteOpts = deleteSellerPayoutOptions(client, 7);
    await deleteOpts.onSuccess();
    expect(spy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getAllTransfers' }] });

    spy.mockClear();
    expect(deleteOpts.onError(new ApiError(400, 'x'))).toBeUndefined();
    expect(spy).not.toHaveBeenCalled();
    await deleteOpts.onError(new ApiError(409, 'rev'));
    expect(spy).toHaveBeenCalledWith({ queryKey: [{ _id: 'getAllSellerPayouts' }] });
  });

  it('wires all React hooks cleanly inside QueryClientProvider', async () => {
    const client = createSudososQueryClient();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ records: [], _pagination: { take: 20, skip: 0, count: 0 } })),
    );

    function Harness(): ReactNode {
      useSellerPayoutsList({ page: 1 }, false);
      useSellerPayout(1, false);
      useSellerPayoutReport(1, false);
      useSellerPayoutPdfVersions(1, false);
      useSellerPayoutPreview(
        { requestedById: 10, startDate: '2026-05-01T00:00:00.000Z', endDate: '2026-06-01T00:00:00.000Z' },
        false,
      );
      useOrganBalancesToSettle(false);
      useCreateSellerPayout();
      useUpdateSellerPayout(1);
      useDeleteSellerPayout(1);
      useDownloadCurrentSellerPayoutPdf();
      useDownloadSellerPayoutPdfVersion();
      return <span>ok</span>;
    }

    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(
        <QueryClientProvider client={client}>
          <Harness />
        </QueryClientProvider>,
      );
    });
    expect(container.textContent).toBe('ok');
  });
});
