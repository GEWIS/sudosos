import { Button, cn, Input } from '@sudosos/ui';
import { Search, X } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Category, ProductFilter } from '../hooks/products.pure';

export interface ProductSearchProps {
  categories: readonly Category[];
  filter: ProductFilter;
  onFilter: (filter: ProductFilter) => void;
}

const focusOnMount = (field: HTMLInputElement | null) => field?.focus();

export function ProductSearch({ categories, filter, onFilter }: ProductSearchProps) {
  const { t } = useTranslation();
  const [isOpen, setIsOpen] = useState(false);
  const Icon = isOpen ? X : Search;
  const toggle = () => {
    setIsOpen(!isOpen);
    onFilter({ categoryId: null, search: '' });
  };

  return (
    <>
      <Button
        aria-expanded={isOpen}
        aria-label={t(isOpen ? 'checkout.search.close' : 'checkout.search.open')}
        className="absolute top-[75px] left-[71px] size-12 touch-manipulation p-0 text-accent-text"
        onClick={toggle}
        variant="ghost"
      >
        <Icon aria-hidden="true" className="size-8" />
      </Button>
      {isOpen ? (
        <Input
          aria-label={t('checkout.search.label')}
          autoComplete="off"
          className="absolute top-[75px] left-[139px] h-12 w-96 text-lg"
          enterKeyHint="search"
          onChange={(event) => onFilter({ categoryId: null, search: event.target.value })}
          placeholder={t('checkout.search.label')}
          ref={focusOnMount}
          value={filter.search}
        />
      ) : (
        <div
          aria-label={t('checkout.products.categories')}
          className="absolute top-[71px] right-[418px] left-[135px] flex gap-4 overflow-x-auto p-1 [scrollbar-width:none]"
          role="group"
        >
          {categories.map(({ id, name }) => {
            const isChosen = filter.categoryId === id;
            return (
              <Button
                aria-pressed={isChosen}
                className={cn(
                  'h-12 shrink-0 touch-manipulation px-5 text-lg font-normal shadow-sm',
                  !isChosen && 'text-accent-text',
                )}
                key={id}
                onClick={() => onFilter({ categoryId: isChosen ? null : id, search: '' })}
                variant={isChosen ? 'primary' : 'outline'}
              >
                {name}
              </Button>
            );
          })}
        </div>
      )}
    </>
  );
}
