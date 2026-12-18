import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  Sidebar,
  SidebarGroup,
  SidebarItem,
} from '@sudosos/ui';
import { Link, useLocation } from '@tanstack/react-router';
import { Menu } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { BackofficeSection } from '../sections';
import { groupByDomain, sectionAt } from './sections.pure';

function SectionLinks({
  sections,
  onNavigate,
}: {
  sections: readonly BackofficeSection[];
  onNavigate?: () => void;
}) {
  const { t } = useTranslation();
  const pathname = useLocation({ select: (location) => location.pathname });
  const current = sectionAt(pathname, sections);

  return groupByDomain(sections).map((group) => (
    <SidebarGroup key={group.domain} title={t(`shell.domains.${group.domain}`)}>
      {group.sections.map((section) => {
        const Icon = section.icon;
        return (
          <SidebarItem active={section.id === current?.id} asChild key={section.id}>
            <Link onClick={onNavigate} to={section.to}>
              <Icon aria-hidden="true" className="size-4" />
              {t(section.labelKey)}
            </Link>
          </SidebarItem>
        );
      })}
    </SidebarGroup>
  ));
}

export function SectionSidebar({ sections }: { sections: readonly BackofficeSection[] }) {
  const { t } = useTranslation();
  return (
    <Sidebar className="hidden md:flex" label={t('shell.nav.label')}>
      <SectionLinks sections={sections} />
    </Sidebar>
  );
}

export function SectionMenuButton({ sections }: { sections: readonly BackofficeSection[] }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogTrigger asChild>
        <Button className="min-h-11 text-inherit hover:bg-white/10 md:hidden" size="sm" variant="ghost">
          <Menu aria-hidden="true" className="size-4" />
          {t('shell.nav.open')}
        </Button>
      </DialogTrigger>
      <DialogContent closeLabel={t('shell.nav.close')} layout="sheet">
        <DialogHeader>
          <DialogTitle>{t('shell.nav.title')}</DialogTitle>
        </DialogHeader>
        <nav aria-label={t('shell.nav.label')} className="mt-4 flex flex-col gap-5">
          <SectionLinks onNavigate={() => setOpen(false)} sections={sections} />
        </nav>
      </DialogContent>
    </Dialog>
  );
}
