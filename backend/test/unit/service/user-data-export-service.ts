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

import { expect } from 'chai';
import sinon from 'sinon';
import { UserType } from '../../../src/entity/user/user';
import {
  REDACTED_TEXT,
  REDACTED_USER,
  redactOtherUsers,
} from '../../../src/service/user-data-export-service';

describe('redactOtherUsers', () => {
  const SUBJECT_ID = 10;

  it('keeps the subject with all fields intact and does not query when no other ids exist', async () => {
    const lookup = sinon.stub().resolves(new Map<number, UserType>());
    const payload = {
      user: {
        id: SUBJECT_ID,
        firstName: 'Ada',
        lastName: 'Lovelace',
        nickname: 'ada',
        email: 'ada@example.com',
        memberId: 1234,
        type: UserType.MEMBER,
      },
      transactions: [
        {
          id: 1,
          from: { id: SUBJECT_ID, firstName: 'Ada', lastName: 'Lovelace', nickname: 'ada' },
          createdBy: { id: SUBJECT_ID, firstName: 'Ada', lastName: 'Lovelace' },
        },
      ],
    };

    const result = await redactOtherUsers(payload, SUBJECT_ID, lookup);

    expect(lookup.called).to.be.false;
    expect(result.user).to.deep.equal({
      id: SUBJECT_ID,
      firstName: 'Ada',
      lastName: 'Lovelace',
      nickname: 'ada',
      email: 'ada@example.com',
      memberId: 1234,
      type: UserType.MEMBER,
    });
    expect(result.transactions[0].from.nickname).to.equal('ada');
  });

  it('redacts natural persons and keeps non-person user types', async () => {
    const types = new Map<number, UserType>([
      [2, UserType.MEMBER],
      [3, UserType.LOCAL_USER],
      [4, UserType.LOCAL_ADMIN],
      [5, UserType.INVOICE],
      [6, UserType.ORGAN],
      [7, UserType.POINT_OF_SALE],
      [8, UserType.INTEGRATION],
    ]);
    const lookup = sinon.stub().resolves(types);

    const payload = {
      people: [
        { id: 2, firstName: 'M', lastName: 'One', nickname: 'm1' },
        { id: 3, firstName: 'L', lastName: 'User', createdAt: '2026-01-01T00:00:00.000Z' },
        { id: 4, firstName: 'L', lastName: 'Admin', updatedAt: '2026-01-01T00:00:00.000Z' },
        { id: 5, firstName: 'Inv', lastName: 'Account' },
      ],
      nonPeople: [
        { id: 6, firstName: 'BAC', lastName: '' },
        { id: 7, firstName: 'POS', lastName: '1', pos: { id: 1, name: 'Bar' } },
        { id: 8, firstName: 'Sync', lastName: 'Bot' },
      ],
    };

    const result = await redactOtherUsers(payload, SUBJECT_ID, lookup);

    expect(lookup.calledOnce).to.be.true;
    expect(lookup.firstCall.args[0]).to.have.members([2, 3, 4, 5, 6, 7, 8]);
    expect(result.people).to.deep.equal([
      REDACTED_USER,
      REDACTED_USER,
      REDACTED_USER,
      REDACTED_USER,
    ]);
    expect(result.nonPeople).to.deep.equal([
      { id: 6, firstName: 'BAC', lastName: '' },
      { id: 7, firstName: 'POS', lastName: '1', pos: { id: 1, name: 'Bar' } },
      { id: 8, firstName: 'Sync', lastName: 'Bot' },
    ]);
  });

  it('redacts unknown ids and unknown/future UserType values (fail closed)', async () => {
    const lookup = sinon.stub().resolves(new Map<number, UserType>([
      [99, 'FUTURE_TYPE' as UserType],
    ]));

    const payload = {
      missing: { id: 98, firstName: 'Ghost', lastName: 'User' },
      future: { id: 99, firstName: 'New', lastName: 'Kind' },
    };

    const result = await redactOtherUsers(payload, SUBJECT_ID, lookup);

    expect(result.missing).to.deep.equal(REDACTED_USER);
    expect(result.future).to.deep.equal(REDACTED_USER);
  });

  it('redacts nested transfers inside invoices and strips extra user fields', async () => {
    const lookup = sinon.stub().resolves(new Map<number, UserType>([
      [20, UserType.MEMBER],
      [21, UserType.LOCAL_ADMIN],
    ]));

    const payload = {
      transfers: [
        {
          id: 100,
          from: { id: SUBJECT_ID, firstName: 'Ada', lastName: 'Lovelace' },
          to: null as Record<string, unknown> | null,
          invoice: {
            id: 50,
            currentState: {
              state: 'SENT',
              changedBy: {
                id: 21,
                firstName: 'Admin',
                lastName: 'Person',
                nickname: 'chief',
                createdAt: '2025-01-01T00:00:00.000Z',
                updatedAt: '2025-01-02T00:00:00.000Z',
                pos: { id: 9, name: 'Desk' },
              },
            },
            transfer: {
              id: 101,
              from: { id: 20, firstName: 'Canary', lastName: 'Witness', nickname: 'cw' },
              to: { id: SUBJECT_ID, firstName: 'Ada', lastName: 'Lovelace' },
            },
          },
        },
      ],
    };

    const result = await redactOtherUsers(payload, SUBJECT_ID, lookup);

    const changedBy = result.transfers[0].invoice.currentState.changedBy as Record<string, unknown>;
    expect(changedBy).to.deep.equal(REDACTED_USER);
    expect(Object.keys(changedBy)).to.have.members(['id', 'firstName', 'lastName']);
    expect(result.transfers[0].invoice.transfer.from).to.deep.equal(REDACTED_USER);
    expect(result.transfers[0].invoice.transfer.to.id).to.equal(SUBJECT_ID);
  });

  it('matches user references with empty or undefined lastName and ignores non-user objects', async () => {
    const lookup = sinon.stub().resolves(new Map<number, UserType>([
      [30, UserType.MEMBER],
      [31, UserType.MEMBER],
    ]));

    const payload = {
      emptyLastName: { id: 30, firstName: 'Mono', lastName: '' },
      undefinedLastName: { id: 31, firstName: 'Undef', lastName: undefined as string | undefined },
      product: { id: 30, name: 'Beer', revision: 1 },
      wrappedProduct: { id: 31, name: 'Chips', count: 5 },
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
    };

    const result = await redactOtherUsers(payload, SUBJECT_ID, lookup);

    expect(result.emptyLastName).to.deep.equal(REDACTED_USER);
    expect(result.undefinedLastName).to.deep.equal(REDACTED_USER);
    expect(result.product).to.deep.equal({ id: 30, name: 'Beer', revision: 1 });
    expect(result.wrappedProduct).to.deep.equal({ id: 31, name: 'Chips', count: 5 });
    expect(result.createdAt).to.be.instanceOf(Date);
  });

  it('redacts shared references at every occurrence and tolerates cycles', async () => {
    const lookup = sinon.stub().resolves(new Map<number, UserType>([
      [40, UserType.MEMBER],
    ]));

    const shared = { id: 40, firstName: 'Canary', lastName: 'Witness' };
    const payload: Record<string, unknown> = {
      first: shared,
      second: shared,
    };
    payload.self = payload;

    const result = await redactOtherUsers(payload, SUBJECT_ID, lookup);

    expect(result.first).to.deep.equal(REDACTED_USER);
    expect(result.second).to.deep.equal(REDACTED_USER);
  });

  it('keeps the description of a reversal, which SudoSOS writes, and redacts the reversed manual transfer', async () => {
    const payload = {
      transfers: [
        { amountInclVat: {}, description: 'Typed by an admin', reversesId: null as number | null, reversedById: 2 },
        { amountInclVat: {}, description: 'Reversal of transfer 1', reversesId: 1, reversedById: null },
      ],
    };

    const result = await redactOtherUsers(payload, SUBJECT_ID, sinon.stub().resolves(new Map<number, UserType>()));

    expect(result.transfers.map((t) => t.description)).to.deep.equal([REDACTED_TEXT, 'Reversal of transfer 1']);
  });

  it('scrubs the markFulfilledExternally actor id for other persons, and the reason unless the subject wrote it', async () => {
    const uuid = '11111111-2222-3333-4444-555555555555';
    const lookup = sinon.stub().resolves(new Map<number, UserType>([
      [50, UserType.LOCAL_ADMIN],
      [51, UserType.ORGAN],
    ]));

    const payload = {
      transfers: [
        { description: `PaymentRequest ${uuid} fulfilled externally by 50: paid by bank` },
        { description: `PaymentRequest ${uuid} fulfilled externally by 999: unknown actor` },
        { description: `PaymentRequest ${uuid} fulfilled externally by ${SUBJECT_ID}: self` },
        { description: `PaymentRequest ${uuid} fulfilled externally by 51: organ` },
        { description: 'Manual transfer note' },
      ],
    };

    const result = await redactOtherUsers(payload, SUBJECT_ID, lookup);

    expect(lookup.firstCall.args[0]).to.have.members([50, 999, 51]);
    expect(result.transfers[0].description).to.equal(
      `PaymentRequest ${uuid} fulfilled externally by Redacted: ${REDACTED_TEXT}`,
    );
    expect(result.transfers[1].description).to.equal(
      `PaymentRequest ${uuid} fulfilled externally by Redacted: ${REDACTED_TEXT}`,
    );
    expect(result.transfers[2].description).to.equal(
      `PaymentRequest ${uuid} fulfilled externally by ${SUBJECT_ID}: self`,
    );
    // An organ's id is kept, but the reason is still free text someone else typed.
    expect(result.transfers[3].description).to.equal(
      `PaymentRequest ${uuid} fulfilled externally by 51: ${REDACTED_TEXT}`,
    );
    // Not transfer-shaped (no amountInclVat), so the manual transfer rule does not apply.
    expect(result.transfers[4].description).to.equal('Manual transfer note');
  });

  it('redacts descriptions of manual transfers and keeps those of linked transfers', async () => {
    const lookup = sinon.stub().resolves(new Map<number, UserType>());
    const amountInclVat = { amount: 100, currency: 'EUR', precision: 2 };
    const unlinked = {
      invoice: null as unknown, creditInvoice: null as unknown, deposit: null as unknown,
      payoutRequest: null as unknown, sellerPayout: null as unknown, fine: null as unknown,
      waivedFines: null as unknown, writeOff: null as unknown, inactiveAdministrativeCost: null as unknown,
      terminalPayment: null as unknown, paymentRequest: null as unknown,
    };

    const payload = {
      transfers: [
        { id: 1, amountInclVat, description: 'Alice paid you back for pizza', ...unlinked },
        { id: 2, amountInclVat, description: 'Payout Request', ...unlinked, payoutRequest: { id: 7 } },
        {
          id: 3,
          amountInclVat,
          description: 'Invoice Transfer',
          ...unlinked,
          invoice: {
            id: 8,
            addressee: 'Ada Lovelace',
            attention: 'Attn: Alice',
            reference: 'INV-8',
            description: 'Invoice for the borrel with Bob',
            totalInclVat: amountInclVat,
            // Nested transfer whose links were not loaded: looks manual, so fails closed.
            transfer: { id: 9, amountInclVat, description: 'Invoice Transfer' },
          },
        },
      ],
    };

    const result = await redactOtherUsers(payload, SUBJECT_ID, lookup);

    expect(result.transfers[0].description).to.equal(REDACTED_TEXT);
    expect(result.transfers[1].description).to.equal('Payout Request');
    expect(result.transfers[2].description).to.equal('Invoice Transfer');
    const invoice = result.transfers[2].invoice as {
      addressee: string;
      attention: string;
      reference: string;
      description: string;
      transfer: { description: string };
    };
    expect(invoice.addressee).to.equal('Ada Lovelace');
    expect(invoice.reference).to.equal('INV-8');
    expect(invoice.attention).to.equal(REDACTED_TEXT);
    expect(invoice.description).to.equal(REDACTED_TEXT);
    expect(invoice.transfer.description).to.equal(REDACTED_TEXT);
  });

  it('redacts invoice attention/description and preserves empty strings and creditInvoice structure', async () => {
    const lookup = sinon.stub().resolves(new Map<number, UserType>());
    const amountInclVat = { amount: 200, currency: 'EUR', precision: 2 };

    const payload = {
      invoice: {
        id: 1,
        addressee: 'Ada Lovelace',
        attention: '',
        reference: 'INV-1',
        description: '',
        totalInclVat: amountInclVat,
      },
      creditInvoice: {
        id: 2,
        addressee: 'Ada Lovelace',
        attention: 'c/o Bob',
        reference: 'INV-2',
        description: 'Refund discussed with Alice',
        totalInclVat: amountInclVat,
      },
    };

    const result = await redactOtherUsers(payload, SUBJECT_ID, lookup);

    expect(result.invoice.attention).to.equal('');
    expect(result.invoice.description).to.equal('');
    expect(result.invoice.addressee).to.equal('Ada Lovelace');
    expect(result.invoice.reference).to.equal('INV-1');
    expect(result.creditInvoice.attention).to.equal(REDACTED_TEXT);
    expect(result.creditInvoice.description).to.equal(REDACTED_TEXT);
    expect(result.creditInvoice.addressee).to.equal('Ada Lovelace');
    expect(result.creditInvoice.reference).to.equal('INV-2');
  });

  it('redacts seller payout reference and linked transfer description while ignoring banners', async () => {
    const lookup = sinon.stub().resolves(new Map<number, UserType>());
    const amountInclVat = { amount: 100, currency: 'EUR', precision: 2 };
    const subject = { id: SUBJECT_ID, firstName: 'Ada', lastName: 'Lovelace' };
    const unlinked = {
      invoice: null as unknown, creditInvoice: null as unknown, deposit: null as unknown,
      payoutRequest: null as unknown, sellerPayout: null as unknown, fine: null as unknown,
      waivedFines: null as unknown, writeOff: null as unknown, inactiveAdministrativeCost: null as unknown,
      terminalPayment: null as unknown, paymentRequest: null as unknown,
    };

    const payload = {
      transfers: [
        {
          id: 1,
          amountInclVat,
          description: 'Seller payout: Q1 payout for Alice',
          ...unlinked,
          sellerPayout: {
            id: 10,
            requestedBy: subject,
            startDate: '2026-01-01T00:00:00.000Z',
            endDate: '2026-04-01T00:00:00.000Z',
            reference: 'Q1 payout for Alice',
          },
        },
        {
          id: 2,
          amountInclVat,
          description: 'Seller payout: ',
          ...unlinked,
          sellerPayout: {
            id: 11,
            requestedBy: subject,
            startDate: '2026-04-01T00:00:00.000Z',
            endDate: '2026-07-01T00:00:00.000Z',
            reference: '',
          },
        },
        {
          id: 3,
          amountInclVat,
          description: 'Dev seed seller payout for Alice',
          ...unlinked,
          sellerPayout: {
            id: 12,
            requestedBy: subject,
            startDate: '2026-07-01T00:00:00.000Z',
            endDate: '2026-10-01T00:00:00.000Z',
            reference: 'Seed ref',
          },
        },
      ],
      banner: {
        id: 20,
        startDate: '2026-01-01T00:00:00.000Z',
        endDate: '2026-02-01T00:00:00.000Z',
        reference: 'Keep me',
      },
    };

    const result = await redactOtherUsers(payload, SUBJECT_ID, lookup);

    expect(result.transfers[0].description).to.equal(`Seller payout: ${REDACTED_TEXT}`);
    expect((result.transfers[0].sellerPayout as { reference: string }).reference).to.equal(REDACTED_TEXT);
    expect(result.transfers[1].description).to.equal('Seller payout: ');
    expect((result.transfers[1].sellerPayout as { reference: string }).reference).to.equal('');
    expect(result.transfers[2].description).to.equal(REDACTED_TEXT);
    expect((result.transfers[2].sellerPayout as { reference: string }).reference).to.equal(REDACTED_TEXT);
    expect(result.banner.reference).to.equal('Keep me');
  });

  it('fully redacts a fulfilment description on a transfer that looks manual', async () => {
    const lookup = sinon.stub().resolves(new Map<number, UserType>([[50, UserType.MEMBER]]));
    const uuid = '11111111-2222-3333-4444-555555555555';

    const payload = {
      transfer: {
        id: 1,
        amountInclVat: { amount: 100, currency: 'EUR', precision: 2 },
        description: `PaymentRequest ${uuid} fulfilled externally by 50: Alice paid cash`,
        paymentRequest: null as unknown,
      },
    };

    const result = await redactOtherUsers(payload, SUBJECT_ID, lookup);

    expect(result.transfer.description).to.equal(REDACTED_TEXT);
  });

  it('redacts payment request descriptions unless the subject created the request', async () => {
    const lookup = sinon.stub().resolves(new Map<number, UserType>([
      [60, UserType.MEMBER],
      [61, UserType.ORGAN],
    ]));
    const subject = { id: SUBJECT_ID, firstName: 'Ada', lastName: 'Lovelace' };

    const payload = {
      paymentRequests: [
        { uuid: 'a', for: subject, createdBy: { id: 60, firstName: 'Bo', lastName: 'B' }, description: 'For Alice and Ada' },
        { uuid: 'b', for: subject, createdBy: subject, description: 'My own link' },
        { uuid: 'c', for: subject, createdBy: { id: 61, firstName: 'BAC', lastName: '' }, description: 'Organ request' },
        { uuid: 'd', for: subject, createdBy: null as unknown, description: 'Creator unknown' },
        { uuid: 'e', for: subject, createdBy: subject, description: null as string | null },
      ],
      // The export's own minimal shape for requests the subject created: no createdBy, kept.
      createdPaymentRequests: [
        { uuid: 'f', for: { id: 60, firstName: 'Bo', lastName: 'B' }, description: 'Your share of the pizza' },
      ],
    };

    const result = await redactOtherUsers(payload, SUBJECT_ID, lookup);

    expect(result.paymentRequests.map((pr) => pr.description)).to.deep.equal([
      REDACTED_TEXT, 'My own link', REDACTED_TEXT, REDACTED_TEXT, null,
    ]);
    expect(result.createdPaymentRequests[0].description).to.equal('Your share of the pizza');
    expect(result.createdPaymentRequests[0].for).to.deep.equal(REDACTED_USER);
  });
});
