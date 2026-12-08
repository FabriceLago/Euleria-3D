// Découpage d'un dictionnaire EN/NL en deux morceaux (outil de build, jamais importé par l'app) :
//   ui    : interface, missions, scènes, gabarits {0}, titres/sous-titres/résumés des chapitres (menu)
//   cours : corps des chapitres (théorie, exercices, indices, corrigés), chargé après le premier affichage
// Le serveur garde le dictionnaire complet (server.ts) : seul le navigateur reçoit les morceaux.
import fs from 'node:fs';
import path from 'node:path';
import type { Dict } from '../src/i18n/core.ts';
import { ALL_SEED_BADGES, ALL_SEED_CHAPTERS, ALL_SEED_ROOMS, GRADE_LEVELS, SUBJECTS } from '../src/db/curriculumData.ts';

export interface DictSplitInput {
  dict: Dict;
  /** Textes français des chapitres */
  courseTexts: Iterable<string>;
  /** Textes de chapitres affichés sans attendre (menu) ou partagés avec l'interface */
  keepTexts: Iterable<string>;
  /** Sources hors données de chapitres : une clé citée ici reste dans l'interface */
  codeSources: string[];
}

export function splitDict({ dict, courseTexts, keepTexts, codeSources }: DictSplitInput): { ui: Dict; cours: Dict } {
  const course = new Set(courseTexts);
  for (const k of keepTexts) course.delete(k);
  const ui: Dict = {};
  const cours: Dict = {};
  for (const [k, v] of Object.entries(dict)) {
    // ponytail: recherche par inclusion dans chaque source (≈ 1 s au build) ; indexer si le code grossit beaucoup
    const toCours = course.has(k) && !/\{\d+\}/.test(k) && !codeSources.some((src) => src.includes(k));
    (toCours ? cours : ui)[k] = v;
  }
  return { ui, cours };
}

const strings = (o: unknown, acc = new Set<string>()): Set<string> => {
  if (typeof o === 'string') acc.add(o);
  else if (o && typeof o === 'object') Object.values(o).forEach((x) => strings(x, acc));
  return acc;
};

// Fichiers qui ne contiennent que des chapitres (curriculumData.ts mêle chapitres et libellés d'interface :
// ses libellés passent par keepTexts)
const CHAPTER_DATA = /^src\/db\/(curriculumData|\w+CurriculumData|exercises\w*|exerciseHelpers)\.ts$/;

export function dictSplitInputs(root: string, lang: 'en' | 'nl'): DictSplitInput {
  const dict = JSON.parse(fs.readFileSync(path.join(root, `src/i18n/locales/${lang}.json`), 'utf8')) as Dict;
  const keepTexts = strings([SUBJECTS, GRADE_LEVELS, ALL_SEED_BADGES, ALL_SEED_ROOMS]);
  for (const c of ALL_SEED_CHAPTERS) for (const t of [c.title, c.subtitle, c.summary]) if (t) keepTexts.add(t);
  const codeSources: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name) && !CHAPTER_DATA.test(path.relative(root, p).replace(/\\/g, '/'))) codeSources.push(fs.readFileSync(p, 'utf8'));
    }
  };
  walk(path.join(root, 'src'));
  return { dict, courseTexts: strings(ALL_SEED_CHAPTERS), keepTexts, codeSources };
}
