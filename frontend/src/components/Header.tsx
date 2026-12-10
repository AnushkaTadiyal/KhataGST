import React from 'react';
import { Languages, LogOut, Search, Settings, UserCircle, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useTranslation } from '../i18n/I18nContext';
import { IconButton, cn } from './ui';
import type { NavTab } from './BottomNav';

interface HeaderProps {
  title?: string;
  subtitle?: string;
  activeTab?: NavTab;
  onSelectTab?: (tab: NavTab) => void;
  onOpenProfile?: () => void;
  onSearch?: (term: string) => void;
  blockingCount?: number;
}

const TAB_ORDER: NavTab[] = ['home', 'scan', 'review', 'summary', 'export'];

export const Header: React.FC<HeaderProps> = ({
  title = 'KhataGST',
  subtitle,
  activeTab,
  onSelectTab,
  onOpenProfile,
  onSearch,
  blockingCount = 0,
}) => {
  const { user, logout } = useAuth();
  const { t, language, toggleLanguage } = useTranslation();
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [term, setTerm] = React.useState('');
  const menuRef = React.useRef<HTMLDivElement | null>(null);

  const handleToggleLang = () => {
    try {
      toggleLanguage();
    } catch (e) {
      console.warn('Failed to persist language in storage:', e);
    }
  };

  /* Close the avatar menu on outside click / Escape */
  React.useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    if (!onSearch) return;
    onSearch(term.trim());
  };

  const clearSearch = () => {
    setTerm('');
    if (onSearch) onSearch('');
  };

  const brandName = user?.business_name || user?.gstin || user?.email;

  return (
    <header className="sticky top-0 z-40 bg-bg/95 backdrop-blur-sm">
      <div className="mx-auto w-full max-w-[1280px] px-4 pt-4 md:px-6 md:pt-5">
        {/* ---- Title row ---- */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-page-title text-ink nb-safe-text leading-tight">{title}</h1>
            {subtitle ? (
              <p className="mt-1 text-[13px] text-muted nb-safe-text">{subtitle}</p>
            ) : brandName ? (
              <p className="mt-1 text-[13px] text-muted nb-safe-text">{brandName}</p>
            ) : null}
          </div>

          {/* Right cluster: language toggle + avatar menu (search lives below on mobile) */}
          <div className="flex shrink-0 items-center gap-2">
            <div className="hidden md:block">
              {onSearch ? (
                <form onSubmit={submitSearch} role="search">
                  <div className="nb-pill nb-hover flex items-center gap-2 border-[1.5px] border-ink bg-white pl-3 pr-1 py-1">
                    <Search className="h-4 w-4 shrink-0 text-ink" aria-hidden="true" />
                    <input
                      type="search"
                      value={term}
                      onChange={(e) => setTerm(e.target.value)}
                      placeholder={t('nav.searchPlaceholder')}
                      aria-label={t('nav.searchPlaceholder')}
                      className="w-36 lg:w-52 border-0 bg-transparent text-[13px] text-ink outline-none placeholder:text-muted"
                    />
                    {term ? (
                      <button
                        type="button"
                        onClick={clearSearch}
                        aria-label={t('nav.clearSearch')}
                        className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:text-ink"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    ) : null}
                  </div>
                </form>
              ) : null}
            </div>

            <IconButton
              label="Toggle language between English and Hindi"
              onClick={handleToggleLang}
              active={language === 'hi'}
            >
              <Languages className="h-[18px] w-[18px]" aria-hidden="true" />
            </IconButton>

            {onOpenProfile ? (
              <div className="relative" ref={menuRef}>
                <button
                  type="button"
                  onClick={() => setMenuOpen((prev) => !prev)}
                  aria-haspopup="menu"
                  aria-expanded={menuOpen}
                  aria-label={user ? 'Open account menu' : 'Log in / Register'}
                  className={cn(
                    'nb-pill nb-hover flex h-11 items-center gap-1.5 border-[1.5px] border-ink px-2.5',
                    menuOpen ? 'bg-green text-ink' : 'bg-white text-ink'
                  )}
                >
                  <UserCircle className="h-5 w-5" aria-hidden="true" />
                  <span className="hidden text-[13px] font-semibold lg:inline">
                    {user ? t('nav.account') : t('nav.logIn')}
                  </span>
                </button>

                {menuOpen ? (
                  <div
                    role="menu"
                    aria-label={t('nav.accountMenu')}
                    className="nb-card absolute right-0 top-[52px] z-50 w-56 overflow-hidden p-1.5"
                  >
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenProfile();
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-ink hover:bg-green-tint"
                    >
                      <Settings className="h-4 w-4" aria-hidden="true" />
                      {t('nav.profileSettings')}
                    </button>

                    {user ? (
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setMenuOpen(false);
                          try {
                            logout();
                          } catch (e) {
                            console.warn('Failed to log out:', e);
                          }
                        }}
                        className="flex w-full items-center gap-2 rounded-xl px-3 py-2.5 text-left text-[13px] font-medium text-ink hover:bg-danger-tint"
                      >
                        <LogOut className="h-4 w-4" aria-hidden="true" />
                        {t('nav.logOut')}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {/* ---- Search (full width on mobile) ---- */}
        {onSearch ? (
          <form onSubmit={submitSearch} role="search" className="mt-3 md:hidden">
            <div className="nb-pill nb-hover flex items-center gap-2 border-[1.5px] border-ink bg-white pl-3 pr-1 py-1">
              <Search className="h-4 w-4 shrink-0 text-ink" aria-hidden="true" />
              <input
                type="search"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder={t('nav.searchPlaceholder')}
                aria-label={t('nav.searchPlaceholder')}
                className="flex-1 border-0 bg-transparent text-[13px] text-ink outline-none placeholder:text-muted"
              />
              {term ? (
                <button
                  type="button"
                  onClick={clearSearch}
                  aria-label={t('nav.clearSearch')}
                  className="flex h-8 w-8 items-center justify-center rounded-full text-muted hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              ) : null}
            </div>
          </form>
        ) : null}

        {/* ---- Tabs (desktop navigation) ---- */}
        {activeTab && onSelectTab ? (
          <nav
            aria-label={t('nav.main')}
            className="mt-3 hidden border-b-[1.5px] border-ink lg:block"
          >
            <ul className="flex items-end gap-1">
              {TAB_ORDER.map((tab) => {
                const isActive = activeTab === tab;
                return (
                  <li key={tab}>
                    <button
                      type="button"
                      onClick={() => onSelectTab(tab)}
                      aria-current={isActive ? 'page' : undefined}
                      className={cn(
                        'relative -mb-[1.5px] flex items-center gap-2 border-b-[3px] px-3 pb-2.5 pt-1 text-[14px] transition-colors',
                        isActive
                          ? 'border-green font-bold text-ink'
                          : 'border-transparent font-medium text-muted hover:text-ink'
                      )}
                    >
                      <span>{t(`nav.${tab}`)}</span>
                      {tab === 'review' && blockingCount > 0 ? (
                        <span className="nb-badge nb-badge-danger px-1.5 py-0.5 text-[11px]">
                          {blockingCount}
                        </span>
                      ) : null}
                    </button>
                  </li>
                );
              })}
            </ul>
          </nav>
        ) : (
          <div className="mt-3 hidden border-b-[1.5px] border-ink lg:block" />
        )}
      </div>
    </header>
  );
};
