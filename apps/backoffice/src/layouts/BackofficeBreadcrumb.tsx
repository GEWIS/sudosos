import { Link, useRouter } from '@tanstack/react-router';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { useSyncExternalStore } from 'react';
import {
  breadcrumbLinkState,
  crumbKey,
  resolveBreadcrumbTrail,
  type BreadcrumbCrumb,
} from './breadcrumb.pure';

export interface BackofficeBreadcrumbProps {
  fallback: BreadcrumbCrumb;
  currentKey?: string;
  ariaLabel?: string;
}

export function useBackofficeBreadcrumbTrail(
  fallback: BreadcrumbCrumb,
  currentKey?: string,
): readonly BreadcrumbCrumb[] {
  const router = useRouter({ warn: false });
  const getSnapshot = () => (router ? router.state.location.state : undefined);
  const state = useSyncExternalStore(
    (onStoreChange) => (router ? router.subscribe('onResolved', onStoreChange) : () => {}),
    getSnapshot,
    getSnapshot,
  );
  return resolveBreadcrumbTrail(state, fallback, currentKey);
}

export function BackofficeBreadcrumb({
  fallback,
  currentKey,
  ariaLabel = 'Breadcrumb',
}: BackofficeBreadcrumbProps) {
  const trail = useBackofficeBreadcrumbTrail(fallback, currentKey);

  if (trail.length === 1) {
    const only = trail[0]!;
    return (
      <nav aria-label={ariaLabel}>
        <Link
          className="group inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          params={only.params as never}
          search={only.search as never}
          state={breadcrumbLinkState([])}
          to={only.to as never}
        >
          <ArrowLeft
            aria-hidden="true"
            className="size-4 shrink-0 transition-transform duration-150 group-hover:-translate-x-0.5 motion-reduce:transition-none motion-reduce:transform-none"
          />
          <span>{only.label}</span>
        </Link>
      </nav>
    );
  }

  return (
    <nav aria-label={ariaLabel}>
      <ol className="flex flex-wrap items-center gap-1 text-sm text-muted-foreground">
        {trail.map((crumb, index) => {
          const isImmediateParent = index === trail.length - 1;
          return (
            <li className="inline-flex min-w-0 items-center gap-1" key={crumbKey(crumb)}>
              {index > 0 ? (
                <ChevronRight
                  aria-hidden="true"
                  className="size-3.5 shrink-0 text-muted-foreground/55"
                />
              ) : null}
              <Link
                className={
                  isImmediateParent
                    ? 'max-w-[16rem] truncate font-medium text-foreground/85 transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
                    : 'max-w-[14rem] truncate transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring'
                }
                params={crumb.params as never}
                search={crumb.search as never}
                state={breadcrumbLinkState(trail.slice(0, index))}
                to={crumb.to as never}
              >
                {crumb.label}
              </Link>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
