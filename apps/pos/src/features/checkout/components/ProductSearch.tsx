import { cn, SlidingPillTrack } from '@sudosos/ui';
import { Search, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Category, ProductFilter } from '../hooks/products.pure';

export interface ProductSearchProps {
  categories: readonly Category[];
  filter: ProductFilter;
  onFilter: (filter: ProductFilter) => void;
}

export function ProductSearch({ categories, filter, onFilter }: ProductSearchProps) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const searching = isOpen || filter.search !== '';

  const clearOrClose = () => {
    if (filter.search !== '') {
      onFilter({ categoryId: null, search: '' });
      inputRef.current?.focus();
      return;
    }
    setIsOpen(false);
    inputRef.current?.blur();
  };

  return (
    <div className="flex h-12 shrink-0 items-center gap-3 pr-14">
      <div
        className={cn(
          'relative flex h-12 shrink-0 items-center gap-2 rounded-[10px] border bg-background pr-2 pl-3.5 transition-[width,border-color,background-color,box-shadow] duration-(--duration-spring) ease-spring motion-reduce:transition-none',
          searching
            ? 'w-[420px] border-primary bg-card ring-3 ring-primary/15'
            : 'w-[214px] border-border',
        )}
        onClick={() => {
          setIsOpen(true);
          inputRef.current?.focus();
        }}
        role="presentation"
      >
        <Search
          aria-hidden="true"
          className={cn(
            'size-[18px] shrink-0 transition-colors',
            searching ? 'text-accent-text' : 'text-muted-foreground',
          )}
        />
        <input
          aria-label={t('checkout.search.label')}
          autoComplete="off"
          className={cn(
            'h-full min-w-0 flex-1 bg-transparent text-[15px] text-foreground outline-none placeholder:text-muted-foreground',
            searching ? 'pr-9' : 'pr-1',
          )}
          enterKeyHint="search"
          onBlur={() => {
            if (filter.search === '') setIsOpen(false);
          }}
          onChange={(event) => onFilter({ categoryId: null, search: event.target.value })}
          onFocus={() => setIsOpen(true)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              onFilter({ categoryId: null, search: '' });
              setIsOpen(false);
              event.currentTarget.blur();
            }
          }}
          placeholder={t('checkout.search.open')}
          ref={inputRef}
          type="text"
          value={filter.search}
        />
        <button
          aria-hidden={!searching || undefined}
          aria-label={t('checkout.search.close')}
          className={cn(
            'absolute top-1/2 right-2 grid size-8 -translate-y-1/2 cursor-pointer touch-manipulation place-items-center rounded-md text-muted-foreground transition-[opacity,transform,background-color,color] duration-(--duration-spring) ease-spring hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none',
            searching ? 'scale-100 opacity-100' : 'pointer-events-none scale-75 opacity-0',
          )}
          onClick={(event) => {
            event.stopPropagation();
            clearOrClose();
          }}
          onMouseDown={(event) => event.preventDefault()}
          tabIndex={searching ? 0 : -1}
          type="button"
        >
          <X aria-hidden="true" className="size-4" />
        </button>
      </div>
      <SlidingPillTrack
        activeKey={String(filter.categoryId ?? 'all')}
        aria-hidden={searching || undefined}
        aria-label={t('checkout.products.categories')}
        className={cn(
          'flex h-12 min-w-0 items-center gap-1 rounded-[10px] border bg-muted p-1 transition-[opacity,transform,max-width,padding,border-color] duration-(--duration-spring) ease-spring [scrollbar-width:none] motion-reduce:transition-none',
          searching
            ? 'pointer-events-none max-w-0 translate-x-4 overflow-hidden border-transparent px-0 opacity-0'
            : 'max-w-full translate-x-0 overflow-x-auto border-border opacity-100',
        )}
        pillClassName={cn(
          'rounded-[8px] transition-colors duration-200',
          filter.categoryId !== null ? 'bg-primary shadow-sm' : 'bg-card shadow-sm',
        )}
        role="group"
      >
        <button
          aria-pressed={filter.categoryId === null}
          className={cn(
            'relative z-10 h-10 shrink-0 cursor-pointer touch-manipulation rounded-[8px] px-4 text-[15px] font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
            filter.categoryId === null
              ? 'text-foreground'
              : 'text-muted-foreground hover:text-foreground',
          )}
          data-pill-key="all"
          onClick={() => onFilter({ categoryId: null, search: '' })}
          tabIndex={searching ? -1 : 0}
          type="button"
        >
          {t('checkout.products.all', { defaultValue: 'All' })}
        </button>
        {categories.map(({ id, name }) => {
          const isChosen = filter.categoryId === id;
          return (
            <button
              aria-pressed={isChosen}
              className={cn(
                'relative z-10 h-10 shrink-0 cursor-pointer touch-manipulation rounded-[8px] px-4 text-[15px] font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                isChosen
                  ? 'text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
              data-pill-key={String(id)}
              key={id}
              onClick={() => onFilter({ categoryId: isChosen ? null : id, search: '' })}
              tabIndex={searching ? -1 : 0}
              type="button"
            >
              {name}
            </button>
          );
        })}
      </SlidingPillTrack>
    </div>
  );
}
