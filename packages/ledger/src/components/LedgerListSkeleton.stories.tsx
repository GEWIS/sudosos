import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, within } from 'storybook/test';
import { createSudososI18n } from '@sudosos/i18n';
import type { LedgerEntry } from '../describe.pure';
import { ledgerLocales } from '../i18n';
import { LedgerList } from './LedgerList';
import { LedgerListSkeleton } from './LedgerListSkeleton';

const i18n = createSudososI18n(ledgerLocales);

const NOW = new Date('2026-12-16T12:00:00Z');

function entry(id: number, day: number): LedgerEntry {
  return {
    key: `transfer-${id}`,
    kind: 'topUp',
    cents: 1000 + id,
    date: `2026-12-${String(day).padStart(2, '0')}T09:00:00Z`,
    record: {} as never,
  };
}

const nineEntries: LedgerEntry[] = [
  ...[1, 2, 3].map((id) => entry(id, 16)),
  ...[4, 5, 6, 7].map((id) => entry(id, 15)),
  ...[8, 9].map((id) => entry(id, 14)),
];

const meta: Meta<typeof LedgerListSkeleton> = {
  title: 'Ledger/LedgerListSkeleton',
  component: LedgerListSkeleton,
  decorators: [
    (Story, { args }) => (
      <I18nextProvider i18n={i18n}>
        <div className="max-w-xl rounded-2xl border border-border bg-card p-5" data-testid="frame">
          <Story {...args} />
        </div>
      </I18nextProvider>
    ),
  ],
  args: { rows: 9 },
};
export default meta;
type Story = StoryObj<typeof LedgerListSkeleton>;

export const Grouped: Story = {
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('status')).toHaveTextContent('Loading activity');
    await expect(canvas.getAllByRole('status')).toHaveLength(1);
    await expect(canvas.queryAllByRole('listitem')).toHaveLength(0);
    await expect(canvasElement.querySelectorAll('li')).toHaveLength(9);
  },
};

export const Ungrouped: Story = { args: { grouped: false } };

export const AlignedToCard: Story = { args: { alignToCard: true } };

function Pair({ grouped, alignToCard }: { grouped: boolean; alignToCard?: boolean }) {
  return (
    <div className="flex max-w-xl flex-col gap-6">
      <div className="rounded-2xl border border-border bg-card p-5" data-testid="skeleton-frame">
        <LedgerListSkeleton rows={9} grouped={grouped} alignToCard={alignToCard} />
      </div>
      <div className="rounded-2xl border border-border bg-card p-5" data-testid="loaded-frame">
        <LedgerList entries={nineEntries} grouped={grouped} alignToCard={alignToCard} now={NOW} timeZone="UTC" label="Activity" />
      </div>
    </div>
  );
}

async function expectSameGeometry(canvasElement: HTMLElement) {
  const canvas = within(canvasElement);
  const skeleton = canvas.getByTestId('skeleton-frame');
  const loaded = canvas.getByTestId('loaded-frame');
  const skeletonRows = skeleton.querySelectorAll('li');
  const loadedRows = loaded.querySelectorAll('li');
  await expect(skeletonRows).toHaveLength(loadedRows.length);
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  skeletonRows.forEach((row, index) => {
    const real = loadedRows[index]!;
    expect(row.firstElementChild!.getBoundingClientRect().height).toBeCloseTo(4 * rem);
    expect(real.firstElementChild!.getBoundingClientRect().height).toBeCloseTo(4 * rem);
    expect(row.getBoundingClientRect().height).toBeCloseTo(real.getBoundingClientRect().height);
    expect(row.getBoundingClientRect().top - skeleton.getBoundingClientRect().top).toBeCloseTo(
      real.getBoundingClientRect().top - loaded.getBoundingClientRect().top,
    );
    expect(row.getBoundingClientRect().left - skeleton.getBoundingClientRect().left).toBeCloseTo(
      real.getBoundingClientRect().left - loaded.getBoundingClientRect().left,
    );
    expect(row.getBoundingClientRect().width).toBeCloseTo(real.getBoundingClientRect().width);
  });
  await expect(skeleton.getBoundingClientRect().height).toBeCloseTo(loaded.getBoundingClientRect().height);
}

export const SameGeometryAsLoadedGrouped: Story = {
  name: 'grouped skeleton and loaded list have the same row and total height',
  render: () => <Pair grouped />,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    await expectSameGeometry(canvasElement);
  },
};

export const SameGeometryAsLoadedFlat: Story = {
  name: 'ungrouped skeleton and loaded list have the same row and total height',
  render: () => <Pair grouped={false} />,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    await expectSameGeometry(canvasElement);
  },
};

export const SameGeometryAlignedToCard: Story = {
  name: 'aligned skeleton and loaded list have the same geometry',
  render: () => <Pair grouped alignToCard />,
  play: async ({ canvasElement }) => {
    await i18n.changeLanguage('en');
    await expectSameGeometry(canvasElement);
  },
};
