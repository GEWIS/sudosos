import { createRootRoute } from '@tanstack/react-router';
import { describe, expect, it } from 'vitest';
import { navItems, registerRoutes } from './routes';

describe('transactions-transfers routes', () => {
  it('registers the workspace and detail routes and gates the nav item on read access', () => {
    const authenticated = createRootRoute();
    const registered = registerRoutes({ authenticated } as never);
    expect(registered.authenticated).toHaveLength(3);
    expect(registered.authenticated.map((route) => (route.options as { path?: string }).path)).toEqual([
      '/transactions-transfers',
      '/transactions-transfers/transactions/$transactionId',
      '/transactions-transfers/transfers/$transferId',
    ]);
    expect(navItems).toHaveLength(1);
    expect(navItems[0]!.isAllowed({ can: () => true } as never)).toBe(true);
    expect(navItems[0]!.isAllowed({ can: () => false } as never)).toBe(false);
  });
});
