import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import axios from 'axios';
import { RecoilRoot } from 'recoil';

axios.defaults.baseURL = process.env.REACT_APP_BACKEND_URL;
axios.defaults.withCredentials = true;
axios.defaults.timeout = 30000;

axios.interceptors.request.use((config) => {
  const sekolahId = localStorage.getItem('activeSekolahId');
  if (sekolahId) {
    config.headers = (config.headers || {}) as any;
    if (typeof config.headers.set === 'function') {
      config.headers.set('X-Sekolah-Id', sekolahId);
      config.headers.set('x-sekolah-id', sekolahId);
    } else {
      config.headers['X-Sekolah-Id'] = sekolahId;
      config.headers['x-sekolah-id'] = sekolahId;
    }
  }
  return config;
});

const shouldIgnoreAutofillOverlayError = (err) => {
  const message = String(err?.message || err || '');
  const stack = String(err?.stack || '');
  const name = String(err?.name || '');
  const isInsertBefore = message.includes("Failed to execute 'insertBefore'") || message.includes('insertBefore');
  const isNotFound = name === 'NotFoundError' || message.includes('NotFoundError');
  const fromOverlay = stack.includes('bootstrap-autofill-overlay') || message.includes('bootstrap-autofill-overlay');
  return isInsertBefore && isNotFound && fromOverlay;
};

window.addEventListener('error', (event) => {
  const err = event?.error;
  if (shouldIgnoreAutofillOverlayError(err || event?.message)) {
    event.preventDefault();
  }
});

window.addEventListener('unhandledrejection', (event) => {
  const reason = event?.reason;
  if (shouldIgnoreAutofillOverlayError(reason)) {
    event.preventDefault();
  }
});

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  // <React.StrictMode>
  <RecoilRoot>
    <App />
  </RecoilRoot>
  // </React.StrictMode>
);

// Disable service worker to avoid stale cached bundle issues after deployment.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.getRegistrations().then((registrations) => {
      registrations.forEach((registration) => registration.unregister());
    }).catch(() => {
    });
  });
}
