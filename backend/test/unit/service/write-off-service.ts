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

import { defaultContext, finishTestDB } from '../../helpers/test-helpers';
import { truncateAllTables } from '../../helpers/database-helpers';
import { DataSource } from 'typeorm';
import { Express } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import TokenHandler from '../../../src/authentication/token-handler';
import RoleManager from '../../../src/rbac/role-manager';
import WriteOff from '../../../src/entity/transactions/write-off';
import { expect } from 'chai';
import WriteOffService from '../../../src/service/write-off-service';
import UserService from '../../../src/service/user-service';
import PaymentRequest from '../../../src/entity/payment-request/payment-request';
import { PaymentRequestStatus } from '../../../src/entity/payment-request/payment-request-status';
import { ADMIN_USER, inUserContext, UserFactory } from '../../helpers/user-factory';
import User, { UserType } from '../../../src/entity/user/user';
import NfcAuthenticator from '../../../src/entity/authenticator/nfc-authenticator';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import { WriteOffNotAllowedError } from '../../../src/errors';
import { StripeClientStubs, stubStripeClient } from '../../helpers/stripe-helpers';
import VatGroup from '../../../src/entity/vat-group';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import { WriteOffSeeder } from '../../seed';
import Transfer from '../../../src/entity/transactions/transfer';
import BalanceService from '../../../src/service/balance-service';
import { toMySQLString } from '../../../src/helpers/timestamps';

describe('WriteOffService', () => {
  let ctx: {
    app: Express;
    specification: SwaggerSpecification;
    roleManager: RoleManager;
    connection: DataSource;
    tokenHandler: TokenHandler;
    writeOffs: WriteOff[];
    actor: User;
  };

  beforeAll(async () => {
    const c = { ...await defaultContext() };
    await truncateAllTables(c.connection);

    const vg = await (VatGroup.create({ percentage: 21, deleted: false, hidden: false, name: 'High VAT' })).save();
    ServerSettingsStore.deleteInstance();
    const serverSettingsStore = await ServerSettingsStore.getInstance().initialize();
    await serverSettingsStore.setSetting('highVatGroupId', vg.id);

    const writeOffs = await new WriteOffSeeder().seed();
    const actor = await (await UserFactory(await ADMIN_USER())).get();
    ctx = { ...c, writeOffs, actor };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('getWriteOffs function', () => {
    it('should return all write-offs with no input specification', async () => {
      const [records, count] = await new WriteOffService().getWriteOffs();
      expect(records.length).to.equal(ctx.writeOffs.length);
      expect(count).to.equal(ctx.writeOffs.length);
      expect(records.map(writeOff => writeOff.id)).to.deep.equalInAnyOrder(ctx.writeOffs.map(writeOff => writeOff.id));
    });
    it('should order write-offs with the same creation date by id across pages', async () => {
      const ids = ctx.writeOffs.map((w) => w.id).sort((a, b) => b - a);
      expect(ids.length).to.be.greaterThan(1);
      await ctx.connection.query('UPDATE write_off SET createdAt = ?', [toMySQLString(new Date())]);

      const paged: number[] = [];
      for (let skip = 0; skip < ids.length; skip++) {
        const [page] = await new WriteOffService().getWriteOffs({}, { take: 1, skip });
        paged.push(...page.map((w) => w.id));
      }
      expect(paged).to.deep.equal(ids);
    });
  });
  describe('getOptions function', () => {
    it('should return all write-offs with no input specification', async () => {
      const options = WriteOffService.getOptions({});
      const res = await WriteOff.find(options);
      expect(res.length).to.equal(ctx.writeOffs.length);
      expect(res.map(writeOff => writeOff.id)).to.deep.equalInAnyOrder(ctx.writeOffs.map(writeOff => writeOff.id));
    });
    it('should return all write-offs with toId filter', async () => {
      const writeOff = ctx.writeOffs[0];
      const options = WriteOffService.getOptions({ toId: writeOff.to.id });
      const res = await WriteOff.find(options);
      expect(res.length).to.be.greaterThan(0);
      res.forEach((w) => {
        expect(w.to.id).to.equal(writeOff.to.id);
      });
    });
    it('should return single write-off if id is specified', async () => {
      const writeOff = ctx.writeOffs[0];
      const options = WriteOffService.getOptions({ writeOffId: writeOff.id });
      const res = await WriteOff.findOne(options);
      expect(res).to.not.be.undefined;
      expect(res.id).to.equal(writeOff.id);
    });
  });
  describe('createWriteOff function', () => {
    it('should create a write-off', async () => {
      const amount = 100;
      const builder = await (await UserFactory()).addBalance(-amount);
      await inUserContext([await builder.get()], async (user: User) => {
        const writeOff = await (new WriteOffService()).createWriteOffAndCloseUser(user, ctx.actor);
        expect(writeOff.amount.getAmount()).to.equal(100);
        expect(writeOff.to.id).to.equal(user.id);
        expect(writeOff.transfer).to.not.be.undefined;
        expect(writeOff.transfer.amountInclVat.getAmount()).to.equal(100);
        expect(writeOff.transfer.to.id).to.equal(user.id);
        const u = await User.findOne({ where: { id: user.id } });
        expect(u.deleted).to.be.true;
        expect(u.active).to.be.false;
      });
    });
    it('should leave the write-off and a zero balance when the account is reopened', async () => {
      const builder = await (await UserFactory()).addBalance(-1000);
      await inUserContext([await builder.get()], async (user: User) => {
        const debtLink = await PaymentRequest.save(Object.assign(new PaymentRequest(), {
          for: user,
          createdBy: ctx.actor,
          amount: DineroTransformer.Instance.from(1000),
          expiresAt: new Date(Date.now() + 86400000),
        }));
        const writeOff = await new WriteOffService().createWriteOffAndCloseUser(user, ctx.actor);

        await new UserService().reopenUser(user.id, ctx.actor);

        expect((await User.findOneByOrFail({ id: user.id })).deleted).to.be.false;
        expect((await new BalanceService().getBalance(user.id)).amount.amount).to.equal(0);
        expect(await WriteOff.existsBy({ id: writeOff.id })).to.be.true;
        expect((await PaymentRequest.findOneByOrFail({ id: debtLink.id })).status).to.equal(PaymentRequestStatus.CANCELLED);
      });
    });
    it('should error when user has positive balance', async () => {
      const amount = 100;
      const builder = await (await UserFactory()).addBalance(amount);
      await inUserContext([await builder.get()], async (user: User) => {
        const func = async () => (new WriteOffService()).createWriteOffAndCloseUser(user, ctx.actor);
        await expect(func()).to.be.rejectedWith('User has balance, cannot create write off');
      });
    });
    it('should error when user has a zero balance', async () => {
      await inUserContext([await (await UserFactory()).get()], async (user: User) => {
        await expect((new WriteOffService()).createWriteOffAndCloseUser(user, ctx.actor))
          .to.be.rejectedWith('User has balance, cannot create write off');
        expect(await WriteOff.count({ where: { to: { id: user.id } } })).to.equal(0);
      });
    });
    it('should error if the HIGH VAT group is deleted', async () => {
      const id = ServerSettingsStore.getInstance().getSetting('highVatGroupId') as number;
      await VatGroup.update(id, { deleted: true });

      try {
        const builder = await (await UserFactory()).addBalance(-100);
        await inUserContext([await builder.get()], async (user: User) => {
          await expect((new WriteOffService()).createWriteOffAndCloseUser(user, ctx.actor))
            .to.be.rejectedWith('High vat group not found or deleted');
          expect(await WriteOff.count({ where: { to: { id: user.id } } })).to.equal(0);
        });
      } finally {
        await VatGroup.update(id, { deleted: false });
      }
    });
    it('should error and save nothing if HIGH VAT is not set', async () => {
      const id = ServerSettingsStore.getInstance().getSetting('highVatGroupId');
      await ServerSettingsStore.getInstance().setSetting('highVatGroupId', -1);

      try {
        const amount = -100;
        const builder = await (await UserFactory()).addBalance(amount);
        await inUserContext([await builder.get()], async (user: User) => {
          const func = async () => (new WriteOffService()).createWriteOffAndCloseUser(user, ctx.actor);
          await expect(func()).to.be.rejectedWith('High vat group not found');

          expect(await WriteOff.count({ where: { to: { id: user.id } } })).to.equal(0);
          expect(await Transfer.count({ where: { to: { id: user.id }, description: 'Write off' } })).to.equal(0);
          const balance = await new BalanceService().getBalance(user.id);
          expect(balance.amount.amount).to.equal(amount);
          const u = await User.findOne({ where: { id: user.id } });
          expect(u.active).to.be.true;
          expect(u.deleted).to.be.false;
        });
      } finally {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', id);
      }
    });
    it('should refuse to write off your own account', async () => {
      const builder = await (await UserFactory()).addBalance(-100);
      await inUserContext([await builder.get()], async (user: User) => {
        const error = await new WriteOffService().createWriteOffAndCloseUser(user, user).catch((e) => e);
        expect(error).to.be.instanceOf(WriteOffNotAllowedError);
        expect(error.code).to.equal('CANNOT_WRITE_OFF_SELF');
        expect(await WriteOff.count({ where: { to: { id: user.id } } })).to.equal(0);
        expect((await User.findOne({ where: { id: user.id } })).deleted).to.be.false;
      });
    });
    [UserType.INVOICE, UserType.ORGAN, UserType.LOCAL_ADMIN, UserType.INTEGRATION].forEach((type) => {
      it(`should refuse to write off a user of type ${type}`, async () => {
        const builder = await (await UserFactory()).addBalance(-100);
        builder.user.type = type;
        await inUserContext([await builder.get()], async (user: User) => {
          const error = await new WriteOffService().createWriteOffAndCloseUser(user, ctx.actor).catch((e) => e);
          expect(error).to.be.instanceOf(WriteOffNotAllowedError);
          expect(error.code).to.equal('INVALID_USER_TYPE');
          expect(await WriteOff.count({ where: { to: { id: user.id } } })).to.equal(0);
          expect((await User.findOne({ where: { id: user.id } })).deleted).to.be.false;
        });
      });
    });
    it('should write off a local user', async () => {
      const builder = await (await UserFactory()).addBalance(-100);
      builder.user.type = UserType.LOCAL_USER;
      await inUserContext([await builder.get()], async (user: User) => {
        const writeOff = await new WriteOffService().createWriteOffAndCloseUser(user, ctx.actor);
        expect(writeOff.amount.getAmount()).to.equal(100);
      });
    });
    it('should remove the NFC card of the closed account', async () => {
      const builder = await (await UserFactory()).addBalance(-100);
      await inUserContext([await builder.get()], async (user: User) => {
        await NfcAuthenticator.save({ userId: user.id, nfcCode: 'writtenOffUserNfc' });
        await new WriteOffService().createWriteOffAndCloseUser(user, ctx.actor);
        expect(await NfcAuthenticator.count({ where: { userId: user.id } })).to.equal(0);
      });
    });

    describe('with an unpaid Stripe deposit', () => {
      let stripe: StripeClientStubs;

      beforeEach(() => {
        stripe = stubStripeClient();
        stripe.paymentIntentsRetrieve.resolves({ status: 'requires_payment_method' });
        stripe.paymentIntentsCancel.resolves({ status: 'canceled' });
      });

      afterEach(() => {
        stripe.factory.restore();
      });

      async function addDeposit(user: User) {
        const stripePaymentIntent = await StripePaymentIntent.save({
          stripeId: `pi_write_off_${user.id}`, amount: DineroTransformer.Instance.from(1000),
        });
        await StripeDeposit.save({ stripePaymentIntent, to: user });
      }

      it('should cancel the deposit when the debt is written off', async () => {
        const builder = await (await UserFactory()).addBalance(-100);
        await inUserContext([await builder.get()], async (user: User) => {
          await addDeposit(user);
          await new WriteOffService().createWriteOffAndCloseUser(user, ctx.actor);
          expect(stripe.paymentIntentsCancel).to.have.been.calledOnce;
        });
      });
      it('should leave the deposit alone when the user is not in debt', async () => {
        const builder = await (await UserFactory()).addBalance(100);
        await inUserContext([await builder.get()], async (user: User) => {
          await addDeposit(user);
          await expect(new WriteOffService().createWriteOffAndCloseUser(user, ctx.actor))
            .to.be.rejectedWith('User has balance, cannot create write off');
          expect(stripe.paymentIntentsCancel).to.not.have.been.called;
        });
      });
      it('should leave the deposit alone when the high VAT group is not set', async () => {
        const id = ServerSettingsStore.getInstance().getSetting('highVatGroupId');
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', -1);
        try {
          const builder = await (await UserFactory()).addBalance(-100);
          await inUserContext([await builder.get()], async (user: User) => {
            await addDeposit(user);
            await expect(new WriteOffService().createWriteOffAndCloseUser(user, ctx.actor))
              .to.be.rejectedWith('High vat group not found');
            expect(stripe.paymentIntentsCancel).to.not.have.been.called;
          });
        } finally {
          await ServerSettingsStore.getInstance().setSetting('highVatGroupId', id);
        }
      });
    });
  });
});
