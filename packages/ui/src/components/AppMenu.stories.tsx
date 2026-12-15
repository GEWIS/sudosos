import type { Meta, StoryObj } from '@storybook/react-vite';
import { LogOut, UserRound } from 'lucide-react';
import { useState } from 'react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { AppMenu, type AppMenuLabels } from './AppMenu';
import { BrandLockup, Topbar } from './AppShell';
import { DropdownMenuItem } from './DropdownMenu';

const labels: AppMenuLabels = {
  menu: 'Menu',
  language: 'Language',
  appearance: 'Appearance',
  light: 'Light',
  dark: 'Dark',
  switchToDark: 'Switch to dark mode',
  switchToLight: 'Switch to light mode',
};

const languages = [
  { value: 'en', label: 'English' },
  { value: 'nl', label: 'Nederlands' },
];

function MenuBar() {
  const [language, setLanguage] = useState('en');
  return (
    <Topbar
      brand={<BrandLockup />}
      className="static"
      utilities={
        <AppMenu
          accountItems={
            <>
              <DropdownMenuItem>
                <UserRound aria-hidden="true" />
                Profile
              </DropdownMenuItem>
              <DropdownMenuItem>
                <LogOut aria-hidden="true" />
                Sign out
              </DropdownMenuItem>
            </>
          }
          accountLabel="Signed in as Sam One"
          labels={labels}
          language={language}
          languages={languages}
          onLanguageChange={setLanguage}
          userName="Sam One"
        />
      }
    />
  );
}

const meta: Meta = {
  title: 'Primitives/AppMenu',
  render: () => <MenuBar />,
};

export default meta;
type Story = StoryObj;

export const Desktop: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);

    await userEvent.click(canvas.getByRole('button', { name: 'Language: en' }));
    await userEvent.click(await body.findByRole('menuitemradio', { name: 'Nederlands' }));
    // The page stays aria-hidden until the closing menu has animated out.
    await expect(await canvas.findByRole('button', { name: 'Language: nl' })).toBeInTheDocument();

    await userEvent.click(canvas.getByRole('button', { name: 'Signed in as Sam One' }));
    await expect(await body.findByRole('menuitem', { name: 'Sign out' })).toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(body.queryByRole('menu')).toBeNull());
  },
};
