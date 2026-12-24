import { QRCodeSVG } from 'qrcode.react';
import { cn } from '../lib/cn';

const QUIET_ZONE_MODULES = 4;

export interface QrCodeProps {
  value: string;
  label: string;
  className?: string;
}

export function QrCode({ value, label, className }: QrCodeProps) {
  return (
    <QRCodeSVG
      aria-label={label}
      bgColor="#ffffff"
      className={cn('size-64 rounded-xl', className)}
      fgColor="#000000"
      level="M"
      marginSize={QUIET_ZONE_MODULES}
      role="img"
      value={value}
    />
  );
}
