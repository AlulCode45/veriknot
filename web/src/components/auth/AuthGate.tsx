import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { LockKeyhole } from 'lucide-react';
import { api, UNAUTHORIZED_EVENT } from '../../api';
import { StatusGlyph } from '../ui/VeriKnotGlyphs';

interface AuthContextValue {
  authRequired: boolean;
  signOut: () => void;
}

const AuthContext = createContext<AuthContextValue>({
  authRequired: false,
  signOut: () => {},
});

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}

type GateState = 'checking' | 'ready' | 'login';

export function AuthGate({ children }: { children: ReactNode }) {
  const [state, setState] = useState<GateState>('checking');
  const [everReady, setEverReady] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [token, setToken] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!document.documentElement.getAttribute('data-theme')) {
      const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
      document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    api
      .authStatus()
      .then((status) => {
        if (cancelled) return;
        setAuthRequired(status.auth_required);
        const ok = !status.auth_required || status.authenticated;
        setEverReady(ok);
        setState(ok ? 'ready' : 'login');
      })
      .catch(() => {
        if (!cancelled) {
          setEverReady(true);
          setState('ready');
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const onUnauthorized = () => {
      setAuthRequired(true);
      setState('login');
    };
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, []);

  const signOut = useCallback(() => {
    void api.logout().finally(() => {
      setToken('');
      setError(null);
      setState('login');
    });
  }, []);

  const value = useMemo(() => ({ authRequired, signOut }), [authRequired, signOut]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!token.trim()) {
      setError('Enter the admin token.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await api.login(token.trim());
      setToken('');
      setEverReady(true);
      setState('ready');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  if (state === 'checking') {
    return <div className="min-h-screen" style={{ background: 'var(--bg-canvas)' }} />;
  }

  if (state === 'login') {
    // After a session was established, keep the app mounted underneath so unsaved edits survive.
    const loginScreen = (
      <div
        className={`flex items-center justify-center p-4 ${
          everReady ? 'fixed inset-0' : 'min-h-screen'
        }`}
        style={{
          background: 'var(--bg-canvas)',
          color: 'var(--text)',
          zIndex: everReady ? 'var(--z-modal)' : undefined,
        }}
      >
        <form
          onSubmit={(e) => void submit(e)}
          className="w-full max-w-sm space-y-4 border p-6"
          style={{
            background: 'var(--surface-1)',
            borderColor: 'var(--border)',
            borderRadius: 'var(--radius-panel)',
            boxShadow: 'var(--shadow-node)',
          }}
        >
          <div className="flex items-center gap-2">
            <LockKeyhole className="h-4 w-4" style={{ color: 'var(--accent)' }} />
            <h1 className="text-[15px] font-semibold">Sign in to VeriKnot</h1>
          </div>

          <label className="block space-y-1.5">
            <span className="text-[12px] font-semibold" style={{ color: 'var(--text-muted)' }}>
              Admin token
            </span>
            <input
              type="password"
              autoFocus
              autoComplete="current-password"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              aria-label="Admin token"
              className="w-full border px-2.5 font-mono text-[13px]"
              style={{
                height: 'var(--control-h)',
                background: 'var(--surface-2)',
                borderColor: error ? 'var(--fail)' : 'var(--border)',
                color: 'var(--text)',
                borderRadius: 'var(--radius-control)',
              }}
            />
          </label>

          {error && (
            <div
              className="flex items-center gap-1.5 text-[12px]"
              style={{ color: 'var(--fail-strong)' }}
              role="alert"
            >
              <StatusGlyph status="failed" className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full text-[13px] font-semibold disabled:opacity-50"
            style={{
              height: 'var(--control-h)',
              background: 'var(--accent)',
              color: 'var(--accent-fg)',
              borderRadius: 'var(--radius-control)',
            }}
          >
            {submitting ? 'Signing in...' : 'Sign in'}
          </button>

          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--text-faint)' }}>
            Set with <code className="font-mono">VERIKNOT_ADMIN_TOKEN</code> or{' '}
            <code className="font-mono">--admin-token</code> when starting the server.
          </p>
        </form>
      </div>
    );
    if (!everReady) return loginScreen;
    return (
      <AuthContext.Provider value={value}>
        {children}
        {loginScreen}
      </AuthContext.Provider>
    );
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
