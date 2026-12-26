import { describe, expect, it } from 'vitest';
import { createMemoryHistory, createRouter } from 'vue-router';
import { takeGewisWebToken } from './gewisWebCallback';

async function openPage(url: string) {
  const component = { render: () => null };
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', component },
      { path: '/home', component },
    ],
  });
  await router.push(url);
  return router;
}

function nextNavigation(router: Awaited<ReturnType<typeof openPage>>) {
  return new Promise<void>((resolve) => {
    const stop = router.afterEach(() => {
      stop();
      resolve();
    });
  });
}

describe('takeGewisWebToken', () => {
  it.each(['/login#token=aaa.bbb-_.ccc', '/login?token=aaa.bbb-_.ccc'])(
    'takes the token from %s and clears it from the address and the history',
    async (url) => {
      const router = await openPage(url);

      const cleared = nextNavigation(router);
      expect(takeGewisWebToken(router)).toBe('aaa.bbb-_.ccc');
      await cleared;
      expect(router.currentRoute.value.fullPath).toBe('/login');
      expect(takeGewisWebToken(router)).toBeUndefined();

      await router.push('/home');
      const wentBack = nextNavigation(router);
      router.back();
      await wentBack;
      expect(router.currentRoute.value.fullPath).toBe('/login');
    },
  );

  it.each(['/login', '/login#section', '/login?other=1'])('returns undefined for %s', async (url) => {
    const router = await openPage(url);

    expect(takeGewisWebToken(router)).toBeUndefined();
    expect(router.currentRoute.value.fullPath).toBe(url);
  });

  it.each(['/login#token=', '/login?token=', '/login?token=a&token=b'])('returns null for %s', async (url) => {
    const router = await openPage(url);

    expect(takeGewisWebToken(router)).toBeNull();
  });
});
