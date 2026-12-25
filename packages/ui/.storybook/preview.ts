import type { Preview } from '@storybook/react-vite';
import { SEASONS } from '../src/themes/season';
import './stories.css';

const preview: Preview = {
  parameters: {
    a11y: {
      test: 'error',
    },
    viewport: {
      options: {
        phone: { name: 'Phone 390 × 844', styles: { width: '390px', height: '844px' }, type: 'mobile' },
        desktop: { name: 'Desktop 1280 × 800', styles: { width: '1280px', height: '800px' }, type: 'desktop' },
        till: { name: 'Till 1280 × 1024', styles: { width: '1280px', height: '1024px' }, type: 'desktop' },
        tillTablet: { name: 'Till tablet 1333 × 800', styles: { width: '1333px', height: '800px' }, type: 'tablet' },
        fullHd: { name: 'Full HD 1920 x 1080', styles: { width: '1920px', height: '1080px' }, type: 'desktop' },
      },
    },
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
  },
  globalTypes: {
    theme: {
      description: 'GEWIS color theme',
      toolbar: {
        title: 'Theme',
        items: [
          'sudosos-red',
          'athena-pink-blue',
          'beta-blue',
          'boom-mango',
          'defi-lilac',
          'gepwnage-yellow',
          'grolsch-green',
          'ivv-navy',
        ],
      },
    },
    season: {
      description: 'Seasonal theme',
      toolbar: {
        title: 'Season',
        items: ['off', ...SEASONS],
      },
    },
    mode: {
      description: 'Color mode',
      toolbar: {
        title: 'Mode',
        items: ['light', 'dark'],
      },
    },
  },
  initialGlobals: {
    theme: 'sudosos-red',
    season: 'off',
    mode: 'light',
  },
  decorators: [
    (Story, context) => {
      const theme = String(context.globals.theme ?? 'sudosos-red');
      const mode = String(context.globals.mode ?? 'light');
      const season = String(context.globals.season ?? 'off');
      document.documentElement.dataset.theme = theme;
      if (season === 'off') delete document.documentElement.dataset.season;
      else document.documentElement.dataset.season = season;
      document.documentElement.classList.toggle('dark', mode === 'dark');
      return Story();
    },
  ],
};

export default preview;
