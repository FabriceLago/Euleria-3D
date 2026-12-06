import type { SeedChapter, SeedExercise } from './curriculumData.ts';

/** Exercice sans numéro : le numéro est attribué à la suite des exercices du chapitre. */
export type NewExercise = Omit<SeedExercise, 'orderIndex'>;

/** QCM : la première option est la bonne réponse (l’affichage les mélange). */
export const qcm = (
  xpValue: number,
  prompt: string,
  options: [string, ...string[]],
  hint: string,
  explanation: string
): NewExercise => ({
  exerciseType: 'quiz',
  prompt,
  hint,
  options,
  correctAnswer: options[0],
  numericTolerance: 0,
  explanation,
  xpValue,
});

/** Réponse numérique saisie par l’élève, acceptée à ± tolérance. */
export const num = (
  xpValue: number,
  prompt: string,
  answer: number,
  numericTolerance: number,
  hint: string,
  explanation: string
): NewExercise => ({
  exerciseType: 'practice',
  prompt,
  hint,
  options: null,
  correctAnswer: String(answer),
  numericTolerance,
  explanation,
  xpValue,
});

/** Ajoute les exercices supplémentaires d’un chapitre (par slug) après ses exercices existants. */
export function withExtraExercises(
  chapters: SeedChapter[],
  extra: Record<string, NewExercise[]>
): SeedChapter[] {
  return chapters.map((ch) => {
    const more = extra[ch.slug];
    if (!more) return ch;
    const start = Math.max(0, ...ch.exercises.map((e) => e.orderIndex));
    return {
      ...ch,
      exercises: [...ch.exercises, ...more.map((ex, i) => ({ ...ex, orderIndex: start + i + 1 }))],
    };
  });
}
