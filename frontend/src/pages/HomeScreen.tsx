import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Calendar,
  Camera,
  CheckCircle2,
  AlertOctagon,
  FileText,
  WifiOff,
  ArrowRight,
  ArrowUpRight,
  TrendingUp,
  ShieldCheck,
  Clock3,
  Layers,
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  ReferenceDot,
  ResponsiveContainer,
  Tooltip,
} from 'recharts';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../i18n/I18nContext';
import {
  DashboardResponse,
  TopIssueOut,
  EntryReviewed,
  DeadlineOut,
} from '../types';
import {
  Badge,
  Button,
  Card,
  Dropdown,
  Legend,
  RowGroup,
  RowItem,
  SectionHeader,
  Skeleton,
  StatTile,
  cn,
} from '../components/ui';

interface HomeScreenProps {
  onNavigateToScan: () => void;
  onNavigateToReview: (entryId?: number, filter?: 'all' | 'blocking' | 'validated') => void;
  onNavigateToExport: () => void;
  onOpenAuth?: () => void;
  period?: string;
  onPeriodChange?: (period: string) => void;
  /** Reports real compliance state upward so the shell banners stop being hardcoded. */
  onMetaChange?: (meta: {
    isDemo: boolean;
    rateTableVersion: string | null;
    ratesVerified: boolean;
    blocking: number;
  }) => void;
}

type RangeKey = '1' | '3' | '6' | 'fy';

const GREEN = '#9DE86B';
const LAVENDER = '#A5A5F5';

/** YYYY-MM for a given year/month pair. */
const ym = (year: number, month: number): string =>
  `${year}-${String(month).padStart(2, '0')}`;

/** Shift a YYYY-MM string by n months (negative = earlier). */
const shiftMonth = (period: string, delta: number): string => {
  const [y, m] = period.split('-').map(Number);
  const total = y * 12 + (m - 1) + delta;
  const ny = Math.floor(total / 12);
  const nm = (total % 12 + 12) % 12 + 1;
  return ym(ny, nm);
};

/** Inclusive list of YYYY-MM from `start` to `end`. */
const monthSpan = (start: string, end: string): string[] => {
  const out: string[] = [];
  let cursor = start;
  // Hard stop after 24 iterations so a malformed period can never loop.
  for (let i = 0; i < 24; i += 1) {
    out.push(cursor);
    if (cursor === end) break;
    cursor = shiftMonth(cursor, 1);
  }
  return out;
};

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onNavigateToScan,
  onNavigateToReview,
  onNavigateToExport,
  onOpenAuth,
  period = '2026-11',
  onPeriodChange,
  onMetaChange,
}) => {
  const { user } = useAuth();
  const { t, language } = useTranslation();

  const [selectedPeriod, setSelectedPeriod] = useState<string>(period);
  const [range, setRange] = useState<RangeKey>('1');
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isOffline, setIsOffline] = useState<boolean>(!navigator.onLine);
  const [offlineLastUpdated, setOfflineLastUpdated] = useState<string | null>(null);

  /* Real entries + real per-entry validation status, used only for the
     activity chart, sparklines and recent-entry rows. Both fail soft:
     if the calls are unavailable the charts show their empty state and
     never invent a data point. */
  const [allEntries, setAllEntries] = useState<EntryReviewed[]>([]);
  const [entryHasBlocking, setEntryHasBlocking] = useState<Record<number, boolean>>({});

  useEffect(() => {
    if (period && period !== selectedPeriod) {
      setSelectedPeriod(period);
    }
    // Intentionally only reacts to the incoming prop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period]);

  useEffect(() => {
    const handleOnline = () => setIsOffline(false);
    const handleOffline = () => setIsOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  /* ---- Dashboard numbers (period-scoped, authoritative) ---- */
  const fetchDashboard = useCallback(async (p: string) => {
    setLoading(true);
    setError(null);
    try {
      const resp = await api.dashboard.get(p);
      setData(resp);
      try {
        localStorage.setItem(
          `khatagst_dashboard_${p}`,
          JSON.stringify({ data: resp, timestamp: new Date().toISOString() })
        );
      } catch {
        /* storage disabled — non-fatal */
      }
    } catch (err: any) {
      console.error('Failed to load dashboard:', err);
      const cached = localStorage.getItem(`khatagst_dashboard_${p}`);
      if (cached) {
        try {
          const parsed = JSON.parse(cached);
          setData(parsed.data);
          setIsOffline(true);
          setOfflineLastUpdated(parsed.timestamp);
        } catch {
          setError(err.message || 'Unable to load dashboard data. Please retry.');
        }
      } else {
        setError(err.message || 'Unable to load dashboard data. Please retry.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  /* ---- Real entries for the time series ---- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const rows = await api.entries.list();
        if (!cancelled) setAllEntries(Array.isArray(rows) ? rows : []);
      } catch {
        if (!cancelled) setAllEntries([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /* ---- Real per-entry blocking status for the selected period ---- */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await api.validation.validate(selectedPeriod);
        if (cancelled) return;
        const map: Record<number, boolean> = {};
        (res?.entries || []).forEach((group) => {
          map[group.entry_id] = Boolean(group.has_blocking);
        });
        setEntryHasBlocking(map);
      } catch {
        if (!cancelled) setEntryHasBlocking({});
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedPeriod]);

  useEffect(() => {
    fetchDashboard(selectedPeriod);
  }, [selectedPeriod, fetchDashboard]);

  /* Push real compliance state to the shell (banners, dock badge). */
  useEffect(() => {
    if (!onMetaChange) return;
    const isDemo = allEntries.some(
      (entry) =>
        entry.is_demo === true ||
        (entry.invoice_no || '').toUpperCase().includes('DEMO') ||
        (entry.party_name || '').toUpperCase().includes('DEMO')
    );
    onMetaChange({
      isDemo,
      rateTableVersion: data?.rate_table?.version ?? null,
      ratesVerified: data ? !data.rate_table.has_unverified : false,
      blocking: data?.errors?.blocking ?? 0,
    });
  }, [allEntries, data, onMetaChange]);

  const handlePeriodChange = (newPeriod: string) => {
    if (!newPeriod || newPeriod.length < 7) return;
    setSelectedPeriod(newPeriod);
    if (onPeriodChange) onPeriodChange(newPeriod);
  };

  /* ---------------- formatters ---------------- */
  const formatInr = useCallback(
    (amount: number) =>
      new Intl.NumberFormat(language === 'hi' ? 'hi-IN' : 'en-IN', {
        maximumFractionDigits: 0,
      }).format(amount),
    [language]
  );

  const formatDate = useCallback(
    (dateStr: string) => {
      try {
        const d = new Date(dateStr);
        return d.toLocaleDateString(language === 'hi' ? 'hi-IN' : 'en-IN', {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        });
      } catch {
        return dateStr;
      }
    },
    [language]
  );

  const formatMonthLabel = useCallback(
    (periodStr: string, long = false) => {
      try {
        const [y, m] = periodStr.split('-').map(Number);
        const d = new Date(y, m - 1, 1);
        return d.toLocaleDateString(language === 'hi' ? 'hi-IN' : 'en-IN', {
          month: long ? 'long' : 'short',
          year: '2-digit',
        });
      } catch {
        return periodStr;
      }
    },
    [language]
  );

  /* ---------------- derived data (all real) ---------------- */

  const greetingText = useMemo(() => {
    const hour = new Date().getHours();
    const name =
      user?.business_name ||
      user?.email?.split('@')[0] ||
      (language === 'hi' ? 'व्यापारी' : 'Trader');
    if (hour < 12) return t('home.greetingMorning', { name });
    if (hour < 17) return t('home.greetingAfternoon', { name });
    return t('home.greetingEvening', { name });
  }, [user, language, t]);

  const schemeDisplay = useMemo(() => {
    if (data?.scheme) return data.scheme;
    const raw = String(user?.scheme || 'REGULAR').toUpperCase();
    if (raw.includes('COMP')) return 'Composition';
    if (raw.includes('QRMP')) return 'QRMP';
    return 'Regular';
  }, [data?.scheme, user?.scheme]);

  /** Months that actually contain entries (real data), always incl. current period. */
  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    allEntries.forEach((entry) => {
      if (entry.invoice_date && entry.invoice_date.length >= 7) {
        set.add(entry.invoice_date.slice(0, 7));
      }
    });
    set.add(selectedPeriod);
    return Array.from(set).sort();
  }, [allEntries, selectedPeriod]);

  /** Months covered by the selected chart range. */
  const rangeMonths = useMemo(() => {
    if (range === '1') return [selectedPeriod];
    if (range === '3') return monthSpan(shiftMonth(selectedPeriod, -2), selectedPeriod);
    if (range === '6') return monthSpan(shiftMonth(selectedPeriod, -5), selectedPeriod);
    // Indian financial year: April -> March
    const [y, m] = selectedPeriod.split('-').map(Number);
    const fyStartYear = m >= 4 ? y : y - 1;
    return monthSpan(ym(fyStartYear, 4), selectedPeriod);
  }, [range, selectedPeriod]);

  /** Entries within the active range window (real invoice dates). */
  const entriesInRange = useMemo(
    () =>
      allEntries.filter(
        (entry) =>
          entry.invoice_date &&
          rangeMonths.includes(entry.invoice_date.slice(0, 7))
      ),
    [allEntries, rangeMonths]
  );

  /** Activity series: per-day for one month, per-month for a range. */
  const activity = useMemo(() => {
    if (range === '1') {
      const [y, m] = selectedPeriod.split('-').map(Number);
      const daysInMonth = new Date(y, m, 0).getDate();
      const buckets = Array.from({ length: daysInMonth }, (_, i) => ({
        key: `${selectedPeriod}-${String(i + 1).padStart(2, '0')}`,
        label: String(i + 1),
        count: 0,
      }));
      const index = new Map(buckets.map((b, i) => [b.key, i]));
      entriesInRange.forEach((entry) => {
        const idx = index.get(entry.invoice_date as string);
        if (idx !== undefined) buckets[idx].count += 1;
      });
      return buckets;
    }
    const buckets = rangeMonths.map((p) => ({
      key: p,
      label: formatMonthLabel(p),
      count: 0,
    }));
    const index = new Map(buckets.map((b, i) => [b.key, i]));
    entriesInRange.forEach((entry) => {
      const idx = index.get((entry.invoice_date as string).slice(0, 7));
      if (idx !== undefined) buckets[idx].count += 1;
    });
    return buckets;
  }, [range, selectedPeriod, rangeMonths, entriesInRange, formatMonthLabel]);

  const heroCount = useMemo(() => {
    if (allEntries.length === 0) return data?.entries_total ?? 0;
    return activity.reduce((sum, point) => sum + point.count, 0);
  }, [allEntries.length, data?.entries_total, activity]);

  /** Trend badge only when a previous window of equal length has data. */
  const trend = useMemo(() => {
    if (allEntries.length === 0) return null;
    const span = rangeMonths.length;
    const prevMonths = monthSpan(
      shiftMonth(rangeMonths[0], -span),
      shiftMonth(rangeMonths[0], -1)
    );
    const prevTotal = allEntries.filter(
      (entry) =>
        entry.invoice_date && prevMonths.includes(entry.invoice_date.slice(0, 7))
    ).length;
    if (prevTotal === 0) return null;
    const pct = Math.round(((heroCount - prevTotal) / prevTotal) * 100);
    return pct === 0 ? { pct: 0, positive: true } : { pct, positive: pct > 0 };
  }, [allEntries, rangeMonths, heroCount]);

  /** Sparklines: last 14 buckets of the window, validated vs issues. */
  const sparks = useMemo(() => {
    const limited = activity.slice(-14);
    return limited.map((point) => {
      const bucketEntries = allEntries.filter((entry) => {
        if (!entry.invoice_date) return false;
        const key =
          range === '1' ? entry.invoice_date : entry.invoice_date.slice(0, 7);
        return key === point.key;
      });
      let validated = 0;
      let issues = 0;
      bucketEntries.forEach((entry) => {
        const status = entryHasBlocking[entry.id];
        if (status === true) issues += 1;
        else if (status === false) validated += 1;
      });
      return {
        key: point.key,
        total: point.count,
        validated,
        issues,
        known: validated + issues > 0,
      };
    });
  }, [activity, allEntries, entryHasBlocking, range]);

  const sparkTotals = useMemo(
    () =>
      sparks.reduce(
        (acc, s) => ({
          validated: acc.validated + s.validated,
          issues: acc.issues + s.issues,
          known: acc.known || s.known,
        }),
        { validated: 0, issues: 0, known: false }
      ),
    [sparks]
  );

  /** Status tiles — exact counts from real validation groups. */
  const statusCounts = useMemo(() => {
    const ids = Object.keys(entryHasBlocking);
    if (ids.length === 0) return null;
    let validated = 0;
    let pending = 0;
    ids.forEach((id) => {
      if (entryHasBlocking[Number(id)]) pending += 1;
      else validated += 1;
    });
    return { validated, pending };
  }, [entryHasBlocking]);

  const recentEntries = useMemo(
    () =>
      allEntries
        .filter(
          (entry) => entry.invoice_date && entry.invoice_date.slice(0, 7) === selectedPeriod
        )
        .sort((a, b) => (a.invoice_date as string) < (b.invoice_date as string) ? 1 : -1)
        .slice(0, 6),
    [allEntries, selectedPeriod]
  );

  const hasChartData = allEntries.length > 0 && activity.some((p) => p.count > 0);
  const lastPoint = activity.length > 0 ? activity[activity.length - 1] : null;

  /* ---------------- interactions ---------------- */
  const handleNextAction = () => {
    if (!data) return;
    const key = data.next_action.key;
    if (key === 'scan_first_bill') onNavigateToScan();
    else if (key === 'review_entries') onNavigateToReview(undefined, 'all');
    else if (key === 'fix_blocking_errors') onNavigateToReview(undefined, 'blocking');
    else if (key === 'export_return') onNavigateToExport();
    else onNavigateToReview(undefined, 'all');
  };

  const nextActionButtonLabel = useMemo(() => {
    if (!data) return t('home.reviewEntries', { count: '' });
    const { key, params } = data.next_action;
    if (key === 'scan_first_bill') return t('home.scanFirstBill');
    if (key === 'review_entries') return t('home.reviewEntries', { count: params?.count ?? '' });
    if (key === 'fix_blocking_errors')
      return t('home.fixBlockingErrors', { count: params?.count ?? data.errors.blocking });
    if (key === 'export_return') return t('home.exportReturn');
    return t('home.reviewEntries', { count: '' });
  }, [data, t]);

  const heroDescription = useMemo(() => {
    if (!data || data.entries_total === 0) return t('home.noEntriesHero');
    if (data.errors.blocking > 0)
      return t('home.blockingSummary', { count: data.errors.blocking });
    return t('home.allClear');
  }, [data, t]);

  const getDaysRemainingInfo = useCallback(
    (dueDateStr: string, verified: boolean) => {
      try {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const due = new Date(dueDateStr);
        due.setHours(0, 0, 0, 0);
        const diffDays = Math.ceil((due.getTime() - today.getTime()) / 86400000);
        if (diffDays === 0) return { label: t('home.today'), isOverdue: false };
        if (diffDays < 0) return { label: t('home.overdue'), isOverdue: verified };
        return { label: t('home.daysRemaining', { days: diffDays }), isOverdue: false };
      } catch {
        return { label: dueDateStr, isOverdue: false };
      }
    },
    [t]
  );

  const formatRuleMessage = useCallback(
    (issue: TopIssueOut) => {
      if (issue.rule_id === 'R01') {
        return language === 'hi'
          ? 'जीएसटीआईएन चेक डिजिट मेल नहीं खाता। बिल पर नंबर पुनः जांचें।'
          : "The GSTIN check digit doesn't match. Re-check the number on the bill.";
      }
      if (issue.rule_id === 'R02') {
        return language === 'hi'
          ? 'कर गणना (मूल्य × दर) मेल नहीं खाती।'
          : 'Tax arithmetic (taxable value × rate) does not match taxes.';
      }
      if (issue.rule_id === 'R03') {
        return language === 'hi'
          ? 'आपूर्ति स्थान राज्य के अनुसार आईजीएसटी या सीजीएसटी/एसजीएसटी की पुष्टि करें।'
          : 'Place of supply mismatch: confirm IGST vs CGST/SGST based on state.';
      }
      if (issue.rule_id === 'R04') {
        return language === 'hi'
          ? 'दर ड्राफ्ट तालिका से भिन्न है। दर की पुष्टि करें।'
          : 'Rate differs from statutory schedule. Confirm rate.';
      }
      return t(issue.message_key) || `${issue.rule_id}: Issue detected`;
    },
    [language, t]
  );

  const rangeOptions = useMemo(
    () => [
      { value: '1', label: t('dashboard.rangeThisMonth') },
      { value: '3', label: t('dashboard.rangeLast3') },
      { value: '6', label: t('dashboard.rangeLast6') },
      { value: 'fy', label: t('dashboard.rangeThisFy') },
    ],
    [t]
  );

  const readinessPct = data?.readiness_pct ?? 0;
  const radius = 34;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (readinessPct / 100) * circumference;

  /* ---------------- render ---------------- */
  return (
    <div className="flex flex-col gap-8">
      {/* Offline notice */}
      {isOffline ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-row border-[1.5px] border-ink bg-warn-tint px-4 py-2.5"
        >
          <WifiOff className="h-4 w-4 shrink-0 text-warning-text" aria-hidden="true" />
          <span className="text-[13px] font-medium text-ink">
            {offlineLastUpdated
              ? t('home.offlineBadge', { time: formatDate(offlineLastUpdated) })
              : t('home.offlineBadge', { time: 'recently' })}
          </span>
        </div>
      ) : null}

      {/* ---------- Greeting + period controls ---------- */}
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div className="min-w-0">
          <h2 className="text-section-title text-ink nb-safe-text">{greetingText}</h2>
          <p className="mt-1 text-[14px] text-muted">
            <span className="font-semibold text-ink">{schemeDisplay}</span> scheme
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="nb-pill nb-hover flex items-center gap-2 border-[1.5px] border-ink bg-white px-3 py-1.5">
            <Calendar className="h-4 w-4 shrink-0 text-ink" aria-hidden="true" />
            <label htmlFor="home-period-input" className="sr-only">
              Filing period
            </label>
            <input
              id="home-period-input"
              type="month"
              aria-label="Filing Period"
              value={selectedPeriod}
              onChange={(e) => handlePeriodChange(e.target.value)}
              className="border-0 bg-transparent text-[13px] font-semibold text-ink outline-none"
            />
          </div>
          <Dropdown
            label={t('dashboard.rangeLabel')}
            srOnlyLabel
            value={range}
            options={rangeOptions}
            onChange={(value) => setRange(value as RangeKey)}
          />
        </div>
      </div>

      {/* ---------- Month pills from real data ---------- */}
      {availableMonths.length > 1 ? (
        <div className="nb-scroll-x -mt-3 flex items-center gap-2 pb-1">
          {availableMonths.map((month) => {
            const isActive = month === selectedPeriod;
            return (
              <button
                key={month}
                type="button"
                onClick={() => handlePeriodChange(month)}
                aria-pressed={isActive}
                className={cn(
                  'shrink-0 rounded-pill border-[1.5px] border-ink px-3.5 py-1.5 text-[13px] font-semibold transition-colors',
                  isActive
                    ? 'bg-ink text-white'
                    : 'bg-white text-ink hover:bg-green-tint'
                )}
                style={isActive ? { boxShadow: '3px 3px 0 var(--shadow)' } : undefined}
              >
                {formatMonthLabel(month)}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* ---------- Loading ---------- */}
      {loading && !data ? (
        <div className="flex flex-col gap-5" aria-label="Loading dashboard">
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
            <Skeleton className="h-[132px]" />
            <Skeleton className="h-[132px]" />
            <Skeleton className="h-[132px]" />
          </div>
          <Skeleton className="h-[360px]" />
        </div>
      ) : null}

      {/* ---------- Error ---------- */}
      {error && !data ? (
        <Card padding="lg" className="text-center">
          <AlertOctagon className="mx-auto h-8 w-8 text-danger" aria-hidden="true" />
          <p className="mt-2 text-[14px] font-semibold text-ink">{error}</p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            <Button variant="primary" onClick={() => fetchDashboard(selectedPeriod)}>
              {t('home.retry')}
            </Button>
            {onOpenAuth ? (
              <Button variant="secondary" onClick={onOpenAuth}>
                {t('nav.logIn')}
              </Button>
            ) : null}
          </div>
        </Card>
      ) : null}

      {data ? (
        <>
          {/* ---------- Legend ---------- */}
          <Legend
            items={[
              { kind: 'ok', label: t('dashboard.legendValidated') },
              { kind: 'total', label: t('dashboard.legendTotal') },
              { kind: 'pending', label: t('dashboard.legendPending') },
            ]}
          />

          {/* ---------- Stat tiles ---------- */}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <StatTile
              tone="green"
              label={t('dashboard.validated')}
              value={statusCounts ? statusCounts.validated : '—'}
              icon={<ShieldCheck className="h-5 w-5" aria-hidden="true" />}
              ariaLabel={`${t('dashboard.validated')}: ${statusCounts ? statusCounts.validated : '—'}`}
              onClick={() => onNavigateToReview(undefined, 'validated')}
            />
            <StatTile
              tone="lavender"
              label={t('dashboard.pending')}
              value={statusCounts ? statusCounts.pending : '—'}
              icon={<Clock3 className="h-5 w-5" aria-hidden="true" />}
              ariaLabel={`${t('dashboard.pending')}: ${statusCounts ? statusCounts.pending : '—'}`}
              onClick={() => onNavigateToReview(undefined, 'blocking')}
            />
            <StatTile
              tone="ink"
              label={t('dashboard.totalTransactions')}
              value={data.entries_total}
              icon={<Layers className="h-5 w-5" aria-hidden="true" />}
              ariaLabel={`${t('dashboard.totalTransactions')}: ${data.entries_total}`}
              onClick={() => onNavigateToReview(undefined, 'all')}
            />
            <StatTile
              tone="plain"
              label={t('dashboard.issuesTile')}
              value={data.errors.blocking + data.errors.warning}
              icon={<AlertOctagon className="h-5 w-5 text-danger" aria-hidden="true" />}
              ariaLabel={`${t('dashboard.issuesTile')}: ${data.errors.blocking + data.errors.warning}`}
              onClick={() => onNavigateToReview(undefined, 'blocking')}
            />
          </div>

          {/* ---------- Hero analytics card ---------- */}
          <section
            aria-label={t('dashboard.activityTitle')}
            className="nb-hero p-6 md:p-8"
          >
            <div className="relative z-10 flex flex-col gap-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-[13px] font-medium text-white/70">
                    {t('dashboard.activityTitle')}
                  </p>
                  <p className="mt-1 text-stat-xl text-green tracking-tight">{heroCount}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <span className="text-[13px] text-white/70">
                      {t('dashboard.entriesInRange')}
                    </span>
                    {trend ? (
                      <span className="inline-flex items-center gap-1 rounded-pill border-[1.5px] border-green bg-green/15 px-2 py-0.5 text-[12px] font-semibold text-green">
                        <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
                        {trend.pct === 0
                          ? t('dashboard.trendFlat')
                          : t('dashboard.trendUp', { pct: trend.pct > 0 ? trend.pct : trend.pct })}
                      </span>
                    ) : null}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <Badge tone="neutral" className="border-green bg-transparent text-green">
                    {formatMonthLabel(selectedPeriod, true)}
                  </Badge>
                </div>
              </div>

              {/* Line chart */}
              <div className="h-[180px] w-full md:h-[220px]">
                {hasChartData ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={activity} margin={{ top: 24, right: 16, bottom: 0, left: 8 }}>
                      <XAxis
                        dataKey="label"
                        tickLine={false}
                        axisLine={false}
                        interval="preserveStartEnd"
                        minTickGap={24}
                        tick={{ fill: '#C9C9C9', fontSize: 11 }}
                      />
                      <YAxis hide />
                      <Tooltip
                        cursor={{ stroke: 'rgba(255,255,255,0.25)', strokeWidth: 1 }}
                        contentStyle={{
                          background: '#FFFFFF',
                          border: '1.5px solid #0B0B0B',
                          borderRadius: 12,
                          boxShadow: '4px 4px 0 #6B6B6B',
                          fontSize: 12,
                          color: '#0B0B0B',
                        }}
                        labelStyle={{ color: '#0B0B0B', fontWeight: 600 }}
                        formatter={(value: any) => [value, t('dashboard.totalTransactions')]}
                      />
                      <Line
                        type="monotone"
                        dataKey="count"
                        stroke={GREEN}
                        strokeWidth={3}
                        dot={false}
                        activeDot={{ r: 5, fill: GREEN, stroke: '#0B0B0B', strokeWidth: 2 }}
                        isAnimationActive={false}
                      />
                      {lastPoint ? (
                        <ReferenceDot
                          x={lastPoint.label}
                          y={lastPoint.count}
                          r={5}
                          fill={GREEN}
                          stroke={GREEN}
                          strokeOpacity={0.28}
                          strokeWidth={10}
                          label={{
                            value: String(lastPoint.count),
                            position: 'top',
                            fill: GREEN,
                            fontSize: 12,
                            fontWeight: 700,
                          }}
                        />
                      ) : null}
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <div className="flex h-full flex-col items-center justify-center gap-3 rounded-row border-[1.5px] border-dashed border-white/30 px-4 text-center">
                    <TrendingUp className="h-6 w-6 text-white/40" aria-hidden="true" />
                    <p className="text-[13px] text-white/70 nb-safe-text">
                      {t('dashboard.noEntriesYet')}
                    </p>
                    <Button variant="accent" size="sm" onClick={onNavigateToScan}>
                      <Camera className="h-4 w-4" aria-hidden="true" />
                      {t('dashboard.uploadInvoice')}
                    </Button>
                  </div>
                )}
              </div>

              {/* Sparklines */}
              <div className="grid grid-cols-2 gap-5 border-t border-white/15 pt-5">
                <SparkBar
                  label={t('dashboard.sparkValidated')}
                  value={sparkTotals.known ? sparkTotals.validated : '—'}
                  bars={sparks.map((s) => s.validated)}
                  max={Math.max(1, ...sparks.map((s) => s.validated))}
                  colour={GREEN}
                />
                <SparkBar
                  label={t('dashboard.sparkIssues')}
                  value={sparkTotals.known ? sparkTotals.issues : '—'}
                  bars={sparks.map((s) => s.issues)}
                  max={Math.max(1, ...sparks.map((s) => s.issues))}
                  colour={LAVENDER}
                />
              </div>
            </div>
          </section>

          {/* ---------- Return readiness ---------- */}
          <section
            aria-label={t('readiness.title')}
            className="nb-card flex flex-col items-start gap-5 p-6 md:flex-row md:items-center md:justify-between"
          >
            <div className="min-w-0">
              <h3 className="text-[18px] font-bold text-ink">{t('readiness.title')}</h3>
              <p className="mt-1 text-[14px] text-muted nb-safe-text">{heroDescription}</p>
              <div className="mt-4">
                <Button variant="primary" onClick={handleNextAction}>
                  <span>{nextActionButtonLabel}</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              </div>
            </div>

            <div className="relative h-[88px] w-[88px] shrink-0 self-center">
              <svg className="h-full w-full -rotate-90" viewBox="0 0 88 88" aria-hidden="true">
                <circle
                  cx="44"
                  cy="44"
                  r={radius}
                  style={{ stroke: 'var(--lavender)', opacity: 0.28 }}
                  strokeWidth={8}
                  fill="transparent"
                />
                <circle
                  cx="44"
                  cy="44"
                  r={radius}
                  style={{ stroke: 'var(--lavender)' }}
                  strokeWidth={8}
                  strokeDasharray={circumference}
                  strokeDashoffset={dashOffset}
                  strokeLinecap="round"
                  fill="transparent"
                />
              </svg>
              <div className="absolute inset-0 flex items-center justify-center">
                <span className="text-[20px] font-bold text-ink">{readinessPct}%</span>
              </div>
            </div>
          </section>

          {/* ---------- Period totals (financial) ---------- */}
          <section aria-label={t('dashboard.totalsTitle')} className="flex flex-col gap-3">
            <SectionHeader
              title={t('dashboard.totalsTitle')}
              description={t('home.totalsDisclaimer')}
            />
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <Card padding="md" className="flex flex-col gap-1">
                <span className="text-[13px] font-medium text-muted">{t('home.sales')}</span>
                <span className="text-stat-lg text-ink">₹{formatInr(data.totals.sales)}</span>
                {data.totals.excluded_entries > 0 ? (
                  <span className="text-[12px] text-warning-text">
                    {t('home.excludedNotice', { count: data.totals.excluded_entries })}
                  </span>
                ) : null}
              </Card>
              <Card padding="md" className="flex flex-col gap-1">
                <span className="text-[13px] font-medium text-muted">
                  {t('home.taxCollected')}
                </span>
                <span className="text-stat-lg text-ink">
                  ₹{formatInr(data.totals.tax_collected)}
                </span>
                {data.totals.excluded_entries > 0 ? (
                  <span className="text-[12px] text-warning-text">
                    {t('home.excludedNotice', { count: data.totals.excluded_entries })}
                  </span>
                ) : null}
              </Card>
              <Card padding="md" className="flex flex-col gap-1">
                <span className="text-[13px] font-medium text-muted">
                  {t('home.purchasesItc')}
                </span>
                <span className="text-stat-lg text-ink">
                  ₹{formatInr(data.totals.purchases_itc)}
                </span>
                {data.totals.excluded_entries > 0 ? (
                  <span className="text-[12px] text-warning-text">
                    {t('home.excludedNotice', { count: data.totals.excluded_entries })}
                  </span>
                ) : null}
              </Card>
            </div>
          </section>

          {/* ---------- Empty period ---------- */}
          {data.entries_total === 0 ? (
            <Card padding="lg" className="text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border-[1.5px] border-ink bg-green-tint">
                <FileText className="h-6 w-6 text-ink" aria-hidden="true" />
              </div>
              <p className="mt-3 text-[14px] font-semibold text-ink nb-safe-text">
                {t('home.emptyState', { period: selectedPeriod })}
              </p>
              <div className="mt-4 flex justify-center">
                <Button variant="accent" onClick={onNavigateToScan}>
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  {t('home.scanBill')}
                </Button>
              </div>
            </Card>
          ) : null}

          {/* ---------- Issues + Reports (two columns) ---------- */}
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <section aria-label={t('home.needsAttention')} className="flex flex-col gap-3">
              <SectionHeader
                title={t('home.needsAttention')}
                description={t('dashboard.issuesByType')}
                right={
                  data.errors.blocking > 0 ? (
                    <Badge tone="danger">{`${data.errors.blocking} ${t('dashboard.statusIssue')}`}</Badge>
                  ) : null
                }
              />
              {data.top_issues.length === 0 ? (
                <RowItem className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-ok-text" aria-hidden="true" />
                  <span className="text-[13px] font-medium text-ink">{t('home.noIssues')}</span>
                </RowItem>
              ) : (
                <RowGroup>
                  {data.top_issues.map((issue) => (
                    <RowItem key={issue.rule_id} className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-start gap-2.5">
                        <Badge
                          tone={issue.rule_id === 'R01' || issue.rule_id === 'R02' ? 'danger' : 'warn'}
                          className="shrink-0"
                        >
                          {issue.rule_id === 'R01' || issue.rule_id === 'R02'
                            ? 'Blocking'
                            : 'Warning'}
                        </Badge>
                        <div className="min-w-0">
                          <p className="text-[13px] font-medium text-ink nb-safe-text">
                            {formatRuleMessage(issue)}
                          </p>
                          <span className="text-[12px] text-muted">
                            {issue.rule_id} • {issue.count} affected
                          </span>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="secondary"
                        aria-label={`Fix issue ${issue.rule_id}`}
                        onClick={() => onNavigateToReview(issue.first_entry_id ?? undefined, 'blocking')}
                      >
                        {t('home.fixAction')}
                      </Button>
                    </RowItem>
                  ))}
                </RowGroup>
              )}
            </section>

            <section aria-label={t('dashboard.reportsExports')} className="flex flex-col gap-3">
              <SectionHeader
                title={t('dashboard.reportsExports')}
                description={t('dashboard.reportsDesc')}
              />
              <RowGroup>
                <RowItem className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-ink">{t('dashboard.rateTable')}</p>
                    <p className="text-[12px] text-muted nb-safe-text">
                      {t('banner.ratesChip', { version: data.rate_table.version })}
                    </p>
                  </div>
                  <Badge tone={data.rate_table.has_unverified ? 'warn' : 'ok'}>
                    {data.rate_table.has_unverified
                      ? t('banner.unverifiedChip')
                      : t('banner.verified')}
                  </Badge>
                </RowItem>
                <RowItem
                  onClick={onNavigateToExport}
                  ariaLabel={t('dashboard.openExports')}
                  className="flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="text-[13px] font-semibold text-ink">{t('nav.export')}</p>
                    <p className="text-[12px] text-muted">
                      {t('home.exportReturn')} · {formatMonthLabel(selectedPeriod, true)}
                    </p>
                  </div>
                  <ArrowUpRight className="h-4 w-4 shrink-0 text-ink" aria-hidden="true" />
                </RowItem>
              </RowGroup>
            </section>
          </div>

          {/* ---------- Recent entries (row-style table) ---------- */}
          <section aria-label={t('dashboard.recentEntries')} className="flex flex-col gap-3">
            <SectionHeader
              title={t('dashboard.recentEntries')}
              description={`${formatMonthLabel(selectedPeriod, true)}`}
              right={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => onNavigateToReview(undefined, 'all')}
                >
                  {t('dashboard.viewFullList')}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
              }
            />

            {/* Column labels (desktop only) */}
            <div className="hidden grid-cols-[1fr_1.4fr_1fr_1.2fr_0.9fr_0.8fr] gap-3 px-4 text-[12px] font-bold uppercase tracking-wide text-muted lg:grid">
              <span>{t('dashboard.colDate')}</span>
              <span>{t('dashboard.colParty')}</span>
              <span>{t('dashboard.colInvoice')}</span>
              <span>{t('dashboard.colGstin')}</span>
              <span className="text-right">{t('dashboard.colAmount')}</span>
              <span className="text-right">{t('dashboard.colStatus')}</span>
            </div>

            {recentEntries.length === 0 ? (
              <RowItem>
                <span className="text-[13px] text-muted">{t('home.noUploads')}</span>
              </RowItem>
            ) : (
              <RowGroup>
                {recentEntries.map((entry) => {
                  const status = entryHasBlocking[entry.id];
                  return (
                    <RowItem
                      key={entry.id}
                      onClick={() => onNavigateToReview(entry.id, 'all')}
                      ariaLabel={`${entry.party_name || entry.invoice_no || entry.id}`}
                      className="grid grid-cols-1 gap-2 lg:grid-cols-[1fr_1.4fr_1fr_1.2fr_0.9fr_0.8fr] lg:items-center lg:gap-3"
                    >
                      <div className="flex items-center justify-between gap-2 lg:block">
                        <span className="text-[12px] text-muted lg:hidden">{t('dashboard.colDate')}</span>
                        <span className="text-[13px] font-medium text-ink">
                          {entry.invoice_date ? formatDate(entry.invoice_date) : '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 lg:block">
                        <span className="text-[12px] text-muted lg:hidden">{t('dashboard.colParty')}</span>
                        <span className="text-[13px] font-semibold text-ink nb-safe-text">
                          {entry.party_name || '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 lg:block">
                        <span className="text-[12px] text-muted lg:hidden">{t('dashboard.colInvoice')}</span>
                        <span className="text-[13px] text-ink nb-safe-text">
                          {entry.invoice_no || '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 lg:block">
                        <span className="text-[12px] text-muted lg:hidden">{t('dashboard.colGstin')}</span>
                        <span className="text-[13px] text-ink nb-safe-text">
                          {entry.party_gstin || '—'}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 lg:block lg:text-right">
                        <span className="text-[12px] text-muted lg:hidden">{t('dashboard.colAmount')}</span>
                        <span className="text-[13px] font-semibold text-ink">
                          ₹{formatInr(Number(entry.total ?? 0))}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 lg:justify-end">
                        <span className="text-[12px] text-muted lg:hidden">{t('dashboard.colStatus')}</span>
                        {status === true ? (
                          <Badge tone="danger">{t('dashboard.statusIssue')}</Badge>
                        ) : status === false ? (
                          <Badge tone="ok">{t('dashboard.statusValidated')}</Badge>
                        ) : (
                          <Badge tone="neutral">{t('dashboard.statusPending')}</Badge>
                        )}
                      </div>
                    </RowItem>
                  );
                })}
              </RowGroup>
            )}
          </section>

          {/* ---------- Upcoming filing dates ---------- */}
          <section aria-label={t('home.upcomingDates')} className="flex flex-col gap-3">
            <SectionHeader title={t('home.upcomingDates')} />
            {data.deadlines.length === 0 ? (
              <RowItem>
                <span className="text-[13px] text-muted">—</span>
              </RowItem>
            ) : (
              <RowGroup>
                {data.deadlines.map((dl: DeadlineOut) => {
                  const daysInfo = getDaysRemainingInfo(dl.due_date, dl.verified);
                  return (
                    <RowItem key={dl.return_type} className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[14px] font-bold text-ink">{dl.return_type}</span>
                          {!dl.verified ? (
                            <Badge tone="warn">{t('home.unverifiedDate')}</Badge>
                          ) : null}
                        </div>
                        <p className="mt-0.5 text-[12px] text-muted">
                          {t('dashboard.colDate')}: {formatDate(dl.due_date)}
                        </p>
                      </div>
                      <Badge tone={daysInfo.isOverdue ? 'danger' : 'neutral'}>
                        {daysInfo.label}
                      </Badge>
                    </RowItem>
                  );
                })}
              </RowGroup>
            )}
          </section>

          {/* ---------- Recent uploads ---------- */}
          <section aria-label={t('home.recentUploads')} className="flex flex-col gap-3">
            <SectionHeader title={t('home.recentUploads')} />
            {data.recent_documents.length === 0 ? (
              <RowItem>
                <span className="text-[13px] text-muted">{t('home.noUploads')}</span>
              </RowItem>
            ) : (
              <RowGroup>
                {data.recent_documents.map((doc) => (
                  <RowItem
                    key={doc.id}
                    onClick={() => onNavigateToReview(undefined, 'all')}
                    ariaLabel={`${doc.doc_type} ${doc.id}`}
                    className="flex items-center justify-between gap-3"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FileText className="h-4 w-4 shrink-0 text-ink" aria-hidden="true" />
                      <div className="min-w-0">
                        <p className="text-[13px] font-semibold text-ink">
                          {doc.doc_type} #{doc.id}
                        </p>
                        <p className="text-[12px] text-muted">{formatDate(doc.uploaded_at)}</p>
                      </div>
                    </div>
                    <Badge
                      tone={
                        doc.status === 'Extracted'
                          ? 'ok'
                          : doc.status === 'Failed'
                          ? 'danger'
                          : 'warn'
                      }
                    >
                      {doc.status === 'Extracted'
                        ? t('home.statusExtracted')
                        : doc.status === 'Failed'
                        ? t('home.statusFailed')
                        : t('home.statusNeedsReview')}
                    </Badge>
                  </RowItem>
                ))}
              </RowGroup>
            )}
          </section>

          <p className="pb-2 text-center text-[12px] text-muted">
            {t('home.footerNote')}
          </p>
        </>
      ) : null}
    </div>
  );
};

/* ------------------------------------------------------------
   SparkBar — 12–16 thin rounded bars, driven by real counts
   ------------------------------------------------------------ */
const SparkBar: React.FC<{
  label: string;
  value: string | number;
  bars: number[];
  max: number;
  colour: string;
}> = ({ label, value, bars, max, colour }) => {
  const visible = bars.slice(-14);
  return (
    <div className="flex flex-col gap-2">
      <span className="text-[22px] font-bold leading-none text-white">{value}</span>
      <span className="text-[12px] text-white/70">{label}</span>
      <div className="mt-1 flex h-10 items-end gap-[3px]" aria-hidden="true">
        {visible.length === 0
          ? Array.from({ length: 12 }).map((_, i) => (
              <span
                key={i}
                className="w-[6px] rounded-t-[3px] bg-white/15"
                style={{ height: '6px' }}
              />
            ))
          : visible.map((count, i) => (
              <span
                key={i}
                className="w-[6px] shrink-0 rounded-t-[3px]"
                style={{
                  height: `${Math.max(6, Math.round((count / max) * 40))}px`,
                  backgroundColor: count > 0 ? colour : 'rgba(255,255,255,0.18)',
                }}
              />
            ))}
      </div>
    </div>
  );
};
