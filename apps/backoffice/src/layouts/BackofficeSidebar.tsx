import type { BackofficeAccessInput } from '@sudosos/api';
import { Sidebar, SidebarGroup, SidebarItem } from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { LayoutDashboard, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import {
  groupVisibleNavItems,
  isNavItemActive,
  isOverviewPath,
  toRelativeBackofficePath,
  type BackofficeNavItem,
} from './navigation.pure';

export interface BackofficeSidebarProps {
  navItems: readonly BackofficeNavItem[];
  access: BackofficeAccessInput;
  currentPathname: string;
  onNavigate?: () => void;
  className?: string;
}

export function BackofficeSidebar({
  navItems,
  access,
  currentPathname,
  onNavigate,
  className,
}: BackofficeSidebarProps) {
  const { t } = useTranslation();
  const groups = groupVisibleNavItems(navItems, access);

  return (
    <Sidebar
      className={className}
      footer={
        <SidebarItem href="/">
          <Wallet aria-hidden="true" className="size-4 shrink-0" />
          {t('shell.goToWallet')}
        </SidebarItem>
      }
      label={t('shell.nav.label')}
    >
      <SidebarItem active={isOverviewPath(currentPathname)} asChild>
        <Link onClick={onNavigate} to="/">
          <LayoutDashboard aria-hidden="true" className="size-4 shrink-0" />
          {t('shell.nav.overview')}
        </Link>
      </SidebarItem>
      {groups.map((group) => (
        <SidebarGroup key={group.domain.id} title={t(group.domain.labelKey)}>
          {group.items.map((item) => {
            const Icon = item.icon;
            return (
              <SidebarItem
                key={item.id}
                active={isNavItemActive(currentPathname, item.to)}
                asChild
              >
                <Link onClick={onNavigate} to={toRelativeBackofficePath(item.to)}>
                  {Icon ? <Icon aria-hidden="true" className="size-4 shrink-0" /> : null}
                  {t(item.labelKey)}
                </Link>
              </SidebarItem>
            );
          })}
        </SidebarGroup>
      ))}
    </Sidebar>
  );
}
