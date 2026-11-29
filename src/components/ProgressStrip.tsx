import React from 'react';
import { Award, Flame, Star } from 'lucide-react';
import { useI18n } from '../i18n/I18nProvider.tsx';

// Progression visible en permanence (audit 4.4) : XP, jours de suite, badges — avec ou sans compte
interface ProgressStripProps {
  xp: number;
  streak: number;
  badgesEarned: number;
  badgesTotal: number;
  /** Sans compte : rappel que tout reste sur l'appareil */
  deviceOnly: boolean;
  /** Badge(s) débloqué(s) à l'instant, annoncé(s) quelques secondes */
  newBadge: string | null;
}

export const ProgressStrip: React.FC<ProgressStripProps> = ({ xp, streak, badgesEarned, badgesTotal, deviceOnly, newBadge }) => {
  const { t } = useI18n();
  const pill = 'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-semibold';
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label={t('Ta progression')}>
      <span className={`${pill} bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300`}>
        <Star className="w-3.5 h-3.5" aria-hidden="true" />
        <span className="tabular-nums">{xp}</span> XP
      </span>
      <span className={`${pill} bg-orange-50 text-orange-700 dark:bg-orange-950/50 dark:text-orange-300`}>
        <Flame className="w-3.5 h-3.5" aria-hidden="true" />
        {streak > 1 ? t('{n} jours de suite', { n: streak }) : streak === 1 ? t('1 jour') : t('Commence ta série')}
      </span>
      <span className={`${pill} bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300`}>
        <Award className="w-3.5 h-3.5" aria-hidden="true" />
        {t('{n} / {total} badges', { n: badgesEarned, total: badgesTotal })}
      </span>
      {deviceOnly && <span className="text-slate-500 dark:text-slate-400">{t('Gardé sur cet appareil')}</span>}
      <span aria-live="polite" className="font-semibold text-emerald-700 dark:text-emerald-300">
        {newBadge ? t('Nouveau badge : {name} !', { name: newBadge }) : ''}
      </span>
    </div>
  );
};
