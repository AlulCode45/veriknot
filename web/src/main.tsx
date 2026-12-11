import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { AuthGate } from './components/auth/AuthGate';
import { PublicStatusPage } from './components/status/PublicStatusPage';

const isStatusRoute = window.location.pathname === '/status';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {isStatusRoute ? (
      <PublicStatusPage />
    ) : (
      <AuthGate>
        <App />
      </AuthGate>
    )}
  </StrictMode>
);
