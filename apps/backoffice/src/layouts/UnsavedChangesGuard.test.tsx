// @vitest-environment happy-dom
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Link,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UnsavedChangesGuard } from './UnsavedChangesGuard';

describe('UnsavedChangesGuard', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    host.remove();
  });

  async function mountEditor(initialDirty: boolean) {
    const rootRoute = createRootRoute({ component: () => <Outlet /> });
    const listRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/list',
      component: () => <div data-testid="list-page">List</div>,
    });
    const editRoute = createRoute({
      getParentRoute: () => rootRoute,
      path: '/edit',
      component: function EditPage() {
        const [dirty, setDirty] = useState(initialDirty);
        return (
          <div data-testid="edit-page">
            <UnsavedChangesGuard dirty={dirty} harmlessSearchKey="open" />
            <button onClick={() => setDirty(false)} type="button">
              Mark clean
            </button>
            <Link to="/list">Go to list</Link>
          </div>
        );
      },
    });
    const history = createMemoryHistory({ initialEntries: ['/edit'] });
    const router = createRouter({
      routeTree: rootRoute.addChildren([listRoute, editRoute]),
      history,
    });
    await router.load();

    await act(async () => {
      root.render(<RouterProvider router={router} />);
    });
    return router;
  }

  it('allows navigation immediately when there are no unsaved changes', async () => {
    await mountEditor(false);
    const link = host.querySelector<HTMLAnchorElement>('a');
    await act(async () => {
      link?.click();
    });
    expect(host.querySelector('[data-testid="list-page"]')).not.toBeNull();
  });

  it('blocks navigation when dirty, stays on Cancel, and leaves on Leave without saving', async () => {
    await mountEditor(true);
    const link = host.querySelector<HTMLAnchorElement>('a');

    await act(async () => {
      link?.click();
    });
    expect(host.querySelector('[data-testid="edit-page"]')).not.toBeNull();
    const dialog = document.body.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog).not.toBeNull();
    const cancelBtn = Array.from(dialog?.querySelectorAll('button') ?? []).find(
      (btn) => btn.textContent === 'Cancel',
    );
    expect(cancelBtn).toBeDefined();

    await act(async () => {
      cancelBtn?.click();
    });
    expect(host.querySelector('[data-testid="edit-page"]')).not.toBeNull();

    await act(async () => {
      link?.click();
    });
    const closeBtn = document.body.querySelector<HTMLButtonElement>('[role="dialog"] button[aria-label="Close"]');
    if (closeBtn) {
      await act(async () => {
        closeBtn.click();
      });
      expect(host.querySelector('[data-testid="edit-page"]')).not.toBeNull();
      await act(async () => {
        link?.click();
      });
    }
    const leaveBtn = Array.from(document.body.querySelectorAll('button')).find(
      (btn) => btn.textContent === 'Leave without saving',
    );
    expect(leaveBtn).toBeDefined();

    await act(async () => {
      leaveBtn?.click();
    });
    expect(host.querySelector('[data-testid="list-page"]')).not.toBeNull();
  });

  it('ignores changes to the harmless search key but blocks every other search change', async () => {
    const router = await mountEditor(true);
    const go = (search: string) =>
      act(async () => {
        void router.navigate({ href: `/edit${search}` });
      });
    await go('?open=1');
    expect(router.state.location.search).toEqual({ open: 1 });
    expect(document.body.querySelector('[role="dialog"]')).toBeNull();
    await go('?open=1&tab=other');
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
    expect(router.state.location.search).toEqual({ open: 1 });
  });

  it('renders nothing safely when mounted outside a router', async () => {
    await act(async () => {
      root.render(<UnsavedChangesGuard dirty />);
    });
    expect(host.innerHTML).toBe('');
  });
});
