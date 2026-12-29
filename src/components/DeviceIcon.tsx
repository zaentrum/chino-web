import { Laptop, MonitorSmartphone, Smartphone, Tablet, Tv } from 'lucide-react';

/** A device by its kind, as the lists and lines draw it (14.7.3). */
const BY_KIND = { tv: Tv, phone: Smartphone, tablet: Tablet, computer: Laptop } as const;

export function DeviceIcon({ kind, className }: { kind: string | undefined; className?: string }) {
  const Icon = BY_KIND[kind as keyof typeof BY_KIND] ?? MonitorSmartphone;
  return <Icon aria-hidden className={className} />;
}
