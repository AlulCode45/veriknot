import { lazy, StrictMode, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { AuthGate } from './components/auth/AuthGate';

const App = lazy(() => import('./App'));
const PublicStatusPage = lazy(() =>
  import('./components/status/PublicStatusPage').then((m) => ({ default: m.PublicStatusPage }))
);

const isStatusRoute = window.location.pathname === '/status';
const fallback = <div className="min-h-screen" style={{ background: 'var(--bg-canvas)' }} />;

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense fallback={fallback}>
      {isStatusRoute ? (
        <PublicStatusPage />
      ) : (
        <AuthGate>
          <App />
        </AuthGate>
      )}
    </Suspense>
  </StrictMode>
);
