import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import './index.css';
import App from './App.jsx';
import DomainRedirectPage, {
  shouldRedirectLegacyDomain,
} from './components/DomainRedirectPage.jsx';
import { queryClient } from './query/queryClient.js';
import { initPerfObserver } from './utils/perfMonitor.js';
import { initPwaRuntime } from './utils/pwaManager.js';

initPwaRuntime();
const isLegacyDomain = shouldRedirectLegacyDomain();
if (!isLegacyDomain) {
  initPerfObserver();
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {isLegacyDomain ? (
      <DomainRedirectPage />
    ) : (
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    )}
  </StrictMode>
);
