import { cn } from '@sudosos/ui';
import type { CSSProperties, ReactNode } from 'react';
import {
  CAP_SIZE,
  capShapes,
  paintVariable,
  TONE_CLASSES,
  type ArtShape,
  type WrappedColor,
} from './wrapped-art';

export interface BottleCapProps {
  tone: WrappedColor;
  shapes?: readonly ArtShape[];
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

export function BottleCap({ tone, shapes = [], children, className, style }: BottleCapProps) {
  return (
    <span className={cn('relative inline-flex aspect-square shrink-0', TONE_CLASSES[tone], className)} style={style}>
      <svg aria-hidden="true" className="size-full" viewBox={`0 0 ${CAP_SIZE} ${CAP_SIZE}`}>
        {[...capShapes(tone), ...shapes].map(({ d, paint, strokeWidth }) => {
          const color = `var(${paintVariable(paint)})`;
          return strokeWidth ? (
            <path d={d} fill="none" key={`${paint}${d}`} stroke={color} strokeLinecap="round" strokeWidth={strokeWidth} />
          ) : (
            <path d={d} fill={color} key={`${paint}${d}`} />
          );
        })}
      </svg>
      {children ? (
        <span className="absolute inset-[13%] flex flex-col items-center justify-center overflow-hidden rounded-full text-center text-wrapped-ink">
          {children}
        </span>
      ) : null}
    </span>
  );
}
