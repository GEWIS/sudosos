// @vitest-environment happy-dom
import { ApiError } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { I18nextProvider } from 'react-i18next';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { usePdfDownload, type PdfEntityKind } from '../hooks/usePdfDownload';
import { AccountPicker } from '../../../lib/AccountPicker';
import { CorrectionDialog } from './CorrectionDialog';
import { DeleteTransactionDialog } from './DeleteTransactionDialog';
import { DeleteTransferDialog } from './DeleteTransferDialog';
import { HistoryCard } from './HistoryCard';
import { NewTransferDialog } from './NewTransferDialog';
import { SellerPayoutWarnings } from './SellerPayoutWarnings';
import {
  SAMPLE_AUDIT_ENTRIES,
  SAMPLE_HISTORY_NAMES,
  SAMPLE_POS_REVISION,
  SAMPLE_TRANSACTION,
  SAMPLE_TRANSFERS,
} from './story-fixtures';

const apiMocks = vi.hoisted(() => ({
  useAccountLookup: vi.fn(),
  fetchTransactionPdf: vi.fn(),
  fetchTransferPdf: vi.fn(),
}));

vi.mock('@sudosos/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@sudosos/api')>();
  return {
    ...actual,
    useAccountLookup: apiMocks.useAccountLookup,
    fetchTransactionPdf: apiMocks.fetchTransactionPdf,
    fetchTransferPdf: apiMocks.fetchTransferPdf,
  };
});

const i18n = createSudososI18n({
  en: { 'transactions-transfers': en },
  nl: { 'transactions-transfers': nl },
});

const USERS = [
  { id: 1, firstName: 'Anna', lastName: 'Alpha', type: 'MEMBER', deleted: false },
  { id: 2, firstName: 'Bram', lastName: 'Beta', type: 'MEMBER', deleted: false },
  { id: 3, firstName: 'Carla', lastName: 'Gamma', type: 'LOCAL_USER', deleted: false },
  { id: 10, firstName: 'BAC', lastName: '', type: 'ORGAN', deleted: false },
  { id: 12, firstName: '', lastName: '', nickname: 'Nick', type: 'MEMBER', deleted: false },
  { id: 13, firstName: 'Gone', lastName: '', type: 'MEMBER', deleted: true },
  { id: 14, firstName: 'No', lastName: 'Type', deleted: false },
];

function loaded(records: unknown[] = USERS) {
  return {
    isError: false,
    isPending: false,
    isSuccess: true,
    data: { _pagination: { count: records.length }, records },
    refetch: vi.fn(),
  };
}

function failed(error: unknown) {
  return {
    isError: true,
    isPending: false,
    isSuccess: false,
    error,
    refetch: vi.fn(),
  };
}

function setInputValue(input: HTMLInputElement, value: string) {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function inputByLabel(text: string): HTMLInputElement {
  const label = [...document.querySelectorAll('label')].find((candidate) => candidate.textContent?.trim() === text);
  const id = label?.getAttribute('for');
  const input = id ? document.getElementById(id) : null;
  if (!(input instanceof HTMLInputElement)) throw new Error(`No input labelled ${text}`);
  return input;
}

function buttonByText(text: string | RegExp, root: ParentNode = document.body): HTMLButtonElement {
  const button = [...root.querySelectorAll('button')].find((candidate) =>
    typeof text === 'string'
      ? candidate.textContent?.trim() === text || candidate.getAttribute('aria-label') === text
      : text.test(candidate.textContent ?? '') || text.test(candidate.getAttribute('aria-label') ?? ''),
  );
  if (!button) throw new Error(`No button ${String(text)}`);
  return button;
}

async function pickAccount(label: string, optionText: string) {
  const input = inputByLabel(label);
  await act(async () => {
    input.click();
  });
  const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((candidate) =>
    candidate.textContent?.includes(optionText),
  );
  if (!option) throw new Error(`No account option ${optionText}`);
  await act(async () => {
    option.click();
  });
}

async function chooseSelect(trigger: HTMLElement, optionText: string) {
  await act(async () => {
    trigger.focus();
    trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  const option = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')].find((candidate) =>
    candidate.textContent?.includes(optionText),
  );
  if (!option) throw new Error(`No select option ${optionText}`);
  await act(async () => {
    option.click();
  });
}

async function clickRadio(labelText: string) {
  const label = [...document.querySelectorAll('label')].find((candidate) => candidate.textContent?.includes(labelText));
  const radio = label?.querySelector<HTMLButtonElement>('[role="radio"]');
  if (!radio) throw new Error(`No radio ${labelText}`);
  await act(async () => {
    radio.click();
  });
}

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  apiMocks.useAccountLookup.mockReturnValue(loaded());
  apiMocks.fetchTransactionPdf.mockResolvedValue(new Blob(['pdf']));
  apiMocks.fetchTransferPdf.mockResolvedValue(new Blob(['pdf']));
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function render(node: ReactNode) {
  await act(async () => {
    root.render(null);
  });
  await act(async () => {
    root.render(<I18nextProvider i18n={i18n}>{node}</I18nextProvider>);
  });
}

describe('AccountPicker', () => {
  it('filters, selects, searches, clears, and exposes loading, empty, error, and idle states', async () => {
    const onChange = vi.fn();
    const onPickUser = vi.fn();
    await render(
      <AccountPicker
        allowedTypes={['MEMBER', 'LOCAL_USER']}
        enabled
        keyPrefix="transactions-transfers"
        excludeIds={[2]}
        label="Buyer"
        onChange={onChange}
        onPickUser={onPickUser}
        value={1}
      />,
    );
    const input = inputByLabel('Buyer');
    expect(input.value).toBe('Anna Alpha');
    await act(async () => input.click());
    const options = [...document.body.querySelectorAll<HTMLElement>('[role="option"]')];
    expect(options.map((option) => option.textContent)).toEqual(['Anna Alpha', 'Carla Gamma', 'Nick', 'No Type']);
    await act(async () => options[2]!.click());
    expect(onChange).toHaveBeenLastCalledWith(12);
    expect(onPickUser).toHaveBeenLastCalledWith({ id: 12, label: 'Nick' });

    await act(async () => {
      setInputValue(input, 'car');
    });
    expect(apiMocks.useAccountLookup).toHaveBeenCalledWith('car', true);
    await act(async () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onChange).toHaveBeenLastCalledWith(undefined);

    apiMocks.useAccountLookup.mockReturnValue(failed(new Error('boom')));
    await render(
      <AccountPicker
        allowedTypes={['MEMBER']}
        enabled
        keyPrefix="transactions-transfers"
        label="Buyer"
        onChange={onChange}
        selectedLabel="Fallback"
        value={99}
      />,
    );
    const errored = inputByLabel('Buyer');
    expect(errored.value).toBe('Fallback');
    const refetch = vi.fn();
    apiMocks.useAccountLookup.mockReturnValue({ ...failed(new Error('boom')), refetch });
    await render(<AccountPicker allowedTypes={['MEMBER']} enabled keyPrefix="transactions-transfers" label="Buyer" onChange={onChange} value={99} />);
    expect(inputByLabel('Buyer').value).toBe('#99');
    await act(async () => inputByLabel('Buyer').click());
    expect(document.body.textContent).toContain('Could not load accounts.');
    await act(async () => buttonByText('Try again').click());
    expect(refetch).toHaveBeenCalledTimes(1);

    apiMocks.useAccountLookup.mockReturnValue({
      isError: false,
      isPending: true,
      isSuccess: false,
      data: undefined,
      refetch: vi.fn(),
    });
    await render(
      <AccountPicker allowedTypes={['MEMBER']} enabled keyPrefix="transactions-transfers" label="Buyer" onChange={onChange} value={undefined} />,
    );
    await act(async () => inputByLabel('Buyer').click());
    expect(document.body.textContent).toContain('Loading accounts');

    apiMocks.useAccountLookup.mockReturnValue(loaded([]));
    await render(
      <AccountPicker allowedTypes={['MEMBER']} enabled keyPrefix="transactions-transfers" label="Buyer" onChange={onChange} value={undefined} />,
    );
    await act(async () => inputByLabel('Buyer').click());
    expect(document.body.textContent).toContain('No matching accounts.');

    await render(
      <AccountPicker allowedTypes={['MEMBER']} enabled={false} keyPrefix="transactions-transfers" label="Buyer" onChange={onChange} value={undefined} />,
    );
    const disabled = inputByLabel('Buyer');
    await act(async () => disabled.click());
    expect(document.body.querySelector('[role="listbox"]')).toBeNull();
  });
});

describe('small components and PDF hook', () => {
  it('renders payout warnings only when present', async () => {
    await render(<SellerPayoutWarnings warnings={[]} />);
    expect(document.body.querySelector('[data-testid="seller-payout-warnings"]')).toBeNull();
    await render(
      <SellerPayoutWarnings
        warnings={[{ sellerId: 10, sellerName: 'BAC', payouts: [{ id: 4, reference: 'SP-1' }] }]}
      />,
    );
    expect(document.body.textContent).toContain('SP-1');
  });

  it('renders history loading, error, empty, and change variants', async () => {
    const onRetry = vi.fn();
    await render(<HistoryCard entries={[]} names={SAMPLE_HISTORY_NAMES} onRetry={onRetry} state="loading" />);
    expect(document.body.querySelector('[aria-busy="true"]')).not.toBeNull();
    await render(<HistoryCard entries={[]} names={SAMPLE_HISTORY_NAMES} onRetry={onRetry} state="error" />);
    await act(async () => buttonByText('Try again').click());
    expect(onRetry).toHaveBeenCalledTimes(1);
    await render(<HistoryCard entries={[]} names={SAMPLE_HISTORY_NAMES} onRetry={onRetry} state="loaded" />);
    expect(document.body.textContent).toContain('No changes recorded');
    const entries = [
      {
        ...SAMPLE_AUDIT_ENTRIES[0]!,
        actorName: '',
        actor: { id: 1, firstName: 'Fallback', lastName: 'Actor' },
        action: 'custom.action',
        changes: {
          nulled: null,
          object: { nested: true },
          change: { before: { amount: 1 }, after: null },
          scalar: 12,
        },
      },
      {
        ...SAMPLE_AUDIT_ENTRIES[0]!,
        id: 2,
        actorName: 'Named',
        action: 'transaction.update',
        changes: undefined,
      },
      {
        ...SAMPLE_AUDIT_ENTRIES[0]!,
        id: 3,
        actorName: '',
        actor: undefined,
        action: 'transaction.delete',
        changes: {},
      },
    ];
    await render(
      <HistoryCard entries={entries as never} names={SAMPLE_HISTORY_NAMES} onRetry={onRetry} state="loaded" />,
    );
    expect(document.body.textContent).toContain('Fallback');
    expect(document.body.textContent).toContain('custom.action');
    expect(document.body.textContent).toContain('Named');
    expect(document.body.textContent).toContain('Updated transaction');
  });

  function historyChanges() {
    return [...document.body.querySelectorAll('dl > div')].map((line) => [
      line.querySelector('dt')?.textContent,
      line.querySelector('dd')?.textContent,
    ]);
  }

  it('describes a corrected purchase with names, euros and only the changed quantities', async () => {
    await render(
      <HistoryCard entries={SAMPLE_AUDIT_ENTRIES} names={SAMPLE_HISTORY_NAMES} onRetry={vi.fn()} state="loaded" />,
    );
    expect(historyChanges()).toEqual([
      ['Buyer', 'Anna Alpha → Bram Beta'],
      ['Total', '€2.80 → €3.80'],
      ['Cola', '2 → 1'],
      ['Beer', '0 → 1'],
    ]);
  });

  it('falls back to numbers when names cannot be looked up', async () => {
    const names = { users: new Map(), products: new Map(), pointsOfSale: new Map() };
    await render(<HistoryCard entries={SAMPLE_AUDIT_ENTRIES} names={names} onRetry={vi.fn()} state="loaded" />);
    expect(historyChanges()).toEqual([
      ['Buyer', 'User #1 → User #2'],
      ['Total', '€2.80 → €3.80'],
      ['Product #50', '2 → 1'],
      ['Product #52', '0 → 1'],
    ]);
  });

  it('describes a deleted transfer and leaves out its empty fields', async () => {
    const entry = {
      ...SAMPLE_AUDIT_ENTRIES[0]!,
      action: 'transfer.delete' as const,
      entityType: 'Transfer' as const,
      changes: {
        fromId: 1,
        toId: 2,
        amount: { amount: 500, currency: 'EUR', precision: 2 },
        description: 'Refund',
        vatId: null,
        reversedById: 9,
      },
    };
    await render(
      <HistoryCard entries={[entry]} names={SAMPLE_HISTORY_NAMES} onRetry={vi.fn()} state="loaded" />,
    );
    expect(historyChanges()).toEqual([
      ['From', 'Anna Alpha'],
      ['To', 'Bram Beta'],
      ['Amount', '€5.00'],
      ['Description', 'Refund'],
      ['Reversed by', 'Transfer #9'],
    ]);
  });

  it('downloads transaction and transfer PDFs and records failures', async () => {
    const downloads: Array<{ href: string; download: string }> = [];
    const createObjectURL = vi.fn(() => 'blob:test');
    const revokeObjectURL = vi.fn();
    Object.defineProperty(URL, 'createObjectURL', { configurable: true, value: createObjectURL });
    Object.defineProperty(URL, 'revokeObjectURL', { configurable: true, value: revokeObjectURL });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push({ href: this.href, download: this.download });
    });
    let state!: ReturnType<typeof usePdfDownload>;
    function Probe({ kind }: { kind: PdfEntityKind }) {
      state = usePdfDownload(kind);
      return (
        <button type="button" onClick={() => void state.download(7)}>
          Download
        </button>
      );
    }
    await render(<Probe kind="transaction" />);
    await act(async () => buttonByText('Download').click());
    await vi.waitFor(() => expect(state.pending).toBe(false));
    expect(state.failed).toBe(false);
    expect(downloads).toEqual([{ href: 'blob:test', download: 'transaction-7.pdf' }]);
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test');

    apiMocks.fetchTransferPdf.mockRejectedValueOnce(new Error('boom'));
    await render(<Probe kind="transfer" />);
    await act(async () => buttonByText('Download').click());
    await vi.waitFor(() => expect(state.failed).toBe(true));
    expect(state.pending).toBe(false);
  });
});

describe('CorrectionDialog', () => {
  it('edits quantities, adds products, switches buyer, saves, and closes', async () => {
    const onClose = vi.fn();
    const onSave = vi.fn().mockResolvedValue(undefined);
    await render(
      <CorrectionDialog
        canListUsers
        onClose={onClose}
        onSave={onSave}
        revision={SAMPLE_POS_REVISION}
        sellerPayoutWarnings={[{ sellerId: 10, sellerName: 'BAC', payouts: [{ id: 1, reference: 'SP-1' }] }]}
        transaction={SAMPLE_TRANSACTION}
      />,
    );
    expect(document.body.textContent).toContain('Correct transaction #101');
    expect(document.body.textContent).toContain('SP-1');
    await act(async () => buttonByText('Decrease quantity of Cola').click());
    expect(buttonByText('Decrease quantity of Cola').disabled).toBe(true);
    await act(async () => buttonByText('Increase quantity of Cola').click());
    await chooseSelect(document.getElementById('correction-add-product')!, 'Beer');
    expect(document.body.textContent).toContain('Beer');
    await act(async () => buttonByText('Remove Crisps').click());
    await pickAccount('Buyer', 'Bram Beta');
    const save = buttonByText('Save changes');
    expect(save.disabled).toBe(false);
    await act(async () => save.click());
    await vi.waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]?.[0]).toMatchObject({
      from: 2,
      subTransactions: expect.any(Array),
    });
    await act(async () => buttonByText('Cancel').click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows server errors and saving state, and supports unavailable containers and empty states', async () => {
    const onClose = vi.fn();
    const onSave = vi.fn().mockRejectedValueOnce(new ApiError(409, 'conflict', { code: 'INSUFFICIENT_BALANCE' }));
    await render(
      <CorrectionDialog
        canListUsers={false}
        onClose={onClose}
        onSave={onSave}
        revision={SAMPLE_POS_REVISION}
        sellerPayoutWarnings={[]}
        transaction={SAMPLE_TRANSACTION}
      />,
    );
    expect(document.body.textContent).toContain('Anna Alpha');
    await act(async () => buttonByText('Increase quantity of Cola').click());
    await act(async () => buttonByText('Save changes').click());
    await vi.waitFor(() => expect(document.body.textContent).toContain('does not have enough balance'));
    expect(onSave).toHaveBeenCalledTimes(1);

    const revisionWithoutSnacks = {
      ...SAMPLE_POS_REVISION,
      containers: SAMPLE_POS_REVISION.containers.filter((container) => container.id !== 31),
    };
    onSave.mockResolvedValueOnce(undefined);
    await render(
      <CorrectionDialog
        canListUsers={false}
        onClose={onClose}
        onSave={onSave}
        revision={revisionWithoutSnacks}
        sellerPayoutWarnings={[]}
        transaction={SAMPLE_TRANSACTION}
      />,
    );
    expect(document.body.textContent).toContain('No longer available');
    expect(buttonByText('Save changes').disabled).toBe(true);
    await act(async () => buttonByText('Remove container').click());
    expect(document.body.textContent).not.toContain('Crisps');
    expect(buttonByText('Save changes').disabled).toBe(false);

    const singleLine = {
      ...SAMPLE_TRANSACTION,
      totalPriceInclVat: { amount: 200, currency: 'EUR', precision: 2 },
      subTransactions: [SAMPLE_TRANSACTION.subTransactions[0]!],
    };
    await render(
      <CorrectionDialog
        canListUsers={false}
        onClose={onClose}
        onSave={onSave}
        revision={SAMPLE_POS_REVISION}
        sellerPayoutWarnings={[]}
        transaction={singleLine}
      />,
    );
    await act(async () => buttonByText('Remove Cola').click());
    expect(document.body.textContent).toContain('There are no rows left');
    expect(buttonByText('Save changes').disabled).toBe(true);

    const sellerBuyer = {
      ...SAMPLE_TRANSACTION,
      from: { id: 10, firstName: 'BAC', lastName: '', type: 'MEMBER' },
    };
    await render(
      <CorrectionDialog
        canListUsers={false}
        onClose={onClose}
        onSave={onSave}
        revision={SAMPLE_POS_REVISION}
        sellerPayoutWarnings={[]}
        transaction={sellerBuyer as never}
      />,
    );
    expect(document.body.textContent).toContain('buyer cannot be one of the sellers');
    expect(buttonByText('Save changes').disabled).toBe(true);
  });

  it('keeps the dialog open while a save is pending and ignores close while saving', async () => {
    let resolveSave!: () => void;
    const onSave = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveSave = resolve;
        }),
    );
    const onClose = vi.fn();
    await render(
      <CorrectionDialog
        canListUsers={false}
        onClose={onClose}
        onSave={onSave}
        revision={SAMPLE_POS_REVISION}
        sellerPayoutWarnings={[]}
        transaction={SAMPLE_TRANSACTION}
      />,
    );
    await act(async () => buttonByText('Increase quantity of Cola').click());
    await act(async () => buttonByText('Save changes').click());
    expect(document.body.textContent).toContain('Saving');
    const close = document.querySelector<HTMLButtonElement>('button[aria-label="Close"]');
    await act(async () => close?.click());
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => resolveSave());
  });
});

describe('NewTransferDialog', () => {
  it('validates, switches direction, previews confirmations, selects accounts, and submits', async () => {
    const onClose = vi.fn();
    const onCreate = vi.fn().mockResolvedValue(undefined);
    await render(<NewTransferDialog canListUsers onClose={onClose} onCreate={onCreate} />);
    const form = document.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.body.textContent).toContain('Select an account.');
    expect(document.body.textContent).toContain('Enter an amount greater than');
    expect(document.body.textContent).toContain('Enter a description.');

    await pickAccount('Account', 'Anna Alpha');
    await act(async () => {
      setInputValue(document.getElementById('new-transfer-amount') as HTMLInputElement, '5.00');
      setInputValue(document.getElementById('new-transfer-description') as HTMLInputElement, 'Refund');
    });
    expect(document.body.textContent).toContain('€5.00 will be added to Anna Alpha');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(onCreate).toHaveBeenCalledTimes(1));

    await clickRadio('Debit an account');
    expect(document.body.querySelectorAll('input[role="combobox"]')).toHaveLength(1);
    await pickAccount('Account', 'Anna Alpha');
    await act(async () => {
      setInputValue(document.getElementById('new-transfer-amount') as HTMLInputElement, '2.50');
      setInputValue(document.getElementById('new-transfer-description') as HTMLInputElement, 'Correction');
    });
    expect(document.body.textContent).toContain('€2.50 will be deducted from Anna Alpha');
    await clickRadio('Between accounts');
    expect(document.body.querySelectorAll('input[role="combobox"]')).toHaveLength(2);
    await pickAccount('From account', 'Anna Alpha');
    await pickAccount('To account', 'Carla Gamma');
    await act(async () => {
      setInputValue(document.getElementById('new-transfer-amount') as HTMLInputElement, '4.00');
      setInputValue(document.getElementById('new-transfer-description') as HTMLInputElement, 'Shared');
    });
    expect(document.body.textContent).toContain('€4.00 will be moved from Anna Alpha to Carla Gamma');
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(onCreate).toHaveBeenCalledTimes(2));
    expect(onCreate.mock.calls[1]?.[0]).toMatchObject({
      direction: 'between',
      fromId: '1',
      toId: '3',
      amount: '4.00',
      description: 'Shared',
    });
    await act(async () => buttonByText('Cancel').click());
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('maps server errors to amount, account, description, and general alerts', async () => {
    const onCreate = vi
      .fn()
      .mockRejectedValueOnce(new ApiError(400, 'bad', { code: 'INVALID_AMOUNT' }))
      .mockRejectedValueOnce(new ApiError(400, 'bad', { code: 'SAME_PARTY' }))
      .mockRejectedValueOnce(new ApiError(400, 'bad', { code: 'DESCRIPTION_REQUIRED' }))
      .mockRejectedValueOnce(new Error('offline'));
    const onClose = vi.fn();
    await render(<NewTransferDialog canListUsers onClose={onClose} onCreate={onCreate} />);
    await pickAccount('Account', 'Anna Alpha');
    await act(async () => {
      setInputValue(document.getElementById('new-transfer-amount') as HTMLInputElement, '5.00');
      setInputValue(document.getElementById('new-transfer-description') as HTMLInputElement, 'Refund');
    });
    const form = document.querySelector('form')!;
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('Enter an amount greater than'));
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('Choose two different accounts.'));
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('Enter a description.'));
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('Could not save the transfer'));

    await clickRadio('Debit an account');
    await pickAccount('Account', 'Anna Alpha');
    await act(async () => {
      setInputValue(document.getElementById('new-transfer-amount') as HTMLInputElement, '5.00');
      setInputValue(document.getElementById('new-transfer-description') as HTMLInputElement, 'Refund');
    });
    onCreate.mockRejectedValueOnce(new ApiError(400, 'bad', { code: 'SAME_PARTY' }));
    await act(async () => {
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await vi.waitFor(() => expect(document.body.textContent).toContain('Choose two different accounts.'));
  });

  it('shows creating state while pending and closes only when idle', async () => {
    let resolveCreate!: () => void;
    const onCreate = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const onClose = vi.fn();
    await render(<NewTransferDialog canListUsers onClose={onClose} onCreate={onCreate} />);
    await pickAccount('Account', 'Anna Alpha');
    await act(async () => {
      setInputValue(document.getElementById('new-transfer-amount') as HTMLInputElement, '5.00');
      setInputValue(document.getElementById('new-transfer-description') as HTMLInputElement, 'Refund');
    });
    await act(async () => {
      document.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    expect(document.body.textContent).toContain('Creating');
    expect(buttonByText('Cancel').disabled).toBe(true);
    const close = document.querySelector<HTMLButtonElement>('button[aria-label="Close"]');
    await act(async () => close?.click());
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => resolveCreate());
  });
});

describe('delete dialogs', () => {
  it('confirms and reports errors when deleting transactions', async () => {
    const onClose = vi.fn();
    let resolveDelete!: () => void;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveDelete = resolve;
        }),
    );
    await render(
      <DeleteTransactionDialog
        onClose={onClose}
        onConfirm={onConfirm}
        sellerPayoutWarnings={[{ sellerId: 10, sellerName: 'BAC', payouts: [{ id: 1, reference: 'SP-1' }] }]}
        transaction={SAMPLE_TRANSACTION}
      />,
    );
    expect(document.body.textContent).toContain('Anna Alpha is refunded');
    expect(document.body.textContent).toContain('BAC is debited');
    expect(document.body.textContent).toContain('SP-1');
    expect(buttonByText('Delete').disabled).toBe(false);
    await act(async () => buttonByText('Delete').click());
    expect(document.body.textContent).toContain('Deleting');
    expect(buttonByText('Cancel').disabled).toBe(true);
    const closeWhileDeleting = document.querySelector<HTMLButtonElement>('button[aria-label="Close"]');
    await act(async () => closeWhileDeleting?.click());
    expect(onClose).not.toHaveBeenCalled();
    await act(async () => resolveDelete());
    await act(async () => buttonByText('Cancel').click());
    expect(onClose).toHaveBeenCalledTimes(1);

    onConfirm.mockRejectedValueOnce(new ApiError(409, 'bad', { code: 'INSUFFICIENT_BALANCE' }));
    await render(
      <DeleteTransactionDialog
        onClose={onClose}
        onConfirm={onConfirm}
        sellerPayoutWarnings={[]}
        transaction={SAMPLE_TRANSACTION}
      />,
    );
    await act(async () => buttonByText('Delete').click());
    await vi.waitFor(() => expect(document.body.textContent).toContain('does not have'));
  });

  it('confirms and maps every delete-transfer error variant', async () => {
    const onClose = vi.fn();
    const transfer = SAMPLE_TRANSFERS[4]!;
    const onConfirm = vi
      .fn()
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new ApiError(409, 'bad', { code: 'TRANSFER_REFERENCED' }))
      .mockRejectedValueOnce(new ApiError(404, 'bad', { code: 'TRANSFER_NOT_FOUND' }))
      .mockRejectedValueOnce(new ApiError(409, 'bad', { code: 'TRANSFER_ALREADY_REVERSED' }))
      .mockRejectedValueOnce(new ApiError(409, 'bad', { code: 'USER_DELETED' }))
      .mockRejectedValueOnce(new Error('offline'));
    await render(<DeleteTransferDialog onClose={onClose} onConfirm={onConfirm} transfer={transfer} />);
    expect(document.body.textContent).toContain('Anna Alpha');
    expect(document.body.textContent).toContain('Carla Gamma');
    await act(async () => buttonByText('Delete transfer').click());
    await vi.waitFor(() => expect(onConfirm).toHaveBeenCalledTimes(1));
    await act(async () => buttonByText('Delete transfer').click());
    await vi.waitFor(() => expect(document.body.textContent).toContain('cannot be deleted here'));
    await act(async () => buttonByText('Delete transfer').click());
    await vi.waitFor(() => expect(document.body.textContent).toContain('no longer exists'));
    await act(async () => buttonByText('Delete transfer').click());
    await vi.waitFor(() => expect(document.body.textContent).toContain('already been reversed'));
    await act(async () => buttonByText('Delete transfer').click());
    await vi.waitFor(() => expect(document.body.textContent).toContain('account that was deleted'));
    await act(async () => buttonByText('Delete transfer').click());
    await vi.waitFor(() => expect(document.body.textContent).toContain('Could not save the transfer'));
    await act(async () => buttonByText('Cancel').click());
    expect(onClose).toHaveBeenCalledTimes(1);

    await render(
      <DeleteTransferDialog
        onClose={onClose}
        onConfirm={vi.fn().mockResolvedValue(undefined)}
        transfer={{ ...transfer, from: undefined, to: undefined }}
      />,
    );
    expect(document.body.textContent).toContain('Fines cleared by this transfer');
    let resolvePending!: () => void;
    const pending = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolvePending = resolve;
        }),
    );
    await render(<DeleteTransferDialog onClose={onClose} onConfirm={pending} transfer={SAMPLE_TRANSFERS[4]!} />);
    await act(async () => buttonByText('Delete transfer').click());
    const close = document.querySelector<HTMLButtonElement>('button[aria-label="Close"]');
    await act(async () => close?.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    await act(async () => resolvePending());
  });

  it('closes delete dialogs from the close control when idle', async () => {
    const onClose = vi.fn();
    await render(
      <DeleteTransferDialog
        onClose={onClose}
        onConfirm={vi.fn().mockResolvedValue(undefined)}
        transfer={SAMPLE_TRANSFERS[0]!}
      />,
    );
    const close = document.querySelector<HTMLButtonElement>('button[aria-label="Close"]');
    await act(async () => close?.click());
    expect(onClose).toHaveBeenCalledTimes(1);
    await render(
      <DeleteTransactionDialog
        onClose={onClose}
        onConfirm={vi.fn().mockResolvedValue(undefined)}
        sellerPayoutWarnings={[]}
        transaction={SAMPLE_TRANSACTION}
      />,
    );
    const transactionClose = document.querySelector<HTMLButtonElement>('button[aria-label="Close"]');
    await act(async () => transactionClose?.click());
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
