import React from 'react';
import { Home, Camera, ClipboardCheck, BarChart2, Download } from 'lucide-react';
import { useTranslation } from '../i18n/I18nContext';
import { cn } from './ui';

export type NavTab = 'home' | 'scan' | 'review' | 'summary' | 'export';

interface BottomNavProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  blockingCount?: number;
}

/**
 * Mobile navigation: black rounded dock fixed to the bottom.
 * Active item sits on a green rounded square with a black icon.
 * Hidden at lg+ where the header tabs take over.
 */
export const BottomNav: React.FC<BottomNavProps> = ({
  activeTab,
  onSelectTab,
  blockingCount = 0,
}) => {
  const { t } = useTranslation();

  const tabs: { id: NavTab; label: string; icon: React.ReactNode; badge?: number }[] = [
    { id: 'home', label: t('nav.home'), icon: <Home className="h-[20px] w-[20px]" aria-hidden="true" /> },
    { id: 'scan', label: t('nav.scan'), icon: <Camera className="h-[20px] w-[20px]" aria-hidden="true" /> },
    {
      id: 'review',
      label: t('nav.review'),
      icon: <ClipboardCheck className="h-[20px] w-[20px]" aria-hidden="true" />,
      badge: blockingCount > 0 ? blockingCount : undefined,
    },
    { id: 'summary', label: t('nav.summary'), icon: <BarChart2 className="h-[20px] w-[20px]" aria-hidden="true" /> },
    { id: 'export', label: t('nav.export'), icon: <Download className="h-[20px] w-[20px]" aria-hidden="true" /> },
  ];

  return (
    <nav
      role="navigation"
      aria-label="Main application tabs"
      className="fixed bottom-[calc(0.75rem+env(safe-area-inset-bottom))] left-1/2 z-50 w-[calc(100%-1.5rem)] max-w-[440px] -translate-x-1/2 lg:hidden"
    >
      <div
        className={cn(
          'flex items-center justify-between gap-1 rounded-full border-[1.5px] border-ink bg-ink px-2 py-2'
        )}
        style={{ boxShadow: '4px 4px 0 var(--shadow)' }}
      >
        {/* Brand wordmark in white bold (spec C9) */}
        <span className="hidden shrink-0 pl-2 pr-1 text-[13px] font-bold tracking-tight text-white min-[400px]:inline">
          KhataGST
        </span>

        <div className="flex flex-1 items-center justify-between gap-0.5 min-[400px]:justify-end min-[400px]:gap-1">
          {tabs.map((tab) => {
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectTab(tab.id)}
                aria-label={tab.label}
                aria-current={isActive ? 'page' : undefined}
                className={cn(
                  'relative flex h-11 w-11 items-center justify-center rounded-2xl transition-colors',
                  isActive ? 'bg-green text-ink' : 'text-white/70 hover:text-white'
                )}
              >
                {tab.icon}
                {tab.badge !== undefined && tab.badge > 0 ? (
                  <span
                    aria-label={`${tab.badge} blocking errors`}
                    className="absolute -right-0.5 -top-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-[1.5px] border-ink bg-danger px-1 text-[10px] font-bold text-white"
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>
    </nav>
  );
};
