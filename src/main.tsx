import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { captureInviteCodeFromCurrentUrl } from './utils/inviteGiftCodeEngine';

// Persist any ?ref= / ?invite= code as soon as a user clicks an invite link
captureInviteCodeFromCurrentUrl();

// Register PWA Service Worker in production; in dev mode clean up stale SW caches
// that can serve mismatched Vite module hashes (e.g. duplicate Firebase instances).
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    if (import.meta.env.PROD) {
      navigator.serviceWorker.register('/sw.js')
        .then((reg) => {
          console.log('EARNOVA PWA Service Worker successfully registered:', reg.scope);
        })
        .catch((err) => {
          console.warn('EARNOVA PWA Service Worker registration declined:', err);
        });
    } else {
      navigator.serviceWorker.getRegistrations().then((registrations) => {
        const hadController = !!navigator.serviceWorker.controller;
        Promise.all(registrations.map((reg) => reg.unregister()))
          .then(() => {
            if ('caches' in window) {
              return caches.keys().then((keys) =>
                Promise.all(keys.map((key) => caches.delete(key)))
              );
            }
          })
          .then(() => {
            if (hadController && !sessionStorage.getItem('earnova_sw_cleared')) {
              sessionStorage.setItem('earnova_sw_cleared', '1');
              window.location.reload();
            }
          });
      }).catch(() => {});
    }
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
