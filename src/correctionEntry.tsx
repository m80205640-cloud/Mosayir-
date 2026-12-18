import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { CorrectionApp } from './CorrectionApp';
import { ErrorBoundary } from './components/ErrorBoundary';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <CorrectionApp />
    </ErrorBoundary>
  </StrictMode>
);
