import type { BaseUserResponse } from '@sudosos/api';
import { Link } from '@tanstack/react-router';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';
import { formatUserName } from '../../hooks/debt.pure';

export interface PersonNameProps {
  user: BaseUserResponse;
  linked: boolean;
  trail: readonly BreadcrumbCrumb[];
}

export function PersonName({ user, linked, trail }: PersonNameProps) {
  const name = formatUserName(user);
  if (!linked) {
    return (
      <span className="block max-w-56 truncate font-medium" title={name}>
        {name}
      </span>
    );
  }
  return (
    <Link
      className="block max-w-56 truncate font-medium text-foreground underline-offset-4 hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      params={{ userId: String(user.id) }}
      state={breadcrumbLinkState(trail)}
      title={name}
      to="/users/$userId"
    >
      {name}
    </Link>
  );
}
