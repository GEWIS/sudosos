import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  classifyPageTransition,
  createRouterViewTransitionOptions,
  isViewTransitionActive,
  markTransitioningTabs,
  normalizeTransitionPath,
  prefersReducedMotion,
  resolveDomTabTransition,
  silenceActiveViewTransition,
  supportsViewTransitionTypes,
  type TillTransitionType,
  type ViewTransitionType,
} from './view-transitions';

function stubViewTransitionSupport(supported: boolean) {
  const originalStart = (document as { startViewTransition?: unknown }).startViewTransition;
  const originalCss = window.CSS;

  Object.defineProperty(document, 'startViewTransition', {
    configurable: true,
    value: supported ? vi.fn() : undefined,
  });
  Object.defineProperty(window, 'CSS', {
    configurable: true,
    value: supported ? { supports: vi.fn(() => true) } : { supports: vi.fn(() => false) },
  });

  return () => {
    if (originalStart === undefined) {
      delete (document as { startViewTransition?: unknown }).startViewTransition;
    } else {
      Object.defineProperty(document, 'startViewTransition', {
        configurable: true,
        value: originalStart,
      });
    }
    Object.defineProperty(window, 'CSS', {
      configurable: true,
      value: originalCss,
    });
  };
}

function mountTabsFixture(
  values: readonly string[],
  activeValue: string | null,
): HTMLDivElement {
  const root = document.createElement('div');
  root.setAttribute('data-sudosos-tabs', '');
  const list = document.createElement('div');
  list.setAttribute('role', 'tablist');
  for (const val of values) {
    const trigger = document.createElement('button');
    trigger.setAttribute('role', 'tab');
    trigger.dataset.tabValue = val;
    trigger.setAttribute('data-state', val === activeValue ? 'active' : 'inactive');
    list.appendChild(trigger);
  }
  root.appendChild(list);
  document.body.appendChild(root);
  return root;
}

describe('view-transitions utilities', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    delete (document as { activeViewTransition?: unknown }).activeViewTransition;
    vi.restoreAllMocks();
  });

  describe('normalizeTransitionPath', () => {
    it('strips basepath, query strings, hashes, and trailing slashes', () => {
      expect(normalizeTransitionPath('/backoffice/catalog/?tab=containers', '/backoffice')).toBe(
        '/catalog',
      );
      expect(normalizeTransitionPath('/backoffice', '/backoffice')).toBe('/');
      expect(normalizeTransitionPath('/backoffice/', '/backoffice')).toBe('/');
      expect(normalizeTransitionPath('users/42#ledger')).toBe('/users/42');
      expect(normalizeTransitionPath('/')).toBe('/');
    });
  });

  describe('classifyPageTransition', () => {
    it('classifies peer, drill-down, and back navigations in backoffice', () => {
      const options = {
        basepath: '/backoffice',
        rootIsParent: false,
        excludePaths: ['/login', '/tos'],
      };

      expect(
        classifyPageTransition('/backoffice/catalog', '/backoffice/operations/banners', options),
      ).toBe('page-peer');
      expect(classifyPageTransition('/backoffice', '/backoffice/catalog', options)).toBe(
        'page-peer',
      );
      expect(classifyPageTransition('/backoffice/catalog', '/backoffice', options)).toBe(
        'page-peer',
      );
      expect(
        classifyPageTransition('/backoffice/catalog', '/backoffice/catalog/products/5', options),
      ).toBe('page-push');
      expect(
        classifyPageTransition('/backoffice/catalog/products/5', '/backoffice/catalog', options),
      ).toBe('page-pop');
      expect(
        classifyPageTransition('/backoffice/catalog', '/backoffice/catalog?tab=categories', options),
      ).toBeNull();
      expect(classifyPageTransition('/backoffice/login', '/backoffice/catalog', options)).toBeNull();
      expect(classifyPageTransition('/backoffice/catalog', '/backoffice/tos', options)).toBeNull();
    });

    it('treats root as parent in wallet', () => {
      const options = {
        rootIsParent: true,
        excludePaths: ['/login', '/auth', '/'],
      };

      expect(classifyPageTransition('/activity', '/profile', options)).toBe('page-peer');
      expect(classifyPageTransition('/auth/callback', '/activity', options)).toBeNull();
      expect(classifyPageTransition('/', '/activity', options)).toBeNull();

      const walletOptions = {
        rootIsParent: true,
        excludePaths: ['/login', '/auth'],
      };
      expect(classifyPageTransition('/', '/activity', walletOptions)).toBe('page-push');
      expect(classifyPageTransition('/activity', '/', walletOptions)).toBe('page-pop');
      expect(classifyPageTransition('/activity', '/profile', walletOptions)).toBe('page-peer');
    });
  });

  describe('resolveDomTabTransition and markTransitioningTabs', () => {
    it('computes directional tab types from visual trigger order and marks the active tabs root', () => {
      const firstRoot = mountTabsFixture(['only-one'], 'only-one');
      const catalogTabs = mountTabsFixture(['containers', 'products', 'categories'], 'containers');
      const otherTabs = mountTabsFixture(['permissions', 'people'], 'permissions');
      otherTabs.setAttribute('data-tabs-transitioning', 'true');

      expect(resolveDomTabTransition('containers', 'categories')).toBe('tab-next');
      expect(catalogTabs.getAttribute('data-tabs-transitioning')).toBe('true');
      expect(otherTabs.hasAttribute('data-tabs-transitioning')).toBe(false);
      expect(firstRoot.hasAttribute('data-tabs-transitioning')).toBe(false);

      const triggers = catalogTabs.querySelectorAll('[role="tab"]');
      triggers[0]?.setAttribute('data-state', 'inactive');
      triggers[2]?.setAttribute('data-state', 'active');

      expect(resolveDomTabTransition('categories', 'containers')).toBe('tab-prev');
      expect(resolveDomTabTransition('categories', undefined)).toBe('tab-prev');
      expect(resolveDomTabTransition('containers', 'containers')).toBeNull();
      expect(resolveDomTabTransition(undefined, undefined)).toBeNull();
      expect(resolveDomTabTransition('categories', 'unknown')).toBeNull();
    });

    it('falls back to fromTab or index zero when no trigger is marked active', () => {
      const tabs = mountTabsFixture(['overview', 'ledger', 'access'], null);
      expect(resolveDomTabTransition('overview', 'access')).toBe('tab-next');
      expect(resolveDomTabTransition('access', 'overview')).toBe('tab-prev');
      expect(resolveDomTabTransition(undefined, 'ledger')).toBe('tab-next');

      markTransitioningTabs(tabs);
      expect(tabs.getAttribute('data-tabs-transitioning')).toBe('true');
    });
  });

  describe('environment detection and router options', () => {
    it('reports reduced motion and active view transition state safely', () => {
      vi.spyOn(window, 'matchMedia').mockReturnValue({
        matches: true,
      } as MediaQueryList);
      expect(prefersReducedMotion()).toBe(true);

      expect(isViewTransitionActive()).toBe(false);
      vi.spyOn(document.documentElement, 'matches').mockImplementation(() => {
        throw new Error('unsupported selector');
      });
      expect(isViewTransitionActive()).toBe(false);
      vi.restoreAllMocks();

      Object.defineProperty(document, 'activeViewTransition', {
        configurable: true,
        value: {
          updateCallbackDone: Promise.resolve(),
          ready: Promise.resolve(),
          finished: Promise.resolve(),
        },
      });
      expect(isViewTransitionActive()).toBe(true);
    });

    it('returns false when view transition types are unsupported', () => {
      const restore = stubViewTransitionSupport(false);
      try {
        expect(supportsViewTransitionTypes()).toBe(false);
        expect(createRouterViewTransitionOptions()).toBe(false);
      } finally {
        restore();
      }
    });

    it('resolves page and tab transition types and silences interrupted active transitions', () => {
      const restore = stubViewTransitionSupport(true);
      try {
        expect(supportsViewTransitionTypes()).toBe(true);

        const options = createRouterViewTransitionOptions({
          basepath: '/backoffice',
          rootIsParent: false,
          excludePaths: ['/login'],
        });
        expect(options).not.toBe(false);
        if (options === false) return;

        expect(
          options.types({
            toLocation: { pathname: '/backoffice/catalog' },
            pathChanged: true,
          }),
        ).toBe(false);

        expect(
          options.types({
            fromLocation: { pathname: '/backoffice/catalog' },
            toLocation: { pathname: '/backoffice/operations/banners' },
            pathChanged: true,
          }),
        ).toBe(false);

        const main = document.createElement('main');
        main.setAttribute('data-sudosos-page-main', '');
        document.body.appendChild(main);

        const activeStub = {
          updateCallbackDone: Promise.reject(new Error('skipped')),
          ready: Promise.reject(new Error('skipped')),
          finished: Promise.reject(new Error('skipped')),
        };
        Object.defineProperty(document, 'activeViewTransition', {
          configurable: true,
          value: activeStub,
        });

        expect(
          options.types({
            fromLocation: { pathname: '/backoffice/catalog' },
            toLocation: { pathname: '/backoffice/operations/banners' },
            pathChanged: true,
          }),
        ).toEqual(['page-peer']);

        expect(
          options.types({
            fromLocation: { pathname: '/backoffice/catalog' },
            toLocation: { pathname: '/backoffice/login' },
            pathChanged: true,
          }),
        ).toBe(false);

        mountTabsFixture(['containers', 'products', 'categories'], 'containers');
        expect(
          options.types({
            fromLocation: { pathname: '/backoffice/catalog', search: { tab: 'containers' } },
            toLocation: { pathname: '/backoffice/catalog', search: { tab: 'categories' } },
            pathChanged: false,
          }),
        ).toEqual(['tab-next']);

        expect(
          options.types({
            fromLocation: { pathname: '/backoffice/catalog', search: { tab: 'containers', q: '' } },
            toLocation: { pathname: '/backoffice/catalog', search: { tab: 'containers', q: 'bar' } },
            pathChanged: false,
          }),
        ).toBe(false);
      } finally {
        restore();
      }
    });

    it('includes till transition types in ViewTransitionType and silences active transitions safely', () => {
      const tillTypes: readonly TillTransitionType[] = ['till-unlock', 'till-lock'];
      const viewTypes: readonly ViewTransitionType[] = tillTypes;
      expect(viewTypes).toEqual(['till-unlock', 'till-lock']);

      expect(() => silenceActiveViewTransition()).not.toThrow();
      Object.defineProperty(document, 'activeViewTransition', {
        configurable: true,
        value: {
          updateCallbackDone: Promise.reject(new Error('aborted')),
          ready: Promise.reject(new Error('aborted')),
          finished: Promise.reject(new Error('aborted')),
        },
      });
      expect(() => silenceActiveViewTransition()).not.toThrow();
    });
  });
});
