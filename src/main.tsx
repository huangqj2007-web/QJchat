import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App';
import { isTauriMobile } from './utils/tauri';

if (isTauriMobile()) {
  document.documentElement.classList.add('qj-tauri-mobile');
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
