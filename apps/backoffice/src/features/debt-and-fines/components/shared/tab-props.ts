import type { BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';
import type { DebtSearch } from '../../hooks/search.pure';

export interface DebtTabProps {
  search: DebtSearch;
  trail: readonly BreadcrumbCrumb[];
  onSearchChange: (patch: Partial<DebtSearch>) => void;
}
