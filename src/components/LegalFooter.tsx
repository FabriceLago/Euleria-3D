import React from 'react';

// Pied de page présent sur chaque écran (audit 2.1, 2.2, 2.6) : liens vers les pages légales
export const LegalFooter: React.FC = () => (
  <footer className="border-t border-slate-200 dark:border-slate-800 mt-10">
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
      {/* Test utilisateurs (T9) : personne ne trouvait qui a fait le site ni comment le contacter */}
      <div className="space-y-1">
        <p>Euleria 3D · projet éducatif sans publicité · compte à partir de 15 ans</p>
        <p>
          Site créé par Euleria 3D · Contact :{' '}
          <a href="mailto:fabricelago153@msn.com" className="font-medium text-slate-900 dark:text-white underline underline-offset-2">
            fabricelago153@msn.com
          </a>
        </p>
      </div>
      {/* Liens d'au moins 24 px de haut (WCAG 2.5.8) */}
      <nav aria-label="Pages légales" className="flex flex-wrap gap-x-4 gap-y-1 [&>a]:inline-flex [&>a]:items-center [&>a]:min-h-6">
        <a href="/" className="hover:text-slate-900 dark:hover:text-white underline-offset-2 hover:underline">
          À propos d’Euleria 3D
        </a>
        <a href="mailto:fabricelago153@msn.com" className="hover:text-slate-900 dark:hover:text-white underline-offset-2 hover:underline">
          Contact
        </a>
        <a href="/mentions-legales.html" className="hover:text-slate-900 dark:hover:text-white underline-offset-2 hover:underline">
          Mentions légales
        </a>
        <a href="/confidentialite.html" className="hover:text-slate-900 dark:hover:text-white underline-offset-2 hover:underline">
          Confidentialité
        </a>
        <a href="/cookies.html" className="hover:text-slate-900 dark:hover:text-white underline-offset-2 hover:underline">
          Cookies et stockage
        </a>
      </nav>
    </div>
  </footer>
);
