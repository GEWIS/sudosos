import { expect, test } from '@playwright/test';
import { backendUrl, body, deliver, ledger } from '../../drivers/balance-driver';
import { getWithToken } from '../../drivers/session-drivers';
import {
  loginLocalViaApi,
  runScenario,
  scenario,
  type ArrangedUserResult,
} from '../../fixtures/scenario';

test.use({ trace: 'off', video: 'off' });
test('own deposit and individual activity grants do not authorize wallet operations', async ({
  request,
}) => {
  test.setTimeout(60000);
  await scenario.reset();
  for (const [type, grant] of [
    ['INTEGRATION', 'Transaction'],
    ['INTEGRATION', 'Transfer'],
    ['INVOICE', ''],
    ['MEMBER', ''],
  ] as const) {
    const email = `${type}-${grant}@example.test`;
    const arranged = await runScenario<ArrangedUserResult>([
      'arrange-user',
      '--type',
      type,
      '--email',
      email,
      '--test-login',
      ...(grant ? ['--test-grant', grant] : []),
      ...(type === 'MEMBER' ? ['--inactive'] : []),
    ]);
    const { token, user } = await loginLocalViaApi(email, arranged.credentials.password);
    const path = `/users/${user.id}`;
    expect(await getWithToken(`${path}/financialmutations?take=5&skip=0`, token)).toBe(
      grant ? 403 : 200,
    );
    expect(await getWithToken(`${path}/deposits`, token)).toBe(grant === 'Transaction' ? 403 : 200);
    const response = await request.post(`${backendUrl}/stripe/deposit`, {
      headers: { Authorization: `Bearer ${token}` },
      data: body(1000),
    });
    if (type !== 'MEMBER') {
      expect(response.status()).toBe(403);
      continue;
    }
    expect(arranged.user.active).toBe(false);
    expect(response.status()).toBe(200);
    const attempt = await response.json();
    await deliver(attempt, 'succeeded', 400);
    await deliver(attempt, 'succeeded', 204, 'foreign');
    expect((await ledger(user.id, 0, 1)).deposits[0]?.states).toEqual([]);
  }
});
