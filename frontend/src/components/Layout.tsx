import React from 'react';
import { Header } from './Header';
import { GlobalBanners } from './GlobalBanners';
import { ColdStartBanner } from './ColdStartBanner';
import { BottomNav, NavTab } from './BottomNav';
import { VoiceAssistant } from './VoiceAssistant';
import { useAuth } from '../context/AuthContext';

interface LayoutProps {
  children: React.ReactNode;
  activeTab: NavTab;
  onSelectTab: (tab: NavTab, entryId?: number | null) => void;
  title?: string;
  subtitle?: string;
  onOpenProfile?: () => void;
  onSearch?: (term: string) => void;
  blockingCount?: number;
  rateTableVersion?: string | null;
  ratesVerified?: boolean;
  isDemo?: boolean;
  /** Period the voice assistant answers about; the button is hidden without it. */
  assistantPeriod?: string;
}

export const Layout: React.FC<LayoutProps> = ({
  children,
  activeTab,
  onSelectTab,
  title,
  subtitle,
  onOpenProfile,
  onSearch,
  blockingCount = 0,
  rateTableVersion = '2023-10-01',
  ratesVerified = false,
  isDemo = true,
  assistantPeriod,
}) => {
  const { user } = useAuth();

  return (
    <div className="relative z-10 flex min-h-screen flex-col bg-bg text-ink antialiased">
      <Header
        title={title}
        subtitle={subtitle}
        activeTab={activeTab}
        onSelectTab={onSelectTab}
        onOpenProfile={onOpenProfile}
        onSearch={onSearch}
        blockingCount={blockingCount}
      />

      {/* Compliance chips, always visible where tax data appears */}
      <div className="mx-auto w-full max-w-[1280px] px-4 md:px-6">
        <GlobalBanners
          isDemo={isDemo}
          rateTableVersion={rateTableVersion}
          ratesVerified={ratesVerified}
        />
      </div>

      <ColdStartBanner />

      {/* Content. Bottom padding clears the mobile dock. */}
      <main className="relative flex-1 pb-[calc(6.5rem+env(safe-area-inset-bottom))] pt-5 lg:pb-12">
        <div className="mx-auto w-full max-w-[1280px] px-4 md:px-6">{children}</div>
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={onSelectTab}
        blockingCount={blockingCount}
      />

      {/* The assistant needs the owner's own rows, so it only appears once signed in. */}
      {user && assistantPeriod ? (
        <VoiceAssistant period={assistantPeriod} onNavigate={onSelectTab} />
      ) : null}
    </div>
  );
};
