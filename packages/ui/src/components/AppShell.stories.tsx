import type { Meta, StoryObj } from '@storybook/react-vite';
import { Home, ReceiptText, Wallet } from 'lucide-react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { GEWIS_THEMES } from '../themes/theme';
import {
  AppFooter,
  BrandLockup,
  MobileBottomNav,
  MobileBottomNavItem,
  PageShell,
  Sidebar,
  SidebarGroup,
  SidebarItem,
  Topbar,
} from './AppShell';
import { Badge } from './Badge';
import { BackofficeBeerMugMark, BeerMugMark, GewisCrest, PosWaveBackdrop } from './BrandMarks';
import { Button } from './Button';
import { Card, CardContent, CardHeader } from './Card';
import { Money } from './Money';
import { SectionLabel } from './PageHeader';

const meta: Meta = {
  title: 'Primitives/AppShell',
};

export default meta;
type Story = StoryObj;

export const LinkedBrand: Story = {
  render: () => (
    <Topbar
      brand={
        <BrandLockup asChild>
          {/* eslint-disable-next-line jsx-a11y/anchor-has-content -- BrandLockup supplies the wordmark as the link's content */}
          <a href="#home" />
        </BrandLockup>
      }
      className="static"
    />
  ),
  play: async ({ canvasElement }) => {
    const link = within(canvasElement).getByRole('link', { name: 'SudoSOS' });
    await expect(link).toHaveAttribute('href', '#home');
    await expect(link.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  },
};

export const WalletShell: Story = {
  render: () => (
    <div className="flex min-h-[28rem] flex-col overflow-hidden rounded-2xl border border-border bg-background">
      <Topbar
        brand={<BrandLockup />}
        className="static"
        utilities={
          <Button size="sm" variant="secondary">
            Sign out
          </Button>
        }
      />
      <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-4 p-6">
        <Card>
          <CardHeader>
            <SectionLabel>Balance</SectionLabel>
          </CardHeader>
          <CardContent>
            <Money cents={1850} variant="hero" />
          </CardContent>
        </Card>
      </main>
      <AppFooter
        links={[
          <a key="terms" className="hover:text-foreground" href="#terms">
            Terms of service
          </a>,
          <a key="contact" className="hover:text-foreground" href="#contact">
            Contact
          </a>,
        ]}
      />
      <MobileBottomNav className="static">
        <MobileBottomNavItem active href="#home">
          <Home aria-hidden="true" className="size-4" />
          <span>Home</span>
        </MobileBottomNavItem>
        <MobileBottomNavItem href="#activity">
          <ReceiptText aria-hidden="true" className="size-4" />
          <span>Activity</span>
        </MobileBottomNavItem>
        <MobileBottomNavItem href="#topup">
          <Wallet aria-hidden="true" className="size-4" />
          <span>Top up</span>
        </MobileBottomNavItem>
      </MobileBottomNav>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('banner')).toHaveTextContent('SudoSOS');
    await expect(canvas.getByRole('banner').firstElementChild).toHaveClass('max-w-7xl');
    await expect(canvas.getByRole('contentinfo')).toHaveTextContent('GEWIS');
    await expect(canvas.getByRole('contentinfo').firstElementChild).toHaveClass('max-w-7xl');
    await expect(canvas.getByRole('link', { name: 'Home' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  },
};

export const PageShellScrollsMainOnly: Story = {
  globals: { viewport: { value: 'desktop' } },
  parameters: { layout: 'fullscreen' },
  render: () => (
    <PageShell
      contentClassName="max-w-2xl gap-4 p-6"
      footer={
        <AppFooter
          links={[
            <a key="contact" className="hover:text-foreground" href="#contact">
              Contact
            </a>,
          ]}
        />
      }
      header={
        <Topbar
          brand={<BrandLockup />}
          utilities={
            <Button size="sm" variant="secondary">
              Sign out
            </Button>
          }
        />
      }
      pageMain
    >
      <h1 className="text-2xl font-bold tracking-tight text-foreground">Long page</h1>
      {Array.from({ length: 30 }, (_, index) => (
        <p key={index} className="text-sm text-muted-foreground">
          Paragraph {index + 1} of scrolling content inside PageShell.
        </p>
      ))}
    </PageShell>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const headerSlot = canvasElement.querySelector<HTMLElement>('[data-page-shell-header]')!;
    const footerSlot = canvasElement.querySelector<HTMLElement>('[data-page-shell-footer]')!;
    const main = canvas.getByRole('main');

    await expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(window.innerHeight);
    await expect(main.scrollHeight).toBeGreaterThan(main.clientHeight);
    await expect(headerSlot).toHaveAttribute('data-state', 'visible');
    await expect(footerSlot).toHaveAttribute('data-state', 'visible');

    main.scrollTop = 240;
    main.dispatchEvent(new Event('scroll'));
    await expect(headerSlot).toHaveAttribute('data-state', 'visible');
    await expect(footerSlot).toHaveAttribute('data-state', 'visible');
    await expect(window.scrollY).toBe(0);

    main.scrollTop = 120;
    main.dispatchEvent(new Event('scroll'));
    await expect(footerSlot).toHaveAttribute('data-state', 'visible');
    await expect(headerSlot).toHaveAttribute('data-state', 'visible');
  },
};

export const PageShellPhoneScrollsChrome: Story = {
  globals: { viewport: { value: 'phone' } },
  parameters: { layout: 'fullscreen' },
  render: PageShellScrollsMainOnly.render,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const headerSlot = canvasElement.querySelector<HTMLElement>('[data-page-shell-header]')!;
    const footerSlot = canvasElement.querySelector<HTMLElement>('[data-page-shell-footer]')!;
    const main = canvas.getByRole('main');

    await expect(document.documentElement.scrollHeight).toBeLessThanOrEqual(window.innerHeight);
    await expect(main.scrollHeight).toBeGreaterThan(main.clientHeight);
    await expect(headerSlot).toHaveAttribute('data-state', 'visible');
    await expect(footerSlot).toHaveAttribute('data-state', 'visible');

    main.scrollTop = 240;
    main.dispatchEvent(new Event('scroll'));
    await waitFor(() => expect(headerSlot).toHaveAttribute('data-state', 'hidden'));
    await expect(footerSlot).toHaveAttribute('data-state', 'visible');
    await expect(window.scrollY).toBe(0);

    main.scrollTop = 120;
    main.dispatchEvent(new Event('scroll'));
    await waitFor(() => expect(footerSlot).toHaveAttribute('data-state', 'hidden'));
    await expect(headerSlot).toHaveAttribute('data-state', 'visible');
  },
};

export const PageShellInnerScroller: Story = {
  globals: { viewport: { value: 'phone' } },
  parameters: { layout: 'fullscreen' },
  render: () => (
    <PageShell
      contentClassName="min-h-0 max-w-2xl p-0"
      footer={<AppFooter />}
      header={<Topbar brand={<BrandLockup />} />}
      mainClassName="overflow-visible"
      pageMain
    >
      <div
        className="min-h-0 flex-1 overflow-y-auto p-6"
        data-testid="inner-scroller"
        data-viewport-fit="page"
        // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- inner scroll container requires keyboard access
        tabIndex={0}
      >
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Inner scroller</h1>
        {Array.from({ length: 30 }, (_, index) => (
          <p key={index} className="mt-4 text-sm text-muted-foreground">
            Inner row {index + 1} inside a viewport-fit page.
          </p>
        ))}
      </div>
    </PageShell>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const headerSlot = canvasElement.querySelector<HTMLElement>('[data-page-shell-header]')!;
    const footerSlot = canvasElement.querySelector<HTMLElement>('[data-page-shell-footer]')!;
    const scroller = canvas.getByTestId('inner-scroller');

    await expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    await expect(headerSlot).toHaveAttribute('data-state', 'visible');
    await expect(footerSlot).toHaveAttribute('data-state', 'visible');

    scroller.scrollTop = 240;
    scroller.dispatchEvent(new Event('scroll'));
    await waitFor(() => expect(headerSlot).toHaveAttribute('data-state', 'hidden'));
    await expect(footerSlot).toHaveAttribute('data-state', 'visible');

    scroller.scrollTop = 120;
    scroller.dispatchEvent(new Event('scroll'));
    await waitFor(() => expect(footerSlot).toHaveAttribute('data-state', 'hidden'));
    await expect(headerSlot).toHaveAttribute('data-state', 'visible');
  },
};

export const FullWidthBackofficeTopbar: Story = {
  globals: { viewport: { value: 'desktop' } },
  render: () => (
    <div className="flex min-h-[28rem] flex-col overflow-hidden rounded-2xl border border-border bg-background">
      <Topbar
        brand={<BrandLockup label="SudoSOS Backoffice" />}
        className="static"
        containerClassName="max-w-none"
        utilities={
          <Button size="sm" variant="secondary">
            Sign out
          </Button>
        }
      />
      <div className="flex flex-1">
        <Sidebar header={<SectionLabel>Backoffice</SectionLabel>}>
          <SidebarGroup title="People & Access">
            <SidebarItem active href="#users">
              Users
            </SidebarItem>
          </SidebarGroup>
        </Sidebar>
        <main className="flex-1 p-6">
          <h1 className="text-xl font-bold tracking-tight text-foreground">Backoffice</h1>
        </main>
      </div>
      <AppFooter
        containerClassName="max-w-none"
        links={[
          <a key="contact" className="hover:text-foreground" href="#contact">
            Contact
          </a>,
        ]}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const header = canvas.getByRole('banner');
    const footer = canvas.getByRole('contentinfo');
    const headerInner = header.querySelector<HTMLElement>(':scope > div')!;
    const footerInner = footer.querySelector<HTMLElement>(':scope > div')!;

    await expect(header).toHaveTextContent('SudoSOS Backoffice');
    await expect(headerInner).toHaveClass('max-w-none');
    await expect(headerInner).not.toHaveClass('max-w-7xl');
    await expect(getComputedStyle(headerInner).maxWidth).toBe('none');

    await expect(footerInner).toHaveClass('max-w-none');
    await expect(footerInner).not.toHaveClass('max-w-7xl');
    await expect(getComputedStyle(footerInner).maxWidth).toBe('none');
  },
};

function withBuildInfo(info: Record<string, string>) {
  return () => {
    const tags = Object.entries(info).map(([name, content]) =>
      Object.assign(document.createElement('meta'), { name, content }),
    );
    document.head.append(...tags);
    return () => tags.forEach((tag) => tag.remove());
  };
}

export const FooterBuildInfo: Story = {
  render: () => <AppFooter />,
  beforeEach: withBuildInfo({
    'build-branch': 'feat/footer-build-info',
    'build-commit': '0123456',
  }),
  play: async ({ canvasElement }) => {
    const notice = within(canvasElement).getByRole('button', { name: /^© \d{4} GEWIS$/ });
    await userEvent.click(notice);
    await expect(notice).toHaveTextContent(/^feat\/footer-build-info#0123456$/);
    await userEvent.click(notice);
    await expect(notice).toHaveTextContent(/^© \d{4} GEWIS$/);
  },
};

export const FooterReleaseInfo: Story = {
  render: () => <AppFooter />,
  beforeEach: withBuildInfo({
    'build-version': '20270101',
    'build-branch': 'main',
    'build-commit': '0123456',
  }),
  play: async ({ canvasElement }) => {
    const notice = within(canvasElement).getByRole('button', { name: /^© \d{4} GEWIS$/ });
    await userEvent.click(notice);
    await expect(notice).toHaveTextContent(/^20270101 main#0123456$/);
  },
};

export const BackofficeSidebar: Story = {
  render: () => (
    <div className="flex min-h-[28rem] overflow-hidden rounded-2xl border border-border bg-background">
      <Sidebar header={<SectionLabel>Backoffice</SectionLabel>}>
        <SidebarGroup title="Members">
          <SidebarItem active href="#users">
            Users
          </SidebarItem>
          <SidebarItem href="#roles">Roles</SidebarItem>
        </SidebarGroup>
        <SidebarGroup title="Inventory">
          <SidebarItem href="#products">Products</SidebarItem>
          <SidebarItem href="#containers">Containers</SidebarItem>
        </SidebarGroup>
        <SidebarGroup title="Financials">
          <SidebarItem href="#transactions">Transactions</SidebarItem>
          <SidebarItem href="#payouts">Payouts</SidebarItem>
        </SidebarGroup>
        <SidebarGroup title="Point of Sale">
          <SidebarItem href="#tills">POS terminals</SidebarItem>
        </SidebarGroup>
        <SidebarGroup title="Invoices">
          <SidebarItem href="#invoices">Invoices</SidebarItem>
        </SidebarGroup>
        <SidebarGroup title="System">
          <SidebarItem href="#audit">Audit log</SidebarItem>
        </SidebarGroup>
      </Sidebar>
      <div className="flex-1 p-6">
        <h1 className="text-xl font-bold tracking-tight text-foreground">Users</h1>
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('navigation', { name: 'Sidebar navigation' })).toBeVisible();
    await expect(canvas.getByRole('link', { name: 'Users' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  },
};

export const ThemeContrastMatrix: Story = {
  render: () => (
    <div className="grid gap-4 md:grid-cols-2">
      {GEWIS_THEMES.map((theme) =>
        (['light', 'dark'] as const).map((mode) => (
          <div
            key={`${theme}-${mode}`}
            className={
              mode === 'dark'
                ? 'dark overflow-hidden rounded-2xl border border-border bg-background text-foreground'
                : 'overflow-hidden rounded-2xl border border-border bg-background text-foreground'
            }
            data-testid={`theme-${theme}-${mode}`}
            data-theme={theme}
          >
            <div className="flex items-center justify-between bg-navbar px-4 py-2.5 text-navbar-foreground">
              <span className="text-sm font-semibold">
                {theme} ({mode})
              </span>
              <span className="text-xs font-medium">SudoSOS</span>
            </div>
            <div className="flex flex-col gap-3 p-4">
              <SectionLabel>Section eyebrow</SectionLabel>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="primary">
                  Primary
                </Button>
                <Button size="sm" variant="secondary">
                  Secondary
                </Button>
                <Button size="sm" variant="destructive">
                  Delete
                </Button>
                <Button size="sm" variant="link">
                  Details
                </Button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="default">Brand</Badge>
                <Badge variant="success">Paid</Badge>
                <Badge variant="warning">Pending</Badge>
                <Badge variant="destructive">Debt</Badge>
              </div>
            </div>
          </div>
        )),
      )}
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const darkRed = canvas.getByTestId('theme-sudosos-red-dark');
    await expect(getComputedStyle(darkRed).backgroundColor).toBe('rgb(11, 11, 12)');

    const darkMango = canvas.getByTestId('theme-boom-mango-dark');
    const mangoBtn = within(darkMango).getByRole('button', { name: 'Primary' });
    await expect(getComputedStyle(mangoBtn).backgroundColor).toBe('rgb(158, 255, 0)');
    await expect(getComputedStyle(mangoBtn).color).toBe('rgb(17, 17, 19)');
  },
};

export const BrandMarks: Story = {
  render: () => (
    <div className="grid max-w-2xl gap-4 sm:grid-cols-3">
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-navbar p-6 text-navbar-foreground">
        <GewisCrest className="h-12 w-auto" data-testid="gewis-crest" />
        <span className="text-xs font-semibold">GewisCrest</span>
      </div>
      <div className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-6 text-card-foreground">
        <div className="flex items-center gap-3">
          <BeerMugMark className="size-12" data-testid="beer-mug" />
          <BeerMugMark className="size-12" data-testid="beer-mug-gray" grayscale />
          <BackofficeBeerMugMark className="size-12" data-testid="backoffice-beer-mug" />
          <BackofficeBeerMugMark className="size-12" data-testid="backoffice-beer-mug-gray" grayscale />
        </div>
        <span className="text-xs font-semibold">BeerMugMark / BackofficeBeerMugMark</span>
      </div>
      <div className="relative flex flex-col items-center justify-end overflow-hidden rounded-2xl border border-border bg-card p-6 text-card-foreground">
        <PosWaveBackdrop
          className="pointer-events-none absolute inset-y-0 right-0 h-full w-16"
          data-testid="pos-wave"
        />
        <span className="relative z-10 text-xs font-semibold">PosWaveBackdrop</span>
      </div>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('gewis-crest')).toBeVisible();
    await expect(canvas.getByTestId('beer-mug')).toBeVisible();
    await expect(canvas.getByTestId('beer-mug-gray')).toHaveClass('grayscale');
    await expect(canvas.getByTestId('backoffice-beer-mug')).toBeVisible();
    await expect(canvas.getByTestId('backoffice-beer-mug-gray')).toHaveClass('grayscale');
    await expect(canvas.getByTestId('pos-wave')).toBeVisible();
  },
};
