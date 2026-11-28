import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/i18n';
import { applyLanguage } from '@/i18n';
import { installKeyboardListener, isEditableTarget } from '@/commands/keyboard';
import { syncElectronTitleBarOverlay } from '@/lib/desktop';
import { installUnloadFlushHandlers } from '@/state/analysisStore';
import {
  applyDensityToDom,
  applyPointerCursorToDom,
  applyThemeToDom,
  usePrefsStore,
} from '@/state/prefsStore';
import { TooltipProvider } from '@/components/ui/tooltip';
import { App } from '@/App';
import '@/styles/globals.css';

// Sync persisted language, density, theme & cursor pref to DOM/i18next before initial render
const initialPrefs = usePrefsStore.getState();
applyLanguage(initialPrefs.language);
applyDensityToDom(initialPrefs.density);
applyThemeToDom(initialPrefs.theme);
applyPointerCursorToDom(initialPrefs.pointerCursor);
syncElectronTitleBarOverlay(initialPrefs.theme, initialPrefs.density);

// Keep i18next, <html lang>, and Electron titleBarOverlay synced whenever preferences change
let prevLanguage = initialPrefs.language;
let prevTheme = initialPrefs.theme;
let prevDensity = initialPrefs.density;
usePrefsStore.subscribe((state) => {
  if (state.language !== prevLanguage) {
    prevLanguage = state.language;
    applyLanguage(state.language);
  }
  if (state.theme !== prevTheme || state.density !== prevDensity) {
    prevTheme = state.theme;
    prevDensity = state.density;
    syncElectronTitleBarOverlay(state.theme, state.density);
  }
});

// Intercept native context menu outside editable controls (Shift+Right-Click allowed in dev)
window.addEventListener('contextmenu', (event) => {
  if (isEditableTarget(event.target)) return;
  if (import.meta.env.DEV && event.shiftKey) return;
  event.preventDefault();
});

// Prevent browser page zoom on Ctrl/Cmd+Wheel so the timeline handles zoom cleanly
window.addEventListener(
  'wheel',
  (event) => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
    }
  },
  { passive: false },
);

// Install global command shortcuts & unload PATCH flush handlers
installKeyboardListener();
installUnloadFlushHandlers();

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root container #root not found');
}

createRoot(rootEl).render(
  <StrictMode>
    <TooltipProvider delayDuration={350} skipDelayDuration={120}>
      <App />
    </TooltipProvider>
  </StrictMode>,
);
