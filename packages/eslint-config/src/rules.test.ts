import { describe, expect, it } from 'vitest';
import { ESLint } from 'eslint';
import { createSudososConfig } from './index.js';

async function lintSnippet(
  code: string,
  filePath: string,
  layer: 'app' | 'auth' | 'ui' | 'api' | 'lib' = 'app',
) {
  const eslint = new ESLint({
    overrideConfigFile: true,
    overrideConfig: createSudososConfig({ layer }),
  });
  const [result] = await eslint.lintText(code, { filePath });
  return result?.messages ?? [];
}

describe('@sudosos/eslint-config deslop guardrails', () => {
  it('1. blocks imports from quarantined frontend/ and legacy Vue/OpenVue packages', async () => {
    const legacyPathMsgs = await lintSnippet(
      `import { x } from '../../../frontend/lib/common/src/index';\nexport const y = x;\n`,
      'apps/wallet/src/features/balance/views/TestView.tsx',
    );
    expect(legacyPathMsgs.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true);

    const vueMsgs = await lintSnippet(
      `import { ref } from 'vue';\nexport const x = ref(1);\n`,
      'apps/wallet/src/features/balance/views/TestView.tsx',
    );
    expect(vueMsgs.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true);
  });

  it('2. blocks Pinia, Redux, and Zustand store libraries', async () => {
    const msgs = await lintSnippet(
      `import { create } from 'zustand';\nexport const useStore = create(() => ({}));\n`,
      'apps/wallet/src/features/balance/hooks/useBalance.ts',
    );
    expect(msgs.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true);
  });

  it('3. blocks direct axios, @gewis/sudosos-client, fetch, and raw useQuery in apps/', async () => {
    const queryMsgs = await lintSnippet(
      `import { useQuery } from '@tanstack/react-query';\nexport function useX() { return useQuery({ queryKey: ['x'], queryFn: () => 1 }); }\n`,
      'apps/wallet/src/features/balance/hooks/useX.ts',
    );
    expect(queryMsgs.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true);

    const fetchMsgs = await lintSnippet(
      `export function load() { return fetch('/api/balance'); }\n`,
      'apps/wallet/src/features/balance/hooks/useX.ts',
    );
    expect(fetchMsgs.some((m) => m.ruleId === 'no-restricted-syntax')).toBe(true);

    const apiLayerMsgs = await lintSnippet(
      `export function load() { return fetch('/api/balance'); }\n`,
      'packages/api/src/http.ts',
      'api',
    );
    expect(apiLayerMsgs).toEqual([]);
  });

  it('blocks direct socket.io-client imports in apps/', async () => {
    const msgs = await lintSnippet(
      `import { io } from 'socket.io-client';\nexport const socket = io();\n`,
      'apps/pos/src/features/sales/hooks/useSales.ts',
    );
    expect(msgs.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true);
  });

  it('4. blocks direct radix-ui imports in apps/ while allowing them in packages/ui', async () => {
    const appMsgs = await lintSnippet(
      `import { Dialog } from 'radix-ui';\nexport const D = Dialog;\n`,
      'apps/wallet/src/features/balance/components/Modal.tsx',
    );
    expect(appMsgs.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true);

    const uiMsgs = await lintSnippet(
      `import { Dialog } from 'radix-ui';\nexport const D = Dialog;\n`,
      'packages/ui/src/components/Dialog.tsx',
      'ui',
    );
    expect(uiMsgs).toEqual([]);
  });

  it('5. blocks raw hex colors and CSS imports in app features', async () => {
    const hexMsgs = await lintSnippet(
      `export function Box() { return <div className="bg-[#D40000]">hi</div>; }\n`,
      'apps/wallet/src/features/balance/components/Box.tsx',
    );
    expect(hexMsgs.some((m) => m.ruleId === 'sudosos/no-raw-hex-colors')).toBe(true);

    const cssMsgs = await lintSnippet(
      `import './box.css';\nexport const x = 1;\n`,
      'apps/wallet/src/features/balance/components/Box.tsx',
    );
    expect(cssMsgs.some((m) => m.ruleId === 'sudosos/no-css-in-features')).toBe(true);
  });

  it('6. blocks raw useEffect, location.reload, and setTimeout in apps/ and packages/auth', async () => {
    const effectMsgs = await lintSnippet(
      `import { useEffect } from 'react';\nexport function A() { useEffect(() => {}, []); return null; }\n`,
      'apps/wallet/src/features/balance/views/A.tsx',
    );
    expect(effectMsgs.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true);

    const authEffectMsgs = await lintSnippet(
      `import { useEffect } from 'react';\nexport function Callback() { useEffect(() => {}, []); return null; }\n`,
      'packages/auth/src/components/GewiswebCallback.tsx',
      'auth',
    );
    expect(authEffectMsgs.some((m) => m.ruleId === 'no-restricted-imports')).toBe(true);

    const authTimerMsgs = await lintSnippet(
      `export function delay() { setTimeout(() => {}, 100); }\n`,
      'packages/auth/src/components/GewiswebCallback.tsx',
      'auth',
    );
    expect(authTimerMsgs.some((m) => m.ruleId === 'no-restricted-syntax')).toBe(true);

    const apiEffectMsgs = await lintSnippet(
      `import { useEffect } from 'react';\nexport function useSub() { useEffect(() => {}, []); }\n`,
      'packages/api/src/session.tsx',
      'api',
    );
    expect(apiEffectMsgs).toEqual([]);

    const reloadMsgs = await lintSnippet(
      `export function refresh() { window.location.reload(); }\n`,
      'apps/wallet/src/features/balance/views/A.tsx',
    );
    expect(reloadMsgs.some((m) => m.ruleId === 'no-restricted-syntax')).toBe(true);

    const timerMsgs = await lintSnippet(
      `export function delay() { setTimeout(() => {}, 100); }\n`,
      'apps/wallet/src/features/balance/views/A.tsx',
    );
    expect(timerMsgs.some((m) => m.ruleId === 'no-restricted-syntax')).toBe(true);
  });

  it('7. blocks cross-feature and app-shell-to-feature imports while allowing intra-feature imports', async () => {
    const relBadMsgs = await lintSnippet(
      `import { x } from '../../activity/hooks/useActivity';\nexport const y = x;\n`,
      'apps/wallet/src/features/balance/views/BalanceView.tsx',
    );
    expect(relBadMsgs.some((m) => m.ruleId === 'sudosos/no-cross-feature-imports')).toBe(true);

    const aliasBadMsgs = await lintSnippet(
      `import { x } from '@/features/activity/hooks/useActivity';\nexport const y = x;\n`,
      'apps/wallet/src/features/balance/views/BalanceView.tsx',
    );
    expect(aliasBadMsgs.some((m) => m.ruleId === 'sudosos/no-cross-feature-imports')).toBe(true);

    const shellToFeatureMsgs = await lintSnippet(
      `import { PublicLayout } from './features/session/layouts';\nexport const L = PublicLayout;\n`,
      'apps/wallet/src/router.tsx',
    );
    expect(shellToFeatureMsgs.some((m) => m.ruleId === 'sudosos/no-cross-feature-imports')).toBe(
      true,
    );

    const shellToLayoutMsgs = await lintSnippet(
      `import { PublicLayout } from './layouts/PublicLayout';\nexport const L = PublicLayout;\n`,
      'apps/wallet/src/router.tsx',
    );
    expect(shellToLayoutMsgs).toEqual([]);

    const goodMsgs = await lintSnippet(
      `import { x } from '../hooks/useBalance';\nexport const y = x;\n`,
      'apps/wallet/src/features/balance/views/BalanceView.tsx',
    );
    expect(goodMsgs).toEqual([]);
  });

  it('8. enforces hook filename conventions under hooks/', async () => {
    const badMsgs = await lintSnippet(
      `export const x = 1;\n`,
      'apps/wallet/src/features/balance/hooks/balanceHelper.ts',
    );
    expect(badMsgs.some((m) => m.ruleId === 'sudosos/hook-filename-convention')).toBe(true);

    const goodHookMsgs = await lintSnippet(
      `export function useBalanceSummary() { return 1; }\n`,
      'apps/wallet/src/features/balance/hooks/useBalanceSummary.ts',
    );
    expect(goodHookMsgs).toEqual([]);

    const goodPureMsgs = await lintSnippet(
      `export function formatCents(cents: number) { return cents / 100; }\n`,
      'apps/wallet/src/features/balance/hooks/balance.pure.ts',
    );
    expect(goodPureMsgs).toEqual([]);
  });

  it('9. blocks @ts-ignore, explicit any, and undocumented eslint-disable comments', async () => {
    const msgs = await lintSnippet(
      `// eslint-disable-next-line @typescript-eslint/no-explicit-any\nexport const x: any = 1;\n`,
      'apps/wallet/src/features/balance/hooks/balance.pure.ts',
    );
    expect(
      msgs.some((m) => m.ruleId === '@eslint-community/eslint-comments/require-description'),
    ).toBe(true);

    const tsIgnoreMsgs = await lintSnippet(
      `// @ts-ignore\nexport const x: number = 'bad';\n`,
      'apps/wallet/src/features/balance/hooks/balance.pure.ts',
    );
    expect(tsIgnoreMsgs.some((m) => m.ruleId === '@typescript-eslint/ban-ts-comment')).toBe(true);
  });

  it('10. blocks module-level mutable let/var state in apps/ and packages/auth while allowing local let and tests', async () => {
    const appMutableMsgs = await lintSnippet(
      `let resetLink: string | null = null;\nexport function take() { const v = resetLink; resetLink = null; return v; }\n`,
      'apps/wallet/src/features/session/credential-handoff.ts',
    );
    expect(appMutableMsgs.some((m) => m.ruleId === 'sudosos/no-module-mutable-state')).toBe(true);

    const authMutableMsgs = await lintSnippet(
      `export let cachedNonce = '';\n`,
      'packages/auth/src/gewisweb.ts',
      'auth',
    );
    expect(authMutableMsgs.some((m) => m.ruleId === 'sudosos/no-module-mutable-state')).toBe(true);

    const localLetMsgs = await lintSnippet(
      `export function sum(xs: number[]) { let total = 0; for (const x of xs) total += x; return total; }\n`,
      'apps/wallet/src/features/balance/hooks/balance.pure.ts',
    );
    expect(localLetMsgs).toEqual([]);

    const testMutableMsgs = await lintSnippet(
      `let count = 0;\nexport function inc() { count += 1; return count; }\n`,
      'apps/wallet/src/features/session/session.test.ts',
    );
    expect(testMutableMsgs).toEqual([]);
  });
  it('11. blocks code comments, allows tool directives, and cannot be disabled', async () => {
    const file = 'apps/wallet/src/features/balance/hooks/balance.pure.ts';
    const commentIds = async (code: string, path = file) =>
      (await lintSnippet(code, path)).map((m) => m.ruleId);

    expect(await commentIds(`// the balance in cents\nexport const cents = 1;\n`)).toContain('sudosos/no-comments');
    expect(await commentIds(`/** The balance. */\nexport const cents = 1;\n`)).toContain('sudosos/no-comments');
    expect(await commentIds(`export const cents = 1; // trailing\n`)).toContain('sudosos/no-comments');
    expect(
      await commentIds(
        `export function A() { return <div>{/* note */}</div>; }\n`,
        'apps/wallet/src/features/balance/components/A.tsx',
      ),
    ).toContain('sudosos/no-comments');

    expect(
      await commentIds(
        `// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the third-party type is wrong\nexport const x: any = 1;\n`,
      ),
    ).not.toContain('sudosos/no-comments');
    expect(
      await commentIds(
        `// @vitest-environment happy-dom\nexport const x = 1;\n`,
        'apps/wallet/src/features/balance/balance.test.ts',
      ),
    ).not.toContain('sudosos/no-comments');
    expect(
      await commentIds(`/** @type {number} */\nexport const x = 1;\n`, 'apps/wallet/vite.config.js'),
    ).not.toContain('sudosos/no-comments');
    expect(
      await commentIds(`/** The port. @type {number} */\nexport const x = 1;\n`, 'apps/wallet/vite.config.js'),
    ).toContain('sudosos/no-comments');

    expect(
      await commentIds(
        `/* eslint-disable sudosos/no-comments -- keep my notes */\n// a note\nexport const x = 1;\n`,
      ),
    ).toContain('@eslint-community/eslint-comments/no-restricted-disable');
  });

  it('12. removes comments with --fix without leaving blank lines or empty JSX containers', async () => {
    const eslint = new ESLint({
      overrideConfigFile: true,
      overrideConfig: createSudososConfig({ layer: 'app' }),
      fix: true,
    });
    const [result] = await eslint.lintText(
      `export function A() {\n  // first\n  const a = 1; // trailing\n\n  /** block */\n  return <div>\n    {/* note */}\n    {a}\n  </div>;\n}\n`,
      { filePath: 'apps/wallet/src/features/balance/components/A.tsx' },
    );
    expect(result?.output).toBe(
      `export function A() {\n  const a = 1;\n\n  return <div>\n    {a}\n  </div>;\n}\n`,
    );

    const [header] = await eslint.lintText(`/** File notes. */\n\nexport const a = 1;\n`, {
      filePath: 'apps/wallet/src/features/balance/hooks/balance.pure.ts',
    });
    expect(header?.output).toBe(`export const a = 1;\n`);
  });

  it('13. blocks raw <main> in wallet and backoffice while allowing it in packages/ui and apps/pos', async () => {
    const walletMsgs = await lintSnippet(
      `export function Layout() { return <div><main>hi</main></div>; }\n`,
      'apps/wallet/src/layouts/CustomLayout.tsx',
    );
    expect(walletMsgs.some((m) => m.ruleId === 'sudosos/no-raw-page-main')).toBe(true);

    const backofficeMsgs = await lintSnippet(
      `export function Layout() { return <div><main>hi</main></div>; }\n`,
      'apps/backoffice/src/layouts/CustomLayout.tsx',
    );
    expect(backofficeMsgs.some((m) => m.ruleId === 'sudosos/no-raw-page-main')).toBe(true);

    const posMsgs = await lintSnippet(
      `export function Till() { return <main>hi</main>; }\n`,
      'apps/pos/src/layouts/TillFrame.tsx',
    );
    expect(posMsgs).toEqual([]);

    const uiMsgs = await lintSnippet(
      `export function PageShell() { return <main>hi</main>; }\n`,
      'packages/ui/src/components/AppShell.tsx',
      'ui',
    );
    expect(uiMsgs).toEqual([]);
  });
});
