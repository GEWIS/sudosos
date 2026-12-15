import { ChevronDown, Languages, Menu, Moon, Sun, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '../lib/cn';
import { setColorMode, useColorMode, type ColorMode } from '../themes/theme';
import { Button } from './Button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './DropdownMenu';

export interface AppMenuLanguage {
  /** Locale code, shown in capitals on the topbar button. */
  value: string;
  /** The language's own name, such as `Nederlands`. */
  label: string;
}

export interface AppMenuLabels {
  menu: string;
  language: string;
  appearance: string;
  light: string;
  dark: string;
  switchToDark: string;
  switchToLight: string;
}

export interface AppMenuProps {
  labels: AppMenuLabels;
  language: string;
  languages: readonly AppMenuLanguage[];
  onLanguageChange: (language: string) => void;
  /** The member's display name. Leave out to render no account menu. */
  userName?: string;
  /** Screen-reader name of the account menu, such as `Signed in as Sam One`. */
  accountLabel?: string;
  /** `DropdownMenuItem`s for the account menu, such as Profile and Sign out. */
  accountItems?: ReactNode;
  className?: string;
}

const topbarButton = 'group min-h-11 text-inherit hover:bg-white/10 data-[state=open]:bg-white/10';

// Icon swaps are transitions, not keyframes, so a quick reopen reverses them from where they are.
const iconMotion = 'transition-[opacity,rotate,scale] duration-(--duration-spring) ease-spring';

function isColorMode(value: string): value is ColorMode {
  return value === 'light' || value === 'dark';
}

/**
 * Topbar utilities: language, light/dark mode and the account menu. From `sm` up each gets its
 * own control; below that they fold into one menu button.
 */
export function AppMenu({
  labels,
  language,
  languages,
  onLanguageChange,
  userName,
  accountLabel,
  accountItems,
  className,
}: AppMenuProps) {
  const mode = useColorMode();
  const languageItems = (
    <DropdownMenuRadioGroup onValueChange={onLanguageChange} value={language}>
      {languages.map((option) => (
        <DropdownMenuRadioItem key={option.value} lang={option.value} value={option.value}>
          {option.label}
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );

  return (
    <div className={cn('flex items-center gap-1', className)}>
      <div className="hidden items-center gap-1 sm:flex">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button className={cn(topbarButton, 'gap-1.5 px-3')} variant="ghost">
              <Languages aria-hidden="true" className="size-4" />
              <span className="sr-only">{labels.language}: </span>
              <span className="text-xs font-semibold uppercase">{language}</span>
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>{languageItems}</DropdownMenuContent>
        </DropdownMenu>
        <Button
          aria-label={mode === 'dark' ? labels.switchToLight : labels.switchToDark}
          className={cn(topbarButton, 'w-11 px-0')}
          onClick={() => setColorMode(mode === 'dark' ? 'light' : 'dark')}
          variant="ghost"
        >
          {mode === 'dark' ? (
            <Sun aria-hidden="true" className="size-4" />
          ) : (
            <Moon aria-hidden="true" className="size-4" />
          )}
        </Button>
        {userName ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button className={cn(topbarButton, 'gap-1.5 px-3')} variant="ghost">
                <span className="sr-only">{accountLabel ?? userName}</span>
                <span aria-hidden="true" className="max-w-48 truncate">
                  {userName}
                </span>
                <ChevronDown aria-hidden="true" className={cn(iconMotion, 'size-4 group-data-[state=open]:rotate-180')} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>{accountItems}</DropdownMenuContent>
          </DropdownMenu>
        ) : null}
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button aria-label={labels.menu} className={cn(topbarButton, 'w-11 px-0 sm:hidden')} variant="ghost">
            <span aria-hidden="true" className="relative size-5">
              <Menu
                className={cn(
                  iconMotion,
                  'absolute inset-0 size-5 group-data-[state=open]:rotate-90 group-data-[state=open]:scale-75 group-data-[state=open]:opacity-0',
                )}
              />
              <X
                className={cn(
                  iconMotion,
                  'absolute inset-0 size-5 -rotate-90 scale-75 opacity-0 group-data-[state=open]:rotate-0 group-data-[state=open]:scale-100 group-data-[state=open]:opacity-100',
                )}
              />
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-64">
          {userName ? (
            <>
              <DropdownMenuLabel className="truncate normal-case tracking-normal text-foreground">
                <span className="sr-only">{accountLabel ?? userName}</span>
                <span aria-hidden="true">{userName}</span>
              </DropdownMenuLabel>
              {accountItems}
              <DropdownMenuSeparator />
            </>
          ) : null}
          <DropdownMenuLabel>{labels.language}</DropdownMenuLabel>
          {languageItems}
          <DropdownMenuSeparator />
          <DropdownMenuLabel>{labels.appearance}</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            onValueChange={(value) => {
              if (isColorMode(value)) setColorMode(value);
            }}
            value={mode}
          >
            <DropdownMenuRadioItem value="light">{labels.light}</DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="dark">{labels.dark}</DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
