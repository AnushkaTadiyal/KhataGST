import React from 'react';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { useTranslation } from '../i18n/I18nContext';
import { cn } from './ui';

interface DemoBannerProps {
  show: boolean;
}

/** Full-width DEMO notice. Kept as role="alert" — assistive tech depends on it. */
export const DemoBanner: React.FC<DemoBannerProps> = ({ show }) => {
  const { t } = useTranslation();
  if (!show) return null;

  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-center justify-between gap-2 rounded-row border-[1.5px] border-ink bg-ink px-4 py-2.5 text-white'
      )}
    >
      <div className="flex items-center gap-2">
        <AlertCircle className="h-4 w-4 shrink-0 text-warn" aria-hidden="true" />
        <span className="text-[13px] font-semibold">{t('banner.demo')}</span>
      </div>
      <span className="rounded-pill border-[1.5px] border-ink bg-green px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-ink">
        DEMO MODE
      </span>
    </div>
  );
};

interface RatesBannerProps {
  date?: string | null;
  verified?: boolean;
}

/** Rate-table provenance notice. */
export const RatesBanner: React.FC<RatesBannerProps> = ({
  date = '2023-10-01',
  verified = false,
}) => {
  const { t } = useTranslation();

  return (
    <div
      role="region"
      aria-label="GST Rates Table Status"
      className={cn(
        'flex items-start gap-2 rounded-row border-[1.5px] border-ink px-4 py-3',
        verified ? 'bg-green-tint' : 'bg-warn-tint'
      )}
    >
      {verified ? (
        <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-ok-text" aria-hidden="true" />
      ) : (
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-warning-text" aria-hidden="true" />
      )}
      <span className="text-[13px] font-medium text-ink nb-safe-text">
        {verified
          ? t('banner.rates', { date: date || '2023-10-01' })
          : t('banner.unverifiedNotice', { version: date || '2023-10-01' })}
      </span>
    </div>
  );
};
