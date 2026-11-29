import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

import enCommon from './locales/en/common.json';
import enMenu from './locales/en/menu.json';
import enLibrary from './locales/en/library.json';
import enPlayer from './locales/en/player.json';
import enTimeline from './locales/en/timeline.json';
import enStoryboard from './locales/en/storyboard.json';
import enInspector from './locales/en/inspector.json';
import enImport from './locales/en/import.json';
import enJobs from './locales/en/jobs.json';
import enErrors from './locales/en/errors.json';
import enSettings from './locales/en/settings.json';
import enOnboarding from './locales/en/onboarding.json';

import zhCommon from './locales/zh-CN/common.json';
import zhMenu from './locales/zh-CN/menu.json';
import zhLibrary from './locales/zh-CN/library.json';
import zhPlayer from './locales/zh-CN/player.json';
import zhTimeline from './locales/zh-CN/timeline.json';
import zhStoryboard from './locales/zh-CN/storyboard.json';
import zhInspector from './locales/zh-CN/inspector.json';
import zhImport from './locales/zh-CN/import.json';
import zhJobs from './locales/zh-CN/jobs.json';
import zhErrors from './locales/zh-CN/errors.json';
import zhSettings from './locales/zh-CN/settings.json';
import zhOnboarding from './locales/zh-CN/onboarding.json';

export type LanguagePreference = 'system' | 'en' | 'zh-CN';
export type ResolvedLanguage = 'en' | 'zh-CN';

export const I18N_NAMESPACES = [
  'common',
  'menu',
  'library',
  'player',
  'timeline',
  'storyboard',
  'inspector',
  'import',
  'jobs',
  'errors',
  'settings',
  'onboarding',
] as const;

export type I18nNamespace = (typeof I18N_NAMESPACES)[number];

export const resources = {
  en: {
    common: enCommon,
    menu: enMenu,
    library: enLibrary,
    player: enPlayer,
    timeline: enTimeline,
    storyboard: enStoryboard,
    inspector: enInspector,
    import: enImport,
    jobs: enJobs,
    errors: enErrors,
    settings: enSettings,
    onboarding: enOnboarding,
  },
  'zh-CN': {
    common: zhCommon,
    menu: zhMenu,
    library: zhLibrary,
    player: zhPlayer,
    timeline: zhTimeline,
    storyboard: zhStoryboard,
    inspector: zhInspector,
    import: zhImport,
    jobs: zhJobs,
    errors: zhErrors,
    settings: zhSettings,
    onboarding: zhOnboarding,
  },
} as const;

export function resolveLanguage(pref: LanguagePreference): ResolvedLanguage {
  if (pref === 'en' || pref === 'zh-CN') {
    return pref;
  }

  if (typeof navigator !== 'undefined') {
    const candidates =
      Array.isArray(navigator.languages) && navigator.languages.length > 0
        ? navigator.languages
        : navigator.language
          ? [navigator.language]
          : [];

    for (const lang of candidates) {
      if (typeof lang === 'string' && lang.toLowerCase().startsWith('zh')) {
        return 'zh-CN';
      }
    }
  }

  return 'en';
}

export function applyLanguage(pref: LanguagePreference): ResolvedLanguage {
  const resolved = resolveLanguage(pref);
  if (i18n.isInitialized && i18n.language !== resolved) {
    void i18n.changeLanguage(resolved);
  }
  if (typeof document !== 'undefined') {
    document.documentElement.lang = resolved;
  }
  return resolved;
}

const initialLanguage = resolveLanguage('system');

void i18n.use(initReactI18next).init({
  resources,
  lng: initialLanguage,
  fallbackLng: 'en',
  defaultNS: 'common',
  ns: [...I18N_NAMESPACES],
  interpolation: {
    escapeValue: false,
  },
});

if (typeof document !== 'undefined') {
  document.documentElement.lang = initialLanguage;
}

export { i18n };
export default i18n;
