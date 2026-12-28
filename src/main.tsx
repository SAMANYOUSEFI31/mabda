import { keepBuildFresh } from './services/freshBuild';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { ToastProvider } from './ui';
import { installScrollbars } from './ui/scrollbars';
import { installPinned } from './ui/pinned';
import { installKeyboard } from './ui/keyboard';
import { AiStatusProvider } from './services/aiStatus';
import { installErrorReporting } from './services/errorReport';
import { installActivity } from './services/activity';
import { FaultBoundary } from './app/FaultBoundary';
import { SessionGate } from './app/shell/SessionGate';

installErrorReporting();
installScrollbars();
installPinned();
installKeyboard();
installActivity();

// the boundary is outermost: an error anywhere below (the providers too) shows a way back, never a white page
createRoot(document.getElementById('root')!).render(
  <FaultBoundary place="root">
    <ToastProvider>
      <SessionGate>
        <AiStatusProvider>
          <App />
        </AiStatusProvider>
      </SessionGate>
    </ToastProvider>
  </FaultBoundary>,
);

// installable app (PWA, decisions §۵۳): production only, so development never serves an old cached build
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => { /* the app works without it */ }); });
}
// every open copy moves to a new deploy by itself at a quiet moment (src/services/freshBuild.ts)
if (import.meta.env.PROD) keepBuildFresh();
