import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { parseLang } from './i18n/core.ts';
import { detectLang, I18nProvider, loadCourseDict, loadDict, rememberLangCookie } from './i18n/I18nProvider.tsx';
import { setApiLang } from './lib/api.ts';
import { startDomTranslation } from './i18n/domTranslate.ts';

const urlLang = new URLSearchParams(window.location.search).get('lang');
const lang = urlLang ? parseLang(urlLang) : detectLang();
document.documentElement.lang = lang;
setApiLang(lang);
// Un lien ?lang= partagé ne remplace pas le choix mémorisé
if (!urlLang) rememberLangCookie(lang);

// Textes d'interface chargés avant le premier rendu : pas de flash de français sur les menus.
// Le contenu des cours (servi déjà traduit par l'API) suit en arrière-plan, pour les écrans construits en local.
loadDict(lang)
  .catch(() => ({}))
  .then((ui) => {
    const dict = { ...ui };
    // Interface entière (textes en dur des composants) traduite à l'affichage
    const retranslate = lang !== 'fr' ? startDomTranslation(dict, lang) : undefined;
    createRoot(document.getElementById('root')!).render(
      <I18nProvider lang={lang} dict={dict}>
        <App />
      </I18nProvider>
    );
    if (retranslate) {
      // Après la liste des chapitres (App.tsx) : sur réseau lent, les deux téléchargements se partageaient la connexion
      let started = false;
      const loadCours = () => {
        if (started) return;
        started = true;
        loadCourseDict(lang)
          .then((cours) => {
            Object.assign(dict, cours); // même objet : les lectures suivantes de dict (t, translateDeep) le voient
            retranslate();
          })
          .catch(() => {});
      };
      window.addEventListener('euleria:curriculum', loadCours, { once: true });
      setTimeout(loadCours, 15000); // filet si le signal ne vient jamais
    }
  });
