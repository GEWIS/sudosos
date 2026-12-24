import type { WrappedResponse } from '@sudosos/api';
import type { SupportedLocale } from '@sudosos/i18n';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { I18nextProvider } from 'react-i18next';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import { buildDeck, shareFacts, type Archetype, type ShareFacts } from '../hooks/wrapped.pure';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { SharePicture } from './SharePicture';
import { wrappedOrgan, wrappedYear } from './wrapped-fixtures';
import { WrappedDeck } from './WrappedDeck';
import { ARCHETYPE_ART } from './wrapped-art';

const i18n = createSudososI18n({ en: { wrapped: en }, nl: { wrapped: nl } });
const ARCHETYPES = Object.keys(ARCHETYPE_ART) as Archetype[];
const noop = () => {};

interface GalleryProps {
  wrapped: WrappedResponse;
  firstName: string;
  width: number;
  height: number;
}

function CardGallery({ wrapped, firstName, width, height }: GalleryProps) {
  const cards = buildDeck(wrapped);
  return (
    <div className="flex flex-wrap gap-4 p-4">
      {cards.map((card, index) => (
        <div className="overflow-hidden" key={index} style={{ width, height }}>
          <WrappedDeck
            cards={cards}
            defaultPaused
            facts={shareFacts(wrapped, firstName)}
            index={index}
            onClose={noop}
            onIndexChange={noop}
            onShare={noop}
          />
        </div>
      ))}
    </div>
  );
}

const longNames = wrappedYear({
  topProducts: wrappedYear().topProducts.map((product, index) =>
    index === 0 ? { ...product, name: 'Brouwerij ’t IJ Biologische Speltwitbier 33cl', count: 1042, rank: 1 } : product,
  ),
  totalSpent: { amount: 1312404, precision: 2, currency: 'EUR' },
  organs: [wrappedOrgan(3, 'Commissie Buitengewone Evenementenorganisatie', 2, 41, 1204)],
});

const meta: Meta<typeof CardGallery> = {
  title: 'Wallet/Wrapped/Cards',
  component: CardGallery,
  parameters: {
    layout: 'fullscreen',
    a11y: { config: { rules: [{ id: 'landmark-unique', enabled: false }] } },
  },
  globals: { viewport: { value: 'fullHd' } },
  decorators: [
    (Story) => (
      <I18nextProvider i18n={i18n}>
        <Story />
      </I18nextProvider>
    ),
  ],
  args: {
    wrapped: wrappedYear({ organs: [wrappedOrgan(7, 'BAC', 0, 12, 214), wrappedOrgan(9, 'I.V.V.', 0, 1, 18)] }),
    firstName: 'Anna',
    width: 390,
    height: 844,
  },
  beforeEach: async () => {
    await i18n.changeLanguage('en');
  },
};
export default meta;
type Story = StoryObj<typeof CardGallery>;

async function expectTextInsideCards(canvasElement: HTMLElement) {
  for (const card of canvasElement.querySelectorAll('section')) {
    const bounds = card.getBoundingClientRect();
    const texts = [...card.querySelectorAll<HTMLElement>('p, dt, dd, li, button')];
    await expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
      const range = document.createRange();
      range.selectNodeContents(text);
      const { left, right } = range.getBoundingClientRect();
      await expect(left).toBeGreaterThanOrEqual(bounds.left);
      await expect(right).toBeLessThanOrEqual(bounds.right);
    }
  }
}

async function switchLanguage(language: SupportedLocale) {
  await i18n.changeLanguage(language);
}

export const AllCards: Story = {
  name: 'All cards (390 px phone)',
  play: ({ canvasElement }) => expectTextInsideCards(canvasElement),
};

export const AllCardsInDutch: Story = {
  name: 'All cards in Dutch (390 px phone)',
  beforeEach: () => switchLanguage('nl'),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByRole('group', { name: 'Jouw SudoSOS Wrapped' })[0]).toBeVisible();
    await expectTextInsideCards(canvasElement);
  },
};

export const LongNamesOnASmallPhone: Story = {
  name: 'All cards in English with long names (320 px phone)',
  args: { wrapped: longNames, firstName: 'Alexandrina Wilhelmina', width: 320, height: 568 },
  play: ({ canvasElement }) => expectTextInsideCards(canvasElement),
};

export const LongDutchNamesOnASmallPhone: Story = {
  name: 'All cards in Dutch with long names (320 px phone)',
  args: { wrapped: longNames, firstName: 'Alexandrina Wilhelmina', width: 320, height: 568 },
  beforeEach: () => switchLanguage('nl'),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).getAllByRole('group', { name: 'Jouw SudoSOS Wrapped' })[0]).toBeVisible();
    await expectTextInsideCards(canvasElement);
  },
};

export const TapADay: Story = {
  name: 'Tapping a day in the year shows its count',
  render: (args) => {
    const cards = buildDeck(args.wrapped);
    return (
      <div style={{ width: args.width, height: args.height }}>
        <WrappedDeck
          cards={cards}
          facts={shareFacts(args.wrapped, args.firstName)}
          index={2}
          onClose={noop}
          onIndexChange={noop}
          onShare={noop}
        />
      </div>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => expect(canvas.getByText('Friday, May 14: 9 purchases')).toBeVisible());
    const calendar = canvas.getByRole('img', { name: /Calendar of 2027/ });
    const bounds = calendar.getBoundingClientRect();
    const scale = Math.min(bounds.width / 340, bounds.height / 384);
    const at = { clientX: bounds.left + (30 + 5) * scale, clientY: bounds.top + 6.5 * 32 * scale, isPrimary: true, button: 0 };
    await fireEvent.pointerDown(calendar, at);
    await fireEvent.pointerUp(calendar, at);
    await expect(canvas.getByText('Thursday, July 1: no purchases')).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Resume' })).toBeVisible();
  },
};

export const Archetypes: Story = {
  name: 'The eight archetypes',
  render: ({ wrapped, width, height }) => (
    <div className="flex flex-wrap gap-4 p-4">
      {ARCHETYPES.map((archetype) => (
        <div className="overflow-hidden" key={archetype} style={{ width, height }}>
          <WrappedDeck
            cards={[{ kind: 'archetype', archetype }]}
            facts={shareFacts(wrapped, 'Anna')}
            index={0}
            onClose={noop}
            onIndexChange={noop}
            onShare={noop}
          />
        </div>
      ))}
    </div>
  ),
};

export const ArchetypesInDutch: Story = { ...Archetypes, name: 'The eight archetypes in Dutch', beforeEach: () => switchLanguage('nl') };

const facts = shareFacts(wrappedYear(), 'Anna');
const servedOnly: ShareFacts = {
  ...facts,
  firstName: 'Bram',
  archetype: 'bartender',
  totalSpentCents: null,
  favouriteProduct: null,
  favouriteWeekday: null,
  transactionCount: null,
};
const longFacts: ShareFacts = { ...shareFacts(longNames, 'Alexandrina Wilhelmina'), archetype: 'monsterSjaars' };

export const SharedPicture: Story = {
  name: 'The shared picture',
  render: () => (
    <div className="flex flex-wrap gap-4 p-4">
      {[...ARCHETYPES.map((archetype) => ({ ...facts, archetype })), servedOnly, longFacts].map((picture) => (
        <SharePicture className="w-[360px]" facts={picture} key={picture.archetype + picture.firstName} />
      ))}
    </div>
  ),
};

export const SharedPictureInDutch: Story = {
  ...SharedPicture,
  name: 'The shared picture in Dutch',
  beforeEach: () => switchLanguage('nl'),
};
