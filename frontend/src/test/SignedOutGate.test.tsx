import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { App } from '../App';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  BASE_URL: '/api/v1',
  // ColdStartBanner subscribes to this, so the mock must expose it.
  onColdStartChange: () => () => {},
  api: {
    auth: {
      login: vi.fn(),
      register: vi.fn(),
      getMe: vi.fn(),
      updateMe: vi.fn(),
      logout: vi.fn(),
    },
    dashboard: { get: vi.fn() },
    validation: { summary: vi.fn(), counts: vi.fn(), validate: vi.fn() },
    entries: { list: vi.fn(), create: vi.fn(), update: vi.fn(), seedDemo: vi.fn() },
    documents: { upload: vi.fn(), extract: vi.fn(), getEntries: vi.fn() },
    assistant: { query: vi.fn(), suggestions: vi.fn() },
    export: { download: vi.fn() },
  },
  ApiError: class ApiError extends Error {},
}));

const TOKEN_KEY = 'khatagst_token';
const OWNER = {
  id: 1,
  email: 'owner@shop.com',
  business_name: 'Sharma Kirana',
  scheme: 'REGULAR',
  language: 'en',
};

const dashboardPayload = {
  period: '2026-11',
  scheme: 'Regular',
  readiness_pct: 50,
  entries_total: 2,
  entries_reviewed: 2,
  errors: { blocking: 1, warning: 0, info: 0 },
  totals: {
    sales: 5250,
    tax_collected: 250,
    purchases_itc: 0,
    excluded_entries: 1,
  },
  top_issues: [],
  recent_documents: [],
  next_action: { key: 'fix_blocking_errors', params: { count: 1 } },
  deadlines: [],
  rate_table: { version: '2023-10-01', has_unverified: true },
};

describe('signed-out gate', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    (api.auth.logout as any).mockImplementation(() => localStorage.removeItem(TOKEN_KEY));
    (api.dashboard.get as any).mockResolvedValue(dashboardPayload);
    (api.validation.summary as any).mockResolvedValue({
      period: '2026-11',
      total_entries: 2,
      valid_entries: 1,
      blocking_count: 1,
      warning_count: 0,
      info_count: 0,
      counts: { blocking: 1, warning: 0, info: 0 },
      has_blocking_errors: true,
      rate_table_version: '2023-10-01',
      rates_verified: false,
    });
    (api.validation.counts as any).mockResolvedValue({ blocking: 1, warning: 0, info: 0 });
    (api.entries.list as any).mockResolvedValue([]);
    (api.assistant.suggestions as any).mockResolvedValue([]);
  });

  it('shows the login screen and no dashboard on a first visit with no token', async () => {
    render(<App />);

    await waitFor(() => expect(api.auth.getMe).not.toHaveBeenCalled());

    // Login form is present.
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Sign In' }).length).toBeGreaterThan(0)
    );
    expect(screen.getByPlaceholderText('trader@example.com')).toBeInTheDocument();

    // No dashboard data was requested.
    expect(api.dashboard.get).not.toHaveBeenCalled();

    // No dashboard chrome.
    expect(screen.queryByText(/Period: 2026-11/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Open review/i)).not.toBeInTheDocument();
  });

  it('shows the dashboard once a stored token resolves to a user', async () => {
    localStorage.setItem(TOKEN_KEY, 'valid-token');
    (api.auth.getMe as any).mockResolvedValue(OWNER);

    render(<App />);

    await waitFor(() => expect(api.dashboard.get).toHaveBeenCalled());
    expect(screen.getByText(/Period: 2026-11/)).toBeInTheDocument();
  });

  it('returns to the login screen immediately after logout', async () => {
    localStorage.setItem(TOKEN_KEY, 'valid-token');
    (api.auth.getMe as any).mockResolvedValue(OWNER);

    render(<App />);
    await waitFor(() => expect(api.dashboard.get).toHaveBeenCalled());

    // Open the account menu in the header and log out.
    fireEvent.click(screen.getAllByRole('button', { name: /account menu/i })[0]);
    fireEvent.click(await screen.findByRole('menuitem', { name: /log ?out/i }));

    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Sign In' }).length).toBeGreaterThan(0)
    );

    // Dashboard is gone and the token is cleared.
    expect(screen.queryByText(/Period: 2026-11/)).not.toBeInTheDocument();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('stays on the login screen across a refresh after logout', async () => {
    localStorage.setItem(TOKEN_KEY, 'valid-token');
    (api.auth.getMe as any).mockResolvedValue(OWNER);

    const first = render(<App />);
    await waitFor(() => expect(api.dashboard.get).toHaveBeenCalled());

    fireEvent.click(screen.getAllByRole('button', { name: /account menu/i })[0]);
    fireEvent.click(await screen.findByRole('menuitem', { name: /log ?out/i }));
    await waitFor(() => expect(localStorage.getItem(TOKEN_KEY)).toBeNull());

    // Simulate a full reload: unmount the tree and mount it again from storage.
    first.unmount();
    (api.dashboard.get as any).mockClear();
    render(<App />);

    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Sign In' }).length).toBeGreaterThan(0)
    );
    expect(api.dashboard.get).not.toHaveBeenCalled();
  });

  it('shows the login screen when the stored token is rejected', async () => {
    localStorage.setItem(TOKEN_KEY, 'expired-token');
    (api.auth.getMe as any).mockRejectedValue(
      Object.assign(new Error('expired'), { status: 401 })
    );

    render(<App />);

    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Sign In' }).length).toBeGreaterThan(0)
    );
    expect(api.dashboard.get).not.toHaveBeenCalled();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });
});
