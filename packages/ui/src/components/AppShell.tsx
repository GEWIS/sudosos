import { Slot } from 'radix-ui';
import {
  useEffect,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type UIEvent,
} from 'react';
import { cn } from '../lib/cn';
import { useMediaQuery } from '../lib/use-media-query';
import { GewisCrest } from './BrandMarks';
import { collapseEase } from './Collapse';
import { CopyrightNotice } from './CopyrightNotice';
import {
  INITIAL_PAGE_SHELL_SCROLL_STATE,
  nextPageShellScrollState,
  type PageShellChrome,
  type PageShellScrollState,
} from './page-shell-scroll.pure';

export interface BrandLockupProps extends ComponentProps<'div'> {
  label?: string;
  asChild?: boolean;
}

const brandLink =
  'min-h-11 rounded-lg px-2 -mx-2 text-inherit transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring';

export function BrandLockup({
  label = 'SudoSOS',
  asChild = false,
  className,
  children,
  ...props
}: BrandLockupProps) {
  const classes = cn('inline-flex items-center gap-2.5 select-none', asChild && brandLink, className);
  const content = (
    <>
      <span className="text-lg font-bold tracking-[-0.02em]">{label}</span>
      <GewisCrest className="hidden h-7 w-auto sm:block" />
    </>
  );
  if (asChild) {
    return (
      <Slot.Root className={classes} {...props}>
        <Slot.Slottable>{children}</Slot.Slottable>
        {content}
      </Slot.Root>
    );
  }
  return (
    <div className={classes} {...props}>
      {content}
    </div>
  );
}

export interface TopbarProps extends ComponentProps<'header'> {
  brand?: ReactNode;
  nav?: ReactNode;
  utilities?: ReactNode;
  containerClassName?: string;
}

export function Topbar({
  brand,
  nav,
  utilities,
  containerClassName,
  className,
  children,
  ...props
}: TopbarProps) {
  return (
    <header
      className={cn(
        'sticky top-0 z-40 w-full shrink-0 bg-navbar text-navbar-foreground shadow-xs',
        className,
      )}
      {...props}
    >
      <div
        className={cn(
          'mx-auto flex min-h-14 w-full items-center justify-between gap-4 px-4 sm:px-6',
          'max-w-7xl',
          containerClassName,
        )}
      >
        <div className="flex min-w-0 items-center gap-6">
          {brand ?? <BrandLockup />}
          {nav ? <div className="hidden items-center gap-1 md:flex">{nav}</div> : null}
        </div>
        {children}
        {utilities ? <div className="flex shrink-0 items-center gap-2">{utilities}</div> : null}
      </div>
    </header>
  );
}

export interface AppFooterProps extends ComponentProps<'footer'> {
  brand?: ReactNode;
  links?: ReactNode[];
  navLabel?: string;
  containerClassName?: string;
}

export function AppFooter({
  brand = <CopyrightNotice />,
  links,
  navLabel = 'Footer',
  containerClassName,
  className,
  children,
  ...props
}: AppFooterProps) {
  return (
    <footer
      className={cn(
        'w-full shrink-0 border-t border-border bg-card/60 text-xs text-muted-foreground',
        className,
      )}
      {...props}
    >
      <div
        className={cn(
          'mx-auto flex w-full flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4 py-4 sm:justify-between sm:px-6',
          'max-w-7xl',
          containerClassName,
        )}
      >
        <span className="font-medium text-foreground">{brand}</span>
        {links && links.length > 0 ? (
          <nav aria-label={navLabel} className="flex flex-wrap items-center gap-x-3 gap-y-1">
            {links.map((link, index) => (
              <span key={index} className="inline-flex items-center gap-3">
                {index > 0 ? (
                  <span aria-hidden="true" className="text-border">
                    |
                  </span>
                ) : null}
                {link}
              </span>
            ))}
          </nav>
        ) : (
          children
        )}
      </div>
    </footer>
  );
}

export const PAGE_MAIN_SCROLL_ID = 'page-main';
export const PAGE_MAIN_SCROLL_SELECTOR = `[data-scroll-restoration-id="${PAGE_MAIN_SCROLL_ID}"]`;

export interface PageShellProps extends ComponentProps<'div'> {
  header?: ReactNode;
  banner?: ReactNode;
  sidebar?: ReactNode;
  footer?: ReactNode;
  mainClassName?: string;
  contentClassName?: string;
  pageMain?: boolean;
}

const PHONE_MEDIA_QUERY = '(max-width: 47.99rem)';

function isPhoneViewport(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia(PHONE_MEDIA_QUERY).matches;
}

function isPageScroller(target: HTMLElement, mainEl: HTMLElement | null): boolean {
  return target === mainEl || target.getAttribute('data-viewport-fit') === 'page';
}

export function PageShell({
  header,
  banner,
  sidebar,
  footer,
  mainClassName,
  contentClassName,
  pageMain = false,
  className,
  children,
  ...props
}: PageShellProps) {
  const isPhone = useMediaQuery(PHONE_MEDIA_QUERY);
  const mainRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const footerRef = useRef<HTMLDivElement>(null);
  const scrollStatesRef = useRef(new WeakMap<HTMLElement, PageShellScrollState>());
  const activeScrollerRef = useRef<HTMLElement | null>(null);
  const chromeRef = useRef<PageShellChrome>('both');
  const [chrome, setChrome] = useState<PageShellChrome>('both');

  useEffect(() => {
    const mainEl = mainRef.current;
    const contentEl = contentRef.current;
    if (!mainEl || typeof ResizeObserver === 'undefined') return;

    const resetIfNotScrollable = () => {
      if (!isPhone) {
        activeScrollerRef.current = null;
        scrollStatesRef.current = new WeakMap();
        chromeRef.current = 'both';
        setChrome((current) => (current === 'both' ? current : 'both'));
        return;
      }
      const active = activeScrollerRef.current;
      if (!active) return;
      if (!active.isConnected || active.scrollHeight - active.clientHeight <= 1) {
        activeScrollerRef.current = null;
        chromeRef.current = 'both';
        setChrome((current) => (current === 'both' ? current : 'both'));
      }
    };

    const observer = new ResizeObserver(resetIfNotScrollable);
    observer.observe(mainEl);
    if (contentEl) observer.observe(contentEl);
    const active = activeScrollerRef.current;
    if (isPhone && active && active !== mainEl && active !== contentEl && active.isConnected) {
      observer.observe(active);
    }
    return () => observer.disconnect();
  }, [chrome, isPhone]);

  const handleScrollCapture = (event: UIEvent<HTMLElement>) => {
    if (!isPhoneViewport()) return;
    const target = event.target;
    if (!(target instanceof HTMLElement) || !isPageScroller(target, mainRef.current)) return;

    const maxScroll = target.scrollHeight - target.clientHeight;
    if (maxScroll <= 1 && target !== activeScrollerRef.current) return;

    const previous = scrollStatesRef.current.get(target) ?? {
      ...INITIAL_PAGE_SHELL_SCROLL_STATE,
      chrome: chromeRef.current,
    };
    const syncedPrevious: PageShellScrollState = {
      ...previous,
      chrome: chromeRef.current,
    };
    const extraChromeHeight = Math.max(
      headerRef.current?.scrollHeight ?? 0,
      footerRef.current?.scrollHeight ?? 0,
    );
    const next = nextPageShellScrollState(syncedPrevious, {
      scrollTop: target.scrollTop,
      scrollHeight: target.scrollHeight,
      clientHeight: target.clientHeight,
      extraChromeHeight,
    });
    scrollStatesRef.current.set(target, next);
    activeScrollerRef.current = maxScroll <= 1 ? null : target;
    chromeRef.current = next.chrome;
    setChrome((current) => (current === next.chrome ? current : next.chrome));
  };

  const effectiveChrome = isPhone ? chrome : 'both';
  const showHeader = effectiveChrome !== 'bottom';
  const showFooter = effectiveChrome !== 'top';

  const main = (
    <main
      className={cn(
        'flex min-h-0 min-w-0 w-full flex-1 flex-col overflow-y-auto outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
        mainClassName,
      )}
      data-scroll-restoration-id={PAGE_MAIN_SCROLL_ID}
      data-sudosos-page-main={pageMain ? '' : undefined}
      onScrollCapture={handleScrollCapture}
      ref={mainRef}
      // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- main scrolls, so the keyboard must be able to reach it
      tabIndex={0}
    >
      <div className={cn('mx-auto flex w-full flex-1 flex-col', contentClassName)} ref={contentRef}>
        {children}
      </div>
    </main>
  );

  return (
    <div className={cn('flex h-dvh flex-col', className)} {...props}>
      {header ? (
        <div
          aria-hidden={!showHeader || undefined}
          className={cn(
            'relative z-40 grid shrink-0 transition-[grid-template-rows] motion-reduce:duration-[1ms]',
            collapseEase,
            showHeader
              ? 'grid-rows-[1fr] duration-[360ms]'
              : 'pointer-events-none grid-rows-[0fr] duration-[280ms]',
          )}
          data-page-shell-header=""
          data-state={showHeader ? 'visible' : 'hidden'}
          inert={!showHeader}
        >
          <div className="min-h-0 overflow-hidden" ref={headerRef}>
            <div
              className={cn(
                'transition-[opacity,translate] motion-reduce:duration-[1ms]',
                collapseEase,
                showHeader
                  ? 'translate-y-0 opacity-100 duration-[360ms]'
                  : '-translate-y-full opacity-0 duration-[240ms]',
              )}
            >
              {header}
            </div>
          </div>
        </div>
      ) : null}
      {banner}
      {sidebar ? (
        <div className="flex min-h-0 flex-1">
          {sidebar}
          {main}
        </div>
      ) : (
        main
      )}
      {footer ? (
        <div
          aria-hidden={!showFooter || undefined}
          className={cn(
            'relative z-20 grid shrink-0 transition-[grid-template-rows] motion-reduce:duration-[1ms]',
            collapseEase,
            showFooter
              ? 'grid-rows-[1fr] duration-[360ms]'
              : 'pointer-events-none grid-rows-[0fr] duration-[280ms]',
          )}
          data-page-shell-footer=""
          data-state={showFooter ? 'visible' : 'hidden'}
          inert={!showFooter}
        >
          <div className="min-h-0 overflow-hidden" ref={footerRef}>
            <div
              className={cn(
                'transition-[opacity,translate] motion-reduce:duration-[1ms]',
                collapseEase,
                showFooter
                  ? 'translate-y-0 opacity-100 duration-[360ms]'
                  : 'translate-y-full opacity-0 duration-[240ms]',
              )}
            >
              {footer}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export interface SidebarProps extends ComponentProps<'aside'> {
  label?: string;
  header?: ReactNode;
  footer?: ReactNode;
}

export function Sidebar({
  label = 'Sidebar navigation',
  header,
  footer,
  className,
  children,
  ...props
}: SidebarProps) {
  return (
    <aside
      className={cn(
        'flex w-64 shrink-0 flex-col border-r border-border bg-card text-card-foreground',
        className,
      )}
      {...props}
    >
      {header ? <div className="border-b border-border p-4">{header}</div> : null}
      <nav aria-label={label} className="flex flex-1 flex-col gap-5 overflow-y-auto p-4">
        {children}
      </nav>
      {footer ? <div className="border-t border-border p-4">{footer}</div> : null}
    </aside>
  );
}

export interface SidebarGroupProps extends Omit<ComponentProps<'div'>, 'title'> {
  title: ReactNode;
}

export function SidebarGroup({ title, className, children, ...props }: SidebarGroupProps) {
  return (
    <div className={cn('flex flex-col gap-1', className)} {...props}>
      <p className="px-2.5 pb-1 text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
        {title}
      </p>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

export interface SidebarItemProps extends ComponentProps<'a'> {
  active?: boolean;
  asChild?: boolean;
}

export function SidebarItem({
  active = false,
  asChild = false,
  className,
  ...props
}: SidebarItemProps) {
  const Comp = asChild ? Slot.Root : 'a';
  return (
    <Comp
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-sm font-medium transition-[color,background-color,transform] duration-100 active:scale-[0.98] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        active
          ? 'bg-primary-soft font-semibold text-accent-text'
          : 'text-muted-foreground hover:bg-muted hover:text-foreground',
        className,
      )}
      {...props}
    />
  );
}

export interface MobileBottomNavProps extends ComponentProps<'nav'> {
  label?: string;
}

export function MobileBottomNav({
  label = 'Primary navigation',
  className,
  children,
  ...props
}: MobileBottomNavProps) {
  return (
    <nav
      aria-label={label}
      className={cn(
        'fixed inset-x-0 bottom-0 z-40 border-t border-border bg-glass backdrop-blur-md',
        className,
      )}
      {...props}
    >
      <div className="mx-auto flex w-full max-w-lg items-stretch justify-around px-2 py-1.5">
        {children}
      </div>
    </nav>
  );
}

export interface MobileBottomNavItemProps extends ComponentProps<'a'> {
  active?: boolean;
  asChild?: boolean;
}

export function MobileBottomNavItem({
  active = false,
  asChild = false,
  className,
  children,
  ...props
}: MobileBottomNavItemProps) {
  const Comp = asChild ? Slot.Root : 'a';
  return (
    <Comp
      aria-current={active ? 'page' : undefined}
      className={cn(
        'relative flex min-h-12 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-2 py-1.5 text-xs font-medium transition-[color,transform] duration-100 active:scale-[0.96] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        active
          ? 'font-semibold text-accent-text after:absolute after:bottom-0.5 after:h-0.5 after:w-6 after:rounded-full after:bg-accent-text'
          : 'text-muted-foreground hover:text-foreground',
        className,
      )}
      {...props}
    >
      {children}
    </Comp>
  );
}
