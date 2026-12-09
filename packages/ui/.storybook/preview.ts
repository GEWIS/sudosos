import type { Preview } from '@storybook/react-vite';
import '../src/themes/tokens.css';

const preview: Preview = {
  parameters: {
    a11y: {
      test: 'error',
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
    mode: 'light',
  },
  decorators: [
    (Story, context) => {
      const theme = String(context.globals.theme ?? 'sudosos-red');
      const mode = String(context.globals.mode ?? 'light');
      document.documentElement.dataset.theme = theme;
      document.documentElement.classList.toggle('dark', mode === 'dark');
      return Story();
    },
  ],
};

export default preview;
