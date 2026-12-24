import { cn } from '@sudosos/ui';
import type { CSSProperties, ReactNode } from 'react';
import { displayFontSize } from '../hooks/display-size.pure';
import { BottleCap } from '../../../components/wrapped/BottleCap';
import type { WrappedColor } from '../../../components/wrapped/wrapped-art';

const RISE_STEP_MS = 110;

interface StoryDelayStyle extends CSSProperties {
  '--story-delay': string;
}

export function storyDelay(milliseconds: number): StoryDelayStyle {
  return { '--story-delay': `${milliseconds}ms` };
}

export function CardFrame({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        'relative flex min-h-full flex-col gap-[2.5cqb] px-6 text-[clamp(1rem,2.7cqb,1.125rem)] leading-snug',
        className,
      )}
    >
      {children}
    </div>
  );
}

export function Rise({ order = 0, children, className }: { order?: number; children: ReactNode; className?: string }) {
  return (
    <div className={cn('sudosos-story-rise', className)} style={storyDelay(order * RISE_STEP_MS)}>
      {children}
    </div>
  );
}

export function Lead({ children }: { children: ReactNode }) {
  return <p className="text-[1.11em] font-semibold wrap-anywhere">{children}</p>;
}

export function Unit({ children }: { children: ReactNode }) {
  return <p className="font-wrapped text-[min(2.25rem,7cqb)] leading-none font-black">{children}</p>;
}

export interface DisplayProps {
  text: string;
  maxHeight?: number;
  maxWidth?: number;
  className?: string;
}

export function Display({ text, maxHeight = 30, maxWidth, className }: DisplayProps) {
  return (
    <p
      className={cn('pt-[0.08em] pb-[0.06em] font-wrapped leading-[0.92] font-black text-balance wrap-anywhere', className)}
      style={{ fontSize: displayFontSize(text, maxHeight, maxWidth) }}
    >
      {text}
    </p>
  );
}

export function StickerCap({ tone, title, caption }: { tone: WrappedColor; title: string; caption?: string }) {
  return (
    <BottleCap className="w-[min(36cqi,24cqb)] rotate-[-9deg]" tone={tone}>
      <span className="font-wrapped text-[min(7.5cqi,5cqb)] leading-none font-black">{title}</span>
      {caption ? <span className="mt-[0.6cqi] max-w-[78%] text-[min(3.4cqi,2.3cqb)] leading-tight font-semibold">{caption}</span> : null}
    </BottleCap>
  );
}
