import React from 'react';
import { Calendar, FileText, Database } from 'lucide-react';
import { useTranslation } from '../i18n/I18nContext';
import { Badge, cn } from './ui';

interface GlobalBannersProps {
  isDemo?: boolean;
  rateTableVersion?: string | null;
  ratesVerified?: boolean;
  className?: string;
}

/**
 * Compliance chips shown wherever tax data appears.
 * All three were required by the previous spec and are preserved verbatim;
 * only the surface treatment changed.
 */
export const GlobalBanners: React.FC<GlobalBannersProps> = ({
  isDemo = true,
  rateTableVersion = '2023-10-01',
  ratesVerified = false,
  className = '',
}) => {
  const { t } = useTranslation();

  return (
    <div
      role="region"
      aria-label="Compliance status banners"
      className={cn('flex flex-wrap items-center gap-2 py-3', className)}
    >
      {/* 1. DEMO data chip */}
      {isDemo ? (
        <span data-testid="demo-banner">
          <Badge tone="neutral" className="border-ink bg-ink text-white">
            <Database className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('banner.demoChip')}</span>
          </Badge>
        </span>
      ) : null}

      {/* 2. Rate table version chip */}
      <span data-testid="rates-banner">
        <Badge tone="neutral" className="bg-white">
          <Calendar className="h-3.5 w-3.5 text-ink" aria-hidden="true" />
          <span>{t('banner.ratesChip', { version: rateTableVersion || '2023-10-01' })}</span>
          {!ratesVerified ? (
            <span className="font-bold text-blocking-text">
              ({t('banner.unverifiedChip')})
            </span>
          ) : null}
        </Badge>
      </span>

      {/* 3. Draft review chip */}
      <Badge tone="neutral" className="bg-warn-tint border-warn text-warning-text">
        <FileText className="h-3.5 w-3.5" aria-hidden="true" />
        <span>{t('banner.draftChip')}</span>
      </Badge>
    </div>
  );
};
