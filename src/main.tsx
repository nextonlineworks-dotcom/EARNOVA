import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { captureInviteCodeFromCurrentUrl } from './utils/inviteGiftCodeEngine';
import { initWebApkInstallCapture } from './utils/webApkInstall';

// Persist any ?ref= / ?invite= code as soon as a user clicks an invite link
captureInviteCodeFromCurrentUrl();

// Capture WebAPK beforeinstallprompt immediately before React mounts
initWebApkInstallCapture();

// Register PWA Service Worker (sw.js passes through /src/, /@, /node_modules/, /api/, and /downloads/)
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { scope: '/' })
      .catch((err) => {
        console.warn('Service Worker registration declined:', err);
      });
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
