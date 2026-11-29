// Progression sans compte (audit 4.4) : XP, jours de suite et badges gardés UNIQUEMENT dans ce navigateur.
// Rien n'est envoyé au serveur (voir public/cookies.html). Fonctions pures + lecture/écriture protégées.
// Testé par scripts/guestProgress.check.ts.

export interface GuestProgress {
  v: 1;
  xp: number;
  correct: number; // bonnes réponses (exercices et quiz)
  missions: number; // missions 3D réussies
  days: string[]; // jours d'activité AAAA-MM-JJ (heure locale), triés, 30 derniers au plus
  badges: string[]; // identifiants des badges obtenus
}

export interface GuestBadge {
  id: string;
  label: string;
  description: string;
  unlocked: (p: GuestProgress, streak: number) => boolean;
}

export const GUEST_BADGES: GuestBadge[] = [
  { id: 'premier-pas', label: 'Premier pas', description: 'Première bonne réponse', unlocked: (p) => p.correct >= 1 },
  { id: 'dix-bonnes', label: 'Dix sur dix', description: '10 bonnes réponses', unlocked: (p) => p.correct >= 10 },
  { id: 'cent-xp', label: '100 XP', description: 'Gagner 100 XP', unlocked: (p) => p.xp >= 100 },
  { id: 'cinq-cents-xp', label: '500 XP', description: 'Gagner 500 XP', unlocked: (p) => p.xp >= 500 },
  { id: 'mille-xp', label: '1 000 XP', description: 'Gagner 1 000 XP', unlocked: (p) => p.xp >= 1000 },
  { id: 'premiere-mission', label: 'Mission 3D', description: 'Réussir une première mission 3D', unlocked: (p) => p.missions >= 1 },
  { id: 'trois-jours', label: 'Trois jours de suite', description: 'Réviser 3 jours d’affilée', unlocked: (_p, s) => s >= 3 },
  { id: 'une-semaine', label: 'Une semaine de suite', description: 'Réviser 7 jours d’affilée', unlocked: (_p, s) => s >= 7 },
];

export const EMPTY_GUEST_PROGRESS: GuestProgress = { v: 1, xp: 0, correct: 0, missions: 0, days: [], badges: [] };

/** Jour local AAAA-MM-JJ (pas l'UTC : minuit doit être celui de l'élève). */
export function dayKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function previousDay(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d - 1));
}

/** Jours d'affilée se terminant aujourd'hui (ou hier : la série n'est pas perdue avant la fin de la journée). */
export function currentStreak(days: string[], today: string): number {
  const set = new Set(days);
  let cursor = set.has(today) ? today : previousDay(today);
  let n = 0;
  while (set.has(cursor)) {
    n++;
    cursor = previousDay(cursor);
  }
  return n;
}

/** Enregistre un gain ; renvoie le nouvel état et les badges débloqués à l'instant. */
export function awardGuest(
  state: GuestProgress,
  event: { xp: number; correct?: boolean; mission?: boolean },
  today: string
): { state: GuestProgress; newBadges: GuestBadge[] } {
  const xp = Math.max(0, Math.round(event.xp || 0));
  const active = xp > 0 || Boolean(event.correct) || Boolean(event.mission);
  const days = active && !state.days.includes(today) ? [...state.days, today].sort().slice(-30) : state.days;
  const next: GuestProgress = {
    ...state,
    xp: state.xp + xp,
    correct: state.correct + (event.correct ? 1 : 0),
    missions: state.missions + (event.mission ? 1 : 0),
    days,
  };
  const streak = currentStreak(next.days, today);
  const newBadges = GUEST_BADGES.filter((b) => !next.badges.includes(b.id) && b.unlocked(next, streak));
  return { state: { ...next, badges: [...next.badges, ...newBadges.map((b) => b.id)] }, newBadges };
}

/** Valide un état relu (stockage modifié à la main ou ancienne version) ; sinon état vide. */
export function parseGuestProgress(raw: unknown): GuestProgress {
  const o = raw as Partial<GuestProgress> | null;
  const num = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0);
  const strs = (a: unknown, re: RegExp) => (Array.isArray(a) ? a.filter((s): s is string => typeof s === 'string' && re.test(s)) : []);
  if (!o || o.v !== 1) return { ...EMPTY_GUEST_PROGRESS };
  return {
    v: 1,
    xp: num(o.xp),
    correct: num(o.correct),
    missions: num(o.missions),
    days: strs(o.days, /^\d{4}-\d{2}-\d{2}$/).sort().slice(-30),
    badges: strs(o.badges, /^[a-z-]+$/).filter((id) => GUEST_BADGES.some((b) => b.id === id)),
  };
}

/**
 * Transfert vers le compte à la connexion : les XP sans compte ne sont pas vérifiables (stockage local modifiable),
 * d'où un plafond et un transfert unique (compte encore à 0 XP, contrôlé côté serveur).
 */
export const GUEST_IMPORT_MAX_XP = 1000;
export function guestImportXp(raw: unknown): number | null {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 1) return null;
  return Math.min(GUEST_IMPORT_MAX_XP, Math.floor(raw));
}

export const GUEST_PROGRESS_KEY = 'euleria:progression';

export function loadGuestProgress(): GuestProgress {
  try {
    return parseGuestProgress(JSON.parse(localStorage.getItem(GUEST_PROGRESS_KEY) || 'null'));
  } catch {
    return { ...EMPTY_GUEST_PROGRESS }; // stockage indisponible (navigation privée stricte) : progression de la séance seulement
  }
}

export function saveGuestProgress(p: GuestProgress): void {
  try {
    localStorage.setItem(GUEST_PROGRESS_KEY, JSON.stringify(p));
  } catch {
    // stockage plein ou bloqué : la progression reste valable pour la séance
  }
}
