import type { Meta, StoryObj } from '@storybook/react-vite';
import { createSudososQueryClient, SudososApiProvider } from '@sudosos/api';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, within } from 'storybook/test';
import { ACCOUNT_ID, stubApi, type Route } from './detail.fixtures';
import { LedgerEntryDialog, type LedgerEntryDialogProps } from './LedgerEntryDialog';
import { expectSharedAmountColumn, i18n, type StoryParameters } from './story-kit';

export type GalleryMeta = Meta<typeof LedgerEntryDialog>;
export type GalleryStory = StoryObj<typeof LedgerEntryDialog>;
export type GalleryViewport = 'desktop' | 'phone';

export const galleryMeta = {
  component: LedgerEntryDialog,
  parameters: { layout: 'fullscreen' },
  loaders: [
    ({ parameters }) => {
      stubApi((parameters as StoryParameters).routes ?? {});
      return { client: createSudososQueryClient() };
    },
  ],
  decorators: [
    (Story, { args, loaded }) => (
      <I18nextProvider i18n={i18n}>
        <SudososApiProvider queryClient={(loaded as { client: ReturnType<typeof createSudososQueryClient> }).client}>
          <Story {...args} />
        </SudososApiProvider>
      </I18nextProvider>
    ),
  ],
  args: { accountId: ACCOUNT_ID, timeZone: 'Europe/Amsterdam', onOpenEntry: fn(), onClose: fn() },
} satisfies Omit<GalleryMeta, 'title'>;

export function ReportActionStandIn() {
  return (
    <a
      className="flex min-h-11 w-fit min-w-0 items-center justify-self-end rounded-sm text-sm text-muted-foreground underline underline-offset-4 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      href="mailto:treasurer@example.test"
    >
      Don’t recognise this purchase?
    </a>
  );
}

export interface GalleryCase {
  title: string;
  args: Partial<LedgerEntryDialogProps> & Pick<LedgerEntryDialogProps, 'entryKey'>;
  routes?: Record<string, Route>;
}

const viewportWidth: Record<GalleryViewport, number> = { desktop: 1280, phone: 390 };

async function settled(dialog: HTMLElement) {
  await Promise.all(
    dialog
      .getAnimations({ subtree: true })
      .filter((animation) => animation.effect?.getComputedTiming().iterations !== Infinity)
      .map((animation) => animation.finished),
  );
}

function expectClearOfClose(heading: HTMLElement, close: HTMLElement) {
  const closeBox = close.getBoundingClientRect();
  const text = heading.ownerDocument.createRange();
  text.selectNodeContents(heading);
  for (const line of Array.from(text.getClientRects())) {
    if (line.top < closeBox.bottom && line.bottom > closeBox.top) expect(line.right).toBeLessThan(closeBox.left);
  }
}

export async function expectFrame(canvasElement: HTMLElement, title: string, viewport: GalleryViewport) {
  const view = canvasElement.ownerDocument.defaultView!;
  expect(view.innerWidth).toBe(viewportWidth[viewport]);
  const dialog = await within(canvasElement.ownerDocument.body).findByRole('dialog', { name: title });
  await settled(dialog);
  const box = dialog.getBoundingClientRect();
  if (viewport === 'phone') {
    expect(box.left).toBe(0);
    expect(box.width).toBe(view.innerWidth);
    expect(box.bottom).toBeCloseTo(view.innerHeight, 0);
  } else {
    expect(box.width).toBe(512);
    expect((box.left + box.right) / 2).toBeCloseTo(view.innerWidth / 2, 0);
  }
  const body = dialog.querySelector<HTMLElement>('[data-dialog-body]')!;
  expect(body.scrollWidth).toBe(body.clientWidth);
  const close = within(dialog).getByRole('button', { name: 'Close' });
  expect(close.getBoundingClientRect().height).toBeGreaterThanOrEqual(44);
  expect(close).toHaveFocus();
  const heading = within(dialog).getByRole('heading', { name: title });
  expectClearOfClose(heading, close);
  const edge = heading.parentElement!.getBoundingClientRect().right;
  const amounts = Array.from(dialog.querySelectorAll<HTMLElement>('[data-cents]'));
  for (const amount of amounts) expect(Math.abs(edge - amount.getBoundingClientRect().right)).toBeLessThan(1);
  if (amounts.length > 1) expectSharedAmountColumn(amounts);
  return within(dialog);
}

export function galleryStory(viewport: GalleryViewport, { title, args, routes }: GalleryCase): GalleryStory {
  return {
    globals: { viewport: { value: viewport } },
    args,
    parameters: { routes } satisfies StoryParameters,
    play: async ({ canvasElement }) => {
      await i18n.changeLanguage('en');
      await expectFrame(canvasElement, title, viewport);
    },
  };
}
