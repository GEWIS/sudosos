import { Tabs as RadixTabs } from 'radix-ui';
import { createContext, useContext, type ComponentProps } from 'react';
import { cn } from '../lib/cn';

export type TabsVariant = 'segmented' | 'underline';

const TabsVariantContext = createContext<TabsVariant>('segmented');

export interface TabsProps extends ComponentProps<typeof RadixTabs.Root> {
  variant?: TabsVariant;
}

export function Tabs({ variant = 'segmented', className, ...props }: TabsProps) {
  return (
    <TabsVariantContext.Provider value={variant}>
      <RadixTabs.Root className={cn('flex flex-col', className)} {...props} />
    </TabsVariantContext.Provider>
  );
}

export interface TabsListProps extends ComponentProps<typeof RadixTabs.List> {
  variant?: TabsVariant;
}

export function TabsList({ variant, className, ...props }: TabsListProps) {
  const inherited = useContext(TabsVariantContext);
  const resolved = variant ?? inherited;

  return (
    <TabsVariantContext.Provider value={resolved}>
      <RadixTabs.List
        className={cn(
          resolved === 'segmented'
            ? 'inline-flex w-fit items-center gap-1 rounded-xl bg-muted p-1 text-muted-foreground'
            : 'inline-flex w-full items-center gap-1 border-b border-border text-muted-foreground',
          className,
        )}
        {...props}
      />
    </TabsVariantContext.Provider>
  );
}

export type TabsTriggerProps = ComponentProps<typeof RadixTabs.Trigger>;

export function TabsTrigger({ className, ...props }: TabsTriggerProps) {
  const variant = useContext(TabsVariantContext);

  return (
    <RadixTabs.Trigger
      className={cn(
        'inline-flex cursor-pointer items-center justify-center gap-2 text-sm font-medium transition-[color,background-color,border-color,box-shadow,transform] duration-100 active:scale-[0.97] motion-reduce:active:scale-100 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
        variant === 'segmented'
          ? 'rounded-lg px-3.5 py-2 data-[state=active]:bg-card data-[state=active]:text-foreground data-[state=active]:shadow-xs'
          : '-mb-px border-b-2 border-transparent px-3.5 py-2.5 data-[state=active]:border-accent-text data-[state=active]:text-foreground',
        className,
      )}
      {...props}
    />
  );
}

export type TabsContentProps = ComponentProps<typeof RadixTabs.Content>;

export function TabsContent({ className, ...props }: TabsContentProps) {
  return (
    <RadixTabs.Content
      className={cn(
        'mt-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        className,
      )}
      {...props}
    />
  );
}
