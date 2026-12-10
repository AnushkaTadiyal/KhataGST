import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, fireEvent, act } from '@testing-library/react';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { api } from '../api/client';

vi.mock('../api/client', () => ({
  api: {
    auth: {
      login: vi.fn(),
      register: vi.fn(),
      getMe: vi.fn(),
      updateMe: vi.fn(),
      logout: vi.fn(),
    },
  },
}));

const TOKEN_KEY = 'khatagst_token';

/** Minimal probe: exposes only the signed-in/out state and the logout action. */
const Probe: React.FC = () => {
  const { user, isLoading, logout } = useAuth();
  return (
    <div>
      <span data-testid="state">
        {isLoading ? 'loading' : user ? `in:${user.email}` : 'out'}
      </span>
      <button type="button" onClick={logout}>
        do-logout
      </button>
    </div>
  );
};

const renderProbe = () =>
  render(
    <AuthProvider>
      <Probe />
    </AuthProvider>
  );

describe('logout behaviour', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
    // Mirror the real implementation: clearing storage is what logout does.
    (api.auth.logout as any).mockImplementation(() => localStorage.removeItem(TOKEN_KEY));
  });

  it('starts signed out when no token is stored', async () => {
    renderProbe();

    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('out'));
    // No token means no /me call at all, and nothing is written to storage.
    expect(api.auth.getMe).not.toHaveBeenCalled();
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('clears the stored token and signs out', async () => {
    localStorage.setItem(TOKEN_KEY, 'valid-token');
    (api.auth.getMe as any).mockResolvedValue({ id: 1, email: 'owner@shop.com' });

    renderProbe();
    await waitFor(() =>
      expect(screen.getByTestId('state')).toHaveTextContent('in:owner@shop.com')
    );

    fireEvent.click(screen.getByText('do-logout'));

    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('out'));
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('ends the session when the token is rejected with 401', async () => {
    localStorage.setItem(TOKEN_KEY, 'expired-token');
    (api.auth.getMe as any).mockRejectedValue(
      Object.assign(new Error('expired'), { status: 401 })
    );

    renderProbe();

    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('out'));
    expect(localStorage.getItem(TOKEN_KEY)).toBeNull();
  });

  it('keeps the token when /me fails for a non-auth reason', async () => {
    localStorage.setItem(TOKEN_KEY, 'valid-token');
    // status 0 is what the api client throws for an unreachable/cold backend.
    (api.auth.getMe as any).mockRejectedValue(
      Object.assign(new Error('cold start'), { status: 0 })
    );

    renderProbe();

    await waitFor(() => expect(screen.getByTestId('state')).not.toHaveTextContent('loading'));
    // A flaky network must not sign the owner out.
    expect(localStorage.getItem(TOKEN_KEY)).toBe('valid-token');
  });

  it('ignores a /me response that lands after logout', async () => {
    localStorage.setItem(TOKEN_KEY, 'valid-token');
    let resolveMe: (value: unknown) => void = () => {};
    (api.auth.getMe as any).mockReturnValue(
      new Promise((resolve) => {
        resolveMe = resolve;
      })
    );

    renderProbe();
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('loading'));

    fireEvent.click(screen.getByText('do-logout'));
    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('out'));

    // The stale response arrives after the sign-out and must be discarded.
    await act(async () => {
      resolveMe({ id: 1, email: 'late@shop.com' });
    });
    expect(screen.getByTestId('state')).toHaveTextContent('out');
  });

  it('signs out even when the browser refuses to clear storage', async () => {
    localStorage.setItem(TOKEN_KEY, 'valid-token');
    (api.auth.getMe as any).mockResolvedValue({ id: 1, email: 'owner@shop.com' });
    (api.auth.logout as any).mockImplementation(() => {
      throw new Error('storage blocked');
    });

    renderProbe();
    await waitFor(() =>
      expect(screen.getByTestId('state')).toHaveTextContent('in:owner@shop.com')
    );

    fireEvent.click(screen.getByText('do-logout'));

    await waitFor(() => expect(screen.getByTestId('state')).toHaveTextContent('out'));
  });
});
