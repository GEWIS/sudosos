import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { Markdown } from './Markdown';

const meta: Meta<typeof Markdown> = {
  title: 'Primitives/Markdown',
  component: Markdown,
};

export default meta;
type Story = StoryObj<typeof Markdown>;

const source = `### 1 Definitions

**SudoSOS** : the bar system of Study Association GEWIS. See [gewis.nl](https://gewis.nl).

**Website**: https://sudosos.gewis.nl/

#### 1.1 Users

- A *user* has an account.
- A user can have a balance.

<script>window.__markdownInjected = true</script>
[Do not click](javascript:alert(1))
[Relative link](/internal)
[Anchor link](#definitions)`;


const rendererLoadTimeoutMs = 10_000;
export const TermsOfService: Story = {
  args: { source },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { level: 2, name: '1 Definitions' }, { timeout: rendererLoadTimeoutMs })).toBeVisible();
    await expect(canvas.getByRole('heading', { level: 3, name: '1.1 Users' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'gewis.nl' })).toHaveAttribute(
      'href',
      'https://gewis.nl',
    );
    await expect(canvas.getByRole('link', { name: 'https://sudosos.gewis.nl/' })).toHaveAttribute(
      'href',
      'https://sudosos.gewis.nl/',
    );
    for (const label of ['Do not click', 'Relative link', 'Anchor link']) {
      await expect(canvas.queryByRole('link', { name: label })).toBeNull();
      const text = canvas.getByText(label);
      await expect(text.tagName).toBe('SPAN');
      await expect(text.closest('a')).toBeNull();
    }
    await expect(canvas.getByText(/<script>/)).toBeVisible();
    await expect(canvasElement.querySelector('script')).toBeNull();
    await expect(canvas.getAllByRole('listitem')).toHaveLength(2);
  },
};

export const TopLevelHeadings: Story = {
  args: { source: '## Privacy\n\n### Data\n\nText.', headingLevel: 1 },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(await canvas.findByRole('heading', { level: 1, name: 'Privacy' }, { timeout: rendererLoadTimeoutMs })).toBeVisible();
    await expect(canvas.getByRole('heading', { level: 2, name: 'Data' })).toBeVisible();
  },
};
