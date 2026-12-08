import React, { createContext, useContext } from 'react';
import { format, parseLang, type Dict, type Lang } from './core.ts';

const STORAGE_KEY = 'euleria.lang';

/** Choix mémorisé, sinon langue du navigateur (nl/en/fr), sinon français. */
export function detectLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) return parseLang(saved);
  } catch {
    // Stockage indisponible (navigation privée) : on retombe sur le navigateur
  }
  const prefs = navigator.languages?.length ? navigator.languages : [navigator.language || 'fr'];
  for (const tag of prefs) {
    const base = tag.slice(0, 2).toLowerCase();
    if (base === 'fr' || base === 'en' || base === 'nl') return base;
  }
  return 'fr';
}

/** Textes d'interface, chargés avant le premier rendu. */
export async function loadDict(lang: Lang): Promise<Dict> {
  if (lang === 'en') return (await import('virtual:dict-en-ui')).default;
  if (lang === 'nl') return (await import('virtual:dict-nl-ui')).default;
  return {};
}

/** Contenu des cours (≈ 2/3 du dictionnaire), chargé après le premier rendu. */
export async function loadCourseDict(lang: Lang): Promise<Dict> {
  if (lang === 'en') return (await import('virtual:dict-en-cours')).default;
  if (lang === 'nl') return (await import('virtual:dict-nl-cours')).default;
  return {};
}

/** Copie du choix pour le serveur, qui précharge le bon dictionnaire dès le HTML (server.ts, requestLang). */
export function rememberLangCookie(lang: Lang) {
  document.cookie = `${STORAGE_KEY}=${lang}; path=/; max-age=31536000; SameSite=Lax`;
}

/** Changer de langue recharge la page : le contenu des cours est re-téléchargé dans la bonne langue. */
export function setLang(lang: Lang) {
  rememberLangCookie(lang);
  const url = new URL(window.location.href);
  url.searchParams.delete('lang');
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Sans stockage, le choix passe par l'URL
    url.searchParams.set('lang', lang);
  }
  window.location.href = url.toString();
}

interface I18nValue {
  lang: Lang;
  dict: Dict;
  t: (source: string, vars?: Record<string, string | number>) => string;
}

const I18nContext = createContext<I18nValue>({ lang: 'fr', dict: {}, t: (s) => s });

export const I18nProvider: React.FC<{ lang: Lang; dict: Dict; children: React.ReactNode }> = ({
  lang,
  dict,
  children,
}) => (
  <I18nContext.Provider value={{ lang, dict, t: (s, vars) => format(dict, s, vars) }}>
    {children}
  </I18nContext.Provider>
);

export const useI18n = () => useContext(I18nContext);
