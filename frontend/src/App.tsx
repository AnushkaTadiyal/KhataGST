import React, { useState, useCallback } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { I18nProvider } from './i18n/I18nContext';
import { Layout } from './components/Layout';
import { NavTab } from './components/BottomNav';
import { AuthAndProfile } from './pages/AuthAndProfile';
import { HomeScreen } from './pages/HomeScreen';
import { Upload } from './pages/Upload';
import { ReviewTable } from './pages/ReviewTable';
import { SummaryScreen } from './pages/SummaryScreen';
import { ExportScreen } from './pages/ExportScreen';
import { ArrowLeft } from 'lucide-react';
import { Button } from './components/ui';
import type { PendingReviewDraft } from './types';

type ReviewFilter = 'all' | 'blocking' | 'validated';

interface MetaState {
  isDemo: boolean;
  rateTableVersion: string | null;
  ratesVerified: boolean;
  blocking: number;
}

const VALID_TABS: NavTab[] = ['home', 'scan', 'review', 'summary', 'export'];

export const AppContent: React.FC = () => {
  const { user, isLoading } = useAuth();

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get('tab') as NavTab | null;
      if (tabParam && VALID_TABS.includes(tabParam)) return tabParam;
      const hash = window.location.hash.replace('#', '') as NavTab;
      if (VALID_TABS.includes(hash)) return hash;
    }
    return 'home';
  });

  const [showProfile, setShowProfile] = useState(false);
  const [reviewDraft, setReviewDraft] = useState<PendingReviewDraft | null>(null);
  const [globalPeriod, setGlobalPeriod] = useState<string>('2026-11');

  /* Filters that the dashboard tiles and the header search box drive. */
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');

  /* Compliance banner values now come from real dashboard data. */
  const [meta, setMeta] = useState<MetaState>({
    isDemo: false,
    rateTableVersion: null,
    ratesVerified: false,
    blocking: 0,
  });

  const handleMetaChange = useCallback((next: MetaState) => {
    setMeta((prev) =>
      prev.isDemo === next.isDemo &&
      prev.rateTableVersion === next.rateTableVersion &&
      prev.ratesVerified === next.ratesVerified &&
      prev.blocking === next.blocking
        ? prev
        : next
    );
  }, []);

  const rawScheme = user?.scheme || 'REGULAR';
  const schemeName =
    rawScheme.toUpperCase() === 'REGULAR'
      ? 'Regular'
      : rawScheme.toUpperCase() === 'COMPOSITION'
      ? 'Composition'
      : rawScheme;
  const headerSubtitle = `Period: ${globalPeriod} • ${schemeName} scheme`;

  const handleNavigateToReview = (entryId?: number, filter?: ReviewFilter) => {
    setReviewFilter(filter || 'all');
    setActiveTab('review');
  };

  const handleSearch = (term: string) => {
    setSearchTerm(term);
    setReviewFilter('all');
    setActiveTab('review');
  };

  const handleSelectTab = (tab: NavTab, entryId?: number | null) => {
    setShowProfile(false);
    if (tab === 'scan') setReviewDraft(null);
    // A direct tab tap clears a dashboard-imposed filter. When the assistant sends
    // the owner to the blocking errors behind a specific entry, keep that filter.
    setReviewFilter(tab === 'review' && entryId ? 'blocking' : 'all');
    setActiveTab(tab);
    
  };

  /* Signed-out gate.

     Every screen below renders this owner's records, so none of them may mount
     without an authenticated user. Two states matter:

     - isLoading: the stored token is still being verified. Showing the shell
       here would flash the dashboard and then yank it away on a 401, so wait.
       This is also what keeps a signed-in reload from bouncing to the login
       screen for a frame.

     - !user: either no token was ever stored, or one was rejected, or the owner
       just logged out. Render the Login / Sign Up screen and nothing else — no
       dashboard, no tabs, no assistant, no placeholder figures.

     Neither branch needs a router: `user` becoming non-null is what admits the
     app, so a successful login or registration renders the dashboard on the
     next pass, and logout returns here immediately. */
  if (isLoading) {
    return (
      <div className="relative z-10 flex min-h-screen items-center justify-center bg-bg text-ink antialiased">
        <p role="status" className="text-[13px] text-muted">
          Loading…
        </p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="relative z-10 flex min-h-screen flex-col bg-bg text-ink antialiased">
        <main className="flex-1">
          <AuthAndProfile />
        </main>
      </div>
    );
  }

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={handleSelectTab}
      title="KhataGST"
      subtitle={headerSubtitle}
      onOpenProfile={() => setShowProfile((prev) => !prev)}
      onSearch={handleSearch}
      blockingCount={meta.blocking}
      isDemo={meta.isDemo}
      rateTableVersion={meta.rateTableVersion}
      ratesVerified={meta.ratesVerified}
      assistantPeriod={globalPeriod}
    >
      {showProfile ? (
        <div className="flex flex-col gap-5">
          <div>
            <Button variant="secondary" size="sm" onClick={() => setShowProfile(false)}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" />
              <span>Back to Dashboard</span>
            </Button>
          </div>
          <AuthAndProfile />
        </div>
      ) : (
        <>
          {activeTab === 'home' && (
            <HomeScreen
              period={globalPeriod}
              onPeriodChange={setGlobalPeriod}
              onNavigateToScan={() => {
                  setReviewDraft(null);
                  setActiveTab('scan');
              }}
              onNavigateToReview={handleNavigateToReview}
              onNavigateToExport={() => setActiveTab('export')}
              onOpenAuth={() => setShowProfile(true)}
              onMetaChange={handleMetaChange}
            />
          )}
          {activeTab === 'scan' && (
            <Upload
              onNavigateToReview={() => setActiveTab('review')}
              onExtractedForReview={(draft) => {
                setReviewDraft(draft);
                setActiveTab('review');
              }}
            />
          )}
          {activeTab === 'review' && (
            <ReviewTable
              onNavigateToExport={() => setActiveTab('export')}
              initialFilter={reviewFilter}
              searchTerm={searchTerm}
              sourceImageUrl={reviewDraft?.previewUrl ?? null}
            />
          )}
          {activeTab === 'summary' && (
            <SummaryScreen onNavigateToReview={() => setActiveTab('review')} />
          )}
          {activeTab === 'export' && (
            <ExportScreen
              onNavigateToReview={() => setActiveTab('review')}
              onNavigateToScan={() => setActiveTab('scan')}
            />
          )}
        </>
      )}
    </Layout>
  );
};

export const App: React.FC = () => {
  return (
    <I18nProvider>
      <AuthProvider>
        <AppContent />
      </AuthProvider>
    </I18nProvider>
  );
};

export default App;
