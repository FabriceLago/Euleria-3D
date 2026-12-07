// Chaque exercice a une bonne réponse que le correcteur accepte vraiment : npx tsx scripts/exercises.check.ts
// Couvre les exercices des chapitres et les questions générées par le moteur de quiz.
import { ALL_SEED_CHAPTERS } from '../src/db/curriculumData.ts';
import { evaluateExerciseAnswer } from '../src/services/predictionEngine.ts';
import { generateDynamicQuiz, type SeedChapterExerciseRef } from '../src/services/dynamicQuizEngine.ts';
import type { ChapterItem } from '../src/types/learning.ts';
import { EXTRA_EXERCISES_3E } from '../src/db/exercises3e.ts';
import { EXTRA_EXERCISES_TERMINALE } from '../src/db/exercisesTerminale.ts';
import { EXTRA_EXERCISES_6E } from '../src/db/exercises6e.ts';
import { EXTRA_EXERCISES_5E } from '../src/db/exercises5e.ts';
import { stableShuffle } from '../src/utils/stableShuffle.ts';

type Q = {
  exerciseType: string;
  prompt: string;
  options: string[] | null;
  correctAnswer: string;
  numericTolerance: number;
};

const errors: string[] = [];
const norm = (s: string) => s.trim().replace(',', '.').toLowerCase();

function checkQuestion(where: string, q: Q) {
  const fail = (msg: string) => errors.push(`${where} : ${msg} — « ${q.prompt.slice(0, 70)} »`);
  if (!q.prompt?.trim()) fail('énoncé vide');
  if (!q.correctAnswer?.trim()) return fail('bonne réponse vide');
  if (!evaluateExerciseAnswer(q.exerciseType, q.correctAnswer, q.correctAnswer, q.numericTolerance)) {
    fail(`le correcteur refuse sa propre bonne réponse « ${q.correctAnswer} »`);
  }
  if (q.exerciseType === 'quiz') {
    if (!q.options || q.options.length < 2) return fail('QCM sans au moins 2 options');
    if (!q.options.includes(q.correctAnswer)) fail(`bonne réponse « ${q.correctAnswer} » absente des options`);
    const accepted = q.options.filter((o) =>
      evaluateExerciseAnswer(q.exerciseType, o, q.correctAnswer, q.numericTolerance)
    );
    if (accepted.length > 1) fail(`plusieurs options acceptées : ${accepted.join(' | ')}`);
    if (new Set(q.options.map(norm)).size !== q.options.length) fail('options en double');
  } else {
    if (Number.isNaN(Number(norm(q.correctAnswer)))) {
      fail(`réponse numérique non numérique « ${q.correctAnswer} » (l'élève doit la taper à l'identique)`);
    }
    if (!(q.numericTolerance >= 0)) fail(`tolérance invalide ${q.numericTolerance}`);
  }
}

// 1. Exercices écrits à la main
const slugs = new Set<string>();
for (const ch of ALL_SEED_CHAPTERS) {
  if (slugs.has(ch.slug)) errors.push(`${ch.slug} : slug en double`);
  slugs.add(ch.slug);
  if (ch.exercises.length === 0) errors.push(`${ch.slug} : aucun exercice`);
  const orders = ch.exercises.map((e) => e.orderIndex);
  if (new Set(orders).size !== orders.length) errors.push(`${ch.slug} : orderIndex d'exercice en double`);
  ch.exercises.forEach((ex) => checkQuestion(`${ch.slug} #${ex.orderIndex}`, ex));
}

// 1 bis. Exercices ajoutés : chaque slug existe, et la 6ᵉ, la 5ᵉ, la 3ᵉ et la Terminale ont au moins 10 exercices par chapitre
for (const slug of Object.keys({ ...EXTRA_EXERCISES_6E, ...EXTRA_EXERCISES_5E, ...EXTRA_EXERCISES_3E, ...EXTRA_EXERCISES_TERMINALE })) {
  if (!slugs.has(slug)) errors.push(`exercices ajoutés pour un chapitre inconnu : ${slug}`);
}
for (const ch of ALL_SEED_CHAPTERS) {
  if (['6e', '5e', '3e', 'terminale'].includes(ch.gradeLevel) && ch.exercises.length < 10) {
    errors.push(`${ch.slug} : ${ch.exercises.length} exercices (10 attendus en 6ᵉ, 5ᵉ, 3ᵉ et Terminale)`);
  }
}

// 1 ter. L’affichage mélange les options : la bonne réponse ne doit pas rester presque toujours en tête
const qcms = ALL_SEED_CHAPTERS.flatMap((ch) => ch.exercises.filter((e) => e.options));
const firstShown = qcms.filter((e) => stableShuffle(e.options!, e.prompt)[0] === e.correctAnswer).length;
if (firstShown > qcms.length * 0.4) errors.push(`bonne réponse affichée en premier dans ${firstShown}/${qcms.length} QCM`);

// 2. Questions générées (aléatoires : plusieurs tirages par chapitre, tous modes et difficultés)
const chapters = ALL_SEED_CHAPTERS.map((ch, i) => ({ ...ch, id: i + 1 })) as unknown as ChapterItem[];
const exMap = new Map<number, SeedChapterExerciseRef[]>(
  chapters.map((ch, i) => [
    ch.id,
    ALL_SEED_CHAPTERS[i].exercises.map((ex) => ({ ...ex, chapterId: ch.id })),
  ])
);
let generated = 0;
for (const ch of chapters) {
  for (const mode of ['mixte', 'qcm', 'numerique'] as const) {
    for (const difficulty of ['decouverte', 'standard', 'defi'] as const) {
      for (let run = 0; run < 3; run++) {
        for (const q of generateDynamicQuiz([ch], chapters, exMap, { questionCount: 10, difficulty, mode })) {
          generated++;
          checkQuestion(`généré ${ch.slug} (${mode}/${difficulty}, ${q.origin})`, q);
        }
      }
    }
  }
}

const unique = [...new Set(errors)];
if (unique.length) {
  console.error(unique.join('\n'));
  console.error(`\n${unique.length} problème(s)`);
  process.exit(1);
}
const total = ALL_SEED_CHAPTERS.reduce((n, ch) => n + ch.exercises.length, 0);
console.log(`exercices OK (${ALL_SEED_CHAPTERS.length} chapitres, ${total} exercices, ${generated} questions générées)`);
