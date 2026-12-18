import { useSession } from '@sudosos/api';
import { groupByDomain, visibleSections } from '../../../layouts/sections.pure';
import { registeredSections } from '../../../sections';
import { SectionOverview } from '../components/SectionOverview';

export function HomeView() {
  const session = useSession();
  return <SectionOverview groups={groupByDomain(visibleSections(registeredSections, session))} />;
}
