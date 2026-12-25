import type { BannerResponse } from '@sudosos/api';
import { createSudososI18n } from '@sudosos/i18n';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { SEASONS } from '@sudosos/ui';
import { I18nextProvider } from 'react-i18next';
import { expect, fn, userEvent, waitFor, within } from 'storybook/test';
import en from '../locales/en.json';
import nl from '../locales/nl.json';
import { emptyKeypad } from '../hooks/keypad.pure';
import type { Unlock } from '../hooks/useUnlock';
import { BannerStrip } from './BannerStrip';
import { LockedScreen, type LockedScreenProps } from './LockedScreen';

const resources = { en: { 'operator-unlock': en }, nl: { 'operator-unlock': nl } };
const english = createSudososI18n(resources);
const dutch = createSudososI18n(resources);
void dutch.changeLanguage('nl');

const meta: Meta = {
  title: 'POS/Till unlock',
  parameters: { layout: 'fullscreen' },
  globals: { viewport: { value: 'till' } },
  decorators: [
    (Story) => (
      <I18nextProvider i18n={english}>
        <Story />
      </I18nextProvider>
    ),
  ],
};

export default meta;
type Story = StoryObj;

function unlockWith(state: Partial<Unlock>): Unlock {
  return {
    keypad: emptyKeypad,
    status: 'typing',
    refusal: null,
    press: fn(),
    selectField: fn(),
    closeRefusal: fn(),
    submitCard: fn(),
    ...state,
  };
}

const member = { field: 'pin', number: '12345', pin: '' } as const;

const states = {
  empty: {},
  typingNumber: { keypad: { ...emptyKeypad, number: '123' } },
  typingPin: { keypad: { ...member, pin: '24' } },
  checking: { keypad: { ...member, pin: '2468' }, status: 'checking' },
  wrong: { keypad: member, status: 'wrong' },
  unknownCard: { status: 'unknown-card' },
  longNumber: { keypad: { ...emptyKeypad, number: 'E12345' }, status: 'network' },
} satisfies Record<string, Partial<Unlock>>;

function screen(state: Partial<Unlock>, props: Partial<LockedScreenProps> = {}) {
  return <LockedScreen selfService tillName="Bar" unlock={unlockWith(state)} {...props} />;
}

const KEY_SIZE = 95;
const columns = [485, 592, 699];
const rows = [252, 359, 466, 573];
const contract = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'E', '0', 'back'].map(
  (key, index) => ({
    key,
    x: columns[index % 3],
    y: rows[Math.floor(index / 3)],
    width: KEY_SIZE,
    height: KEY_SIZE,
  }),
);

function keyBoxes(main: HTMLElement) {
  const till = main.parentElement!.getBoundingClientRect();
  return [...main.querySelectorAll<HTMLElement>('[data-key]')].map((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    return { key: element.dataset.key, x: x - till.x, y: y - till.y, width, height };
  });
}

const keysFollowTheContract = async ({ canvasElement }: { canvasElement: HTMLElement }) => {
  for (const main of canvasElement.querySelectorAll('main')) {
    await expect(keyBoxes(main)).toEqual(contract);
  }
};

async function closeMissesTheKeys(canvasElement: HTMLElement) {
  const dialog = await within(document.body).findByRole('dialog');
  await Promise.all(dialog.getAnimations().map(({ finished }) => finished));
  const box = dialog.getBoundingClientRect();
  await expect(box.top).toBeGreaterThanOrEqual(0);
  await expect(box.bottom).toBeLessThanOrEqual(window.innerHeight);
  const close = within(dialog)
    .getByRole('button', { name: /^(Close|Sluiten)$/ })
    .getBoundingClientRect();
  const covered = [...canvasElement.querySelectorAll<HTMLElement>('[data-key]')].filter((key) => {
    const { left, right, top, bottom } = key.getBoundingClientRect();
    return close.left < right && close.right > left && close.top < bottom && close.bottom > top;
  });
  await expect(covered.map(({ dataset }) => dataset.key)).toEqual([]);
}

function refusedWith(
  refusal: NonNullable<Unlock['refusal']>,
  { language = english, onTablet = false } = {},
): Story {
  return {
    render: () => (
      <I18nextProvider i18n={language}>
        {screen({ refusal }, { selfService: refusal !== 'not-a-cashier' })}
      </I18nextProvider>
    ),
    globals: { viewport: { value: onTablet ? 'tillTablet' : 'till' } },
    play: async ({ canvasElement }) => {
      if (!onTablet) await keysFollowTheContract({ canvasElement });
      await closeMissesTheKeys(canvasElement);
    },
  };
}

export const Empty: Story = {
  render: () => screen(states.empty),
  play: keysFollowTheContract,
};

export const TypingNumber: Story = {
  render: () => screen(states.typingNumber),
  play: keysFollowTheContract,
};

export const TypingPin: Story = {
  render: () => screen(states.typingPin),
  play: keysFollowTheContract,
};

export const LongestNumber: Story = {
  render: () => screen(states.longNumber),
  play: async (context) => {
    await keysFollowTheContract(context);
    const canvas = within(context.canvasElement);
    const field = canvas.getByTestId('number-field').getBoundingClientRect();
    const number = canvas.getByTestId('number-value').getBoundingClientRect();
    await expect(number.left).toBeGreaterThan(field.left + 8);
    await expect(number.right).toBeLessThan(field.right - 8);
  },
};

export const Checking: Story = {
  render: () => screen(states.checking),
  play: keysFollowTheContract,
};

export const Wrong: Story = {
  render: () => screen(states.wrong),
  play: keysFollowTheContract,
};

export const UnknownCard: Story = {
  render: () => screen(states.unknownCard),
  play: keysFollowTheContract,
};

export const Inactive = refusedWith('inactive');
export const InactiveInDutch = refusedWith('inactive', { language: dutch });
export const InactiveOnTablet = refusedWith('inactive', { language: dutch, onTablet: true });

export const TermsNotAccepted = refusedWith('terms');
export const TermsNotAcceptedInDutch = refusedWith('terms', { language: dutch });
export const TermsNotAcceptedOnTablet = refusedWith('terms', { language: dutch, onTablet: true });

export const StaffedTill: Story = {
  render: () => screen(states.empty, { selfService: false, tillName: 'Borrel' }),
  play: keysFollowTheContract,
};

export const StaffedTillUnknownCardInDutch: Story = {
  decorators: [
    (Story) => (
      <I18nextProvider i18n={dutch}>
        <Story />
      </I18nextProvider>
    ),
  ],
  render: () =>
    screen(states.unknownCard, {
      selfService: false,
      tillName: 'Bestuurskamer en gemeenschappelijke ruimte van de Borrelcommissie',
    }),
  play: keysFollowTheContract,
};

export const NotACashier = refusedWith('not-a-cashier');
export const NotACashierInDutch = refusedWith('not-a-cashier', { language: dutch });
export const NotACashierOnTablet = refusedWith('not-a-cashier', { language: dutch, onTablet: true });

export const EmptyOnTablet: Story = {
  render: () => screen(states.empty),
  globals: { viewport: { value: 'tillTablet' } },
  play: async ({ canvasElement }) => {
    const main = canvasElement.querySelector('main')!;
    await expect(main.scrollHeight).toBe(main.clientHeight);
    await expect(within(canvasElement).getByText('Or tap your card')).not.toBeVisible();
  },
};

export const WrongOnTablet: Story = {
  ...EmptyOnTablet,
  render: () => screen(states.wrong, { selfService: false }),
};

export const Christmas: Story = { ...Empty, globals: { season: 'christmas' } };

export const ChristmasDark: Story = { ...Empty, globals: { season: 'christmas', mode: 'dark' } };

export const ChristmasOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'christmas', viewport: { value: 'tillTablet' } },
};

export const Carnaval: Story = { ...Empty, globals: { season: 'carnaval' } };

export const CarnavalDark: Story = { ...Empty, globals: { season: 'carnaval', mode: 'dark' } };

export const CarnavalOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'carnaval', viewport: { value: 'tillTablet' } },
};

export const Valentine: Story = { ...Empty, globals: { season: 'valentine' } };

export const ValentineDark: Story = { ...Empty, globals: { season: 'valentine', mode: 'dark' } };

export const ValentineOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'valentine', viewport: { value: 'tillTablet' } },
};

export const GoodFriday: Story = { ...Empty, globals: { season: 'goodfriday' } };

export const GoodFridayDark: Story = {
  ...Empty,
  globals: { season: 'goodfriday', mode: 'dark' },
};

export const GoodFridayOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'goodfriday', viewport: { value: 'tillTablet' } },
};

export const Easter: Story = { ...Empty, globals: { season: 'easter' } };

export const EasterDark: Story = { ...Empty, globals: { season: 'easter', mode: 'dark' } };

export const EasterOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'easter', viewport: { value: 'tillTablet' } },
};

export const KingsDay: Story = { ...Empty, globals: { season: 'kingsday' } };

export const KingsDayDark: Story = { ...Empty, globals: { season: 'kingsday', mode: 'dark' } };

export const KingsDayOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'kingsday', viewport: { value: 'tillTablet' } },
};

export const LiberationDay: Story = { ...Empty, globals: { season: 'liberationday' } };

export const LiberationDayDark: Story = {
  ...Empty,
  globals: { season: 'liberationday', mode: 'dark' },
};

export const LiberationDayOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'liberationday', viewport: { value: 'tillTablet' } },
};

export const AscensionDay: Story = { ...Empty, globals: { season: 'ascension' } };

export const AscensionDayDark: Story = {
  ...Empty,
  globals: { season: 'ascension', mode: 'dark' },
};

export const AscensionDayOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'ascension', viewport: { value: 'tillTablet' } },
};

export const Halloween: Story = { ...Empty, globals: { season: 'halloween' } };

export const HalloweenDark: Story = { ...Empty, globals: { season: 'halloween', mode: 'dark' } };

export const HalloweenOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'halloween', viewport: { value: 'tillTablet' } },
};

export const Sinterklaas: Story = { ...Empty, globals: { season: 'sinterklaas' } };

export const SinterklaasDark: Story = {
  ...Empty,
  globals: { season: 'sinterklaas', mode: 'dark' },
};

export const SinterklaasOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'sinterklaas', viewport: { value: 'tillTablet' } },
};

export const ExamWeeks: Story = { ...Empty, globals: { season: 'exams' } };

export const ExamWeeksDark: Story = { ...Empty, globals: { season: 'exams', mode: 'dark' } };

export const ExamWeeksOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'exams', viewport: { value: 'tillTablet' } },
};

export const NewYear: Story = {
  ...Empty,
  globals: { season: 'newyear' },
};

export const NewYearDark: Story = {
  ...Empty,
  globals: { season: 'newyear', mode: 'dark' },
};

export const NewYearOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'newyear', viewport: { value: 'tillTablet' } },
};

export const PiDay: Story = {
  ...Empty,
  globals: { season: 'piday' },
};

export const PiDayDark: Story = {
  ...Empty,
  globals: { season: 'piday', mode: 'dark' },
};

export const PiDayOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'piday', viewport: { value: 'tillTablet' } },
};

export const GewisBirthday: Story = {
  ...Empty,
  globals: { season: 'gewisbirthday' },
};

export const GewisBirthdayDark: Story = {
  ...Empty,
  globals: { season: 'gewisbirthday', mode: 'dark' },
};

export const GewisBirthdayOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'gewisbirthday', viewport: { value: 'tillTablet' } },
};

export const IntroWeek: Story = {
  ...Empty,
  globals: { season: 'introweek' },
};

export const IntroWeekDark: Story = {
  ...Empty,
  globals: { season: 'introweek', mode: 'dark' },
};

export const IntroWeekOnTablet: Story = {
  ...EmptyOnTablet,
  globals: { season: 'introweek', viewport: { value: 'tillTablet' } },
};

export const EveryStateKeepsTheKeysInPlace: Story = {
  parameters: {
    a11y: {
      config: {
        rules: [
          { id: 'landmark-no-duplicate-main', enabled: false },
          { id: 'landmark-unique', enabled: false },
        ],
      },
    },
  },
  render: () => (
    <>
      {screen(states.empty)}
      {screen(states.checking)}
      {screen(states.wrong)}
    </>
  ),
  play: async ({ canvasElement }) => {
    const [empty, checking, wrong] = [...canvasElement.querySelectorAll('main')].map(keyBoxes);
    await expect(empty).toEqual(contract);
    await expect(checking).toEqual(empty);
    await expect(wrong).toEqual(empty);
  },
};

const press = fn();

export const AKeyTakesNoFocus: Story = {
  render: () => screen({ press }),
  play: async ({ canvasElement }) => {
    press.mockClear();
    const five = within(canvasElement).getByRole('button', { name: '5' });
    await userEvent.click(five);
    await expect(press).toHaveBeenCalledWith('5');
    await expect(five).not.toHaveFocus();
    five.focus();
    await userEvent.keyboard('{Enter}');
    await expect(press).toHaveBeenCalledTimes(2);
  },
};

const sampleBannerSvg =
  'data:image/svg+xml,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="150"><rect width="1200" height="150" fill="crimson"/><text x="600" y="92" font-family="sans-serif" font-size="52" font-weight="bold" fill="white" text-anchor="middle">GEWIS Borrel tonight at 16:30</text></svg>',
  );

const sampleBanner = {
  id: 1,
  name: 'GEWIS Borrel',
  duration: 10,
  active: true,
  startDate: '2026-01-01T00:00:00.000Z',
  endDate: '2027-01-01T00:00:00.000Z',
  image: sampleBannerSvg,
} as BannerResponse;

const bannerNow = Date.parse('2026-12-24T12:00:00.000Z');

export const WithBanner: Story = {
  render: () =>
    screen(states.empty, {
      banner: (
        <BannerStrip
          banners={[sampleBanner]}
          nowMs={bannerNow}
          resolveImageUrl={(image) => image ?? null}
        />
      ),
    }),
  play: async ({ canvasElement }) => {
    const main = canvasElement.querySelector('main')!;
    await expect(keyBoxes(main)).toEqual(contract);
    await expect(within(canvasElement).getByText('Or tap your card')).toBeVisible();
    const strip = within(canvasElement).getByTestId('banner-strip').getBoundingClientRect();
    expect(Math.abs(strip.x - 20)).toBeLessThanOrEqual(8);
    expect(Math.abs(strip.y - 849)).toBeLessThanOrEqual(8);
    expect(strip.width).toBe(1240);
    expect(strip.height).toBe(155);
  },
};

export const SeasonStandsOnTheBanner: Story = {
  ...WithBanner,
  globals: { season: 'christmas' },
  play: async ({ canvasElement }) => {
    const main = canvasElement.querySelector('main')!;
    const strip = within(canvasElement).getByTestId('banner-strip').getBoundingClientRect();
    for (const season of SEASONS) {
      document.documentElement.dataset.season = season;
      await waitFor(async () => {
        const drawing = [...main.querySelectorAll(':scope > [aria-hidden="true"] svg')].at(-1)!;
        const { bottom } = drawing.closest('[aria-hidden="true"]')!.getBoundingClientRect();
        await expect(bottom).toBe(strip.top);
      });
      await expect(keyBoxes(main)).toEqual(contract);
    }
    document.documentElement.dataset.season = 'christmas';
  },
};
