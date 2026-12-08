import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Atom,
  Award,
  Calculator,
  CheckCircle2,
  ChevronRight,
  Dna,
  Feather,
  HelpCircle,
  Landmark,
  Languages,
  Send,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import {
  ENGLISH_GRADE_FOCUS,
  FRENCH_GRADE_FOCUS,
  GRADE_LEVELS,
  HG_GRADE_FOCUS,
  PHYSICS_GRADE_FOCUS,
  SUBJECTS,
  SVT_GRADE_FOCUS,
} from '../db/levels.ts';
import { isPlainLeftClick, parsePath, toPath } from '../lib/routes.ts';
import {
  computeRealTimePrediction,
  evaluateExerciseAnswer,
  type AttemptSample,
} from '../services/predictionEngine.ts';
import type {
  AccentColor,
  BadgeItem,
  ChapterItem,
  ChapterProgress,
  GradeLevel,
  LayoutDensity,
  MistakeItem,
  PredictionMetrics,
  SubjectId,
  ThemeMode,
} from '../types/learning.ts';
import type { PrintableDocument } from '../utils/printExport.tsx';
import { stableShuffle } from '../utils/stableShuffle.ts';
import { Viewport3D } from './Viewport3D.tsx';
import type { MissionResult } from '../missions/types.ts';
import { ChapterStudyDeck } from './ChapterStudyDeck.tsx';

interface ChapterWorkspaceProps {
  chapters: ChapterItem[];
  selectedSubject: SubjectId;
  onSelectSubject: (subject: SubjectId) => void;
  selectedGrade: GradeLevel;
  onSelectGrade: (grade: GradeLevel) => void;
  selectedChapterId: number | null;
  onSelectChapter: (chapterId: number) => void;
  progressList: ChapterProgress[];
  themeMode: ThemeMode;
  accentColor: AccentColor;
  layoutDensity: LayoutDensity;
  showGrid: boolean;
  isAuthenticated: boolean;
  backendAvailable?: boolean;
  signingIn?: boolean;
  onRequireSignIn: () => Promise<boolean>;
  /** Sans compte : XP et bonne réponse comptées dans la progression de l'appareil (audit 4.4) */
  onLocalXp?: (xp: number, correct: boolean) => void;
  apiFetch: (url: string, options?: RequestInit) => Promise<Response>;
  onAttemptRecorded: (
    prog: ChapterProgress,
    newXp: number,
    newBadges: BadgeItem[]
  ) => void;
  onLaunchDynamicQuiz?: (chapterId: number) => void;
  onXpSynced?: (newTotalXp: number, newBadges: BadgeItem[]) => void;
  onPrintDocument?: (doc: PrintableDocument) => void;
  onMistakeRecorded?: (mistake: MistakeItem) => void;
  onMissionComplete?: (r: MissionResult) => void | Promise<number | null>;
  onMissionFailed?: (r: MissionResult, chapter: ChapterItem) => void;
  missionXpEnabled?: boolean;
}

const ACCENT_RING_MAP: Record<AccentColor, string> = {
  indigo: 'bg-indigo-600 text-white hover:bg-indigo-700',
  emerald: 'bg-emerald-600 text-white hover:bg-emerald-700',
  amber: 'bg-amber-600 text-white hover:bg-amber-700',
  sky: 'bg-sky-600 text-white hover:bg-sky-700',
};

export const ChapterWorkspace: React.FC<ChapterWorkspaceProps> = ({
  chapters,
  selectedSubject,
  onSelectSubject,
  selectedGrade,
  onSelectGrade,
  selectedChapterId,
  onSelectChapter,
  progressList,
  themeMode,
  accentColor,
  layoutDensity,
  showGrid,
  isAuthenticated,
  backendAvailable = true,
  signingIn = false,
  onRequireSignIn,
  onLocalXp,
  apiFetch,
  onAttemptRecorded,
  onLaunchDynamicQuiz,
  onXpSynced,
  onPrintDocument,
  onMistakeRecorded,
  onMissionComplete,
  onMissionFailed,
  missionXpEnabled,
}) => {
  const subjectChapters = useMemo(
    () => chapters.filter((c) => (c.subject || 'mathematics') === selectedSubject),
    [chapters, selectedSubject]
  );

  const gradeChapters = useMemo(
    () => subjectChapters.filter((c) => c.gradeLevel === selectedGrade),
    [subjectChapters, selectedGrade]
  );

  const activeChapter = useMemo(() => {
    const found = subjectChapters.find((c) => c.id === selectedChapterId);
    if (found && found.gradeLevel === selectedGrade) return found;
    return gradeChapters[0] || subjectChapters[0] || null;
  }, [subjectChapters, gradeChapters, selectedChapterId, selectedGrade]);

  // La scène et le cours sont sous les cartes : après le choix d'un chapitre (ou à l'arrivée par son adresse),
  // on y descend si la zone n'est pas déjà à l'écran — sinon, sur téléphone, rien ne semble se passer
  const workspaceRef = useRef<HTMLDivElement>(null);
  const revealWorkspace = useCallback((smooth: boolean) => {
    requestAnimationFrame(() => {
      const el = workspaceRef.current;
      if (!el || el.getBoundingClientRect().top < window.innerHeight * 0.5) return;
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ behavior: smooth && !reduce ? 'smooth' : 'auto', block: 'start' });
    });
  }, []);
  const arrivalSlugRef = useRef(parsePath(window.location.pathname)?.chapterSlug ?? null);
  useEffect(() => {
    if (!arrivalSlugRef.current || activeChapter?.slug !== arrivalSlugRef.current) return;
    arrivalSlugRef.current = null;
    revealWorkspace(false);
  }, [activeChapter?.slug, revealWorkspace]);

  const progressMap = useMemo(() => {
    const map = new Map<number, ChapterProgress>();
    for (const p of progressList) {
      map.set(p.chapterId, p);
    }
    return map;
  }, [progressList]);

  const [activeExerciseIdx, setActiveExerciseIdx] = useState(0);
  const [answerInput, setAnswerInput] = useState('');
  const [showHint, setShowHint] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    isCorrect: boolean;
    explanation: string;
    xpEarned: number;
    prediction?: PredictionMetrics;
    newBadges?: BadgeItem[];
  } | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [localAttemptsByChapter, setLocalAttemptsByChapter] = useState<
    Record<number, Array<AttemptSample & { exerciseId: number }>>
  >({});

  const startTimeRef = useRef<number>(performance.now());

  useEffect(() => {
    setActiveExerciseIdx(0);
    setAnswerInput('');
    setShowHint(false);
    setFeedback(null);
    setSubmitError(null);
    startTimeRef.current = performance.now();
  }, [activeChapter?.id]);

  const handleSelectExercise = (idx: number) => {
    setActiveExerciseIdx(idx);
    setAnswerInput('');
    setShowHint(false);
    setFeedback(null);
    setSubmitError(null);
    startTimeRef.current = performance.now();
  };

  const activeGradeMeta = GRADE_LEVELS.find((g) => g.id === selectedGrade);
  const activeChapterProg = activeChapter ? progressMap.get(activeChapter.id) : undefined;
  const estimatedRate = feedback?.prediction?.predictedSuccessRate ?? activeChapterProg?.predictedSuccessRate ?? null;
  const activeExercise = activeChapter?.exercises[activeExerciseIdx] || null;
  // Les données placent la bonne réponse en premier : on mélange, toujours dans le même ordre pour un exercice donné
  const shownOptions = useMemo(
    () => (activeExercise?.options ? stableShuffle(activeExercise.options, activeExercise.prompt) : null),
    [activeExercise]
  );

  // Correction locale (sans compte ou hors ligne) : corrigés téléchargés dès que l'élève commence à répondre,
  // pour que « Valider » n'attende pas les 140 Ko de chapitres
  const needsLocalCorrection = !backendAvailable || !isAuthenticated;
  const startedAnswering = answerInput.trim() !== '';
  useEffect(() => {
    if (needsLocalCorrection && startedAnswering) void import('../db/curriculumData.ts').catch(() => undefined);
  }, [needsLocalCorrection, startedAnswering]);

  const handleSubmitAnswer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeExercise || !activeChapter || !answerInput.trim() || submitting || signingIn) return;

    setSubmitting(true);
    setSubmitError(null);
    const responseTimeMs = Math.round(performance.now() - startTimeRef.current);

    // Correction dans le navigateur : sans compte (le contenu reste utilisable sans compte, moins de 15 ans compris)
    // ou serveur injoignable. Seule la sauvegarde sur le serveur demande un compte.
    if (!backendAvailable || !isAuthenticated) {
      let seedChapters;
      try {
        seedChapters = (await import('../db/curriculumData.ts')).ALL_SEED_CHAPTERS;
      } catch {
        // Corrigés pas encore téléchargés et réseau coupé : on débloque le bouton au lieu de rester « en cours »
        setSubmitError('Erreur réseau.');
        setSubmitting(false);
        return;
      }
      const seedChap = seedChapters.find((c) => c.slug === activeChapter.slug);
      const seedEx = seedChap?.exercises.find((ex) => ex.orderIndex === activeExercise.orderIndex);
      if (seedEx) {
        const isCorrect = evaluateExerciseAnswer(
          seedEx.exerciseType,
          answerInput.trim(),
          seedEx.correctAnswer,
          seedEx.numericTolerance
        );
        const prevAttempts = localAttemptsByChapter[activeChapter.id] || [];
        const nextAttempts = [
          ...prevAttempts,
          {
            exerciseId: activeExercise.id,
            isCorrect,
            responseTimeMs,
            createdAt: new Date(),
          },
        ];
        setLocalAttemptsByChapter((prev) => ({
          ...prev,
          [activeChapter.id]: nextAttempts,
        }));
        const solvedCount = new Set(
          nextAttempts.filter((a) => a.isCorrect).map((a) => a.exerciseId)
        ).size;
        const totalCount = activeChapter.exercises.length;
        const prediction = computeRealTimePrediction(nextAttempts, totalCount, solvedCount);

        const localProgress: ChapterProgress = {
          id: activeChapter.id,
          userId: 0,
          chapterId: activeChapter.id,
          completedExercisesCount: solvedCount,
          totalExercisesCount: totalCount,
          masteryScore: prediction.masteryScore,
          predictedSuccessRate: prediction.predictedSuccessRate,
          status:
            solvedCount >= totalCount
              ? 'completed'
              : nextAttempts.length > 0
                ? 'in_progress'
                : 'not_started',
          lastPracticedAt: new Date().toISOString(),
          completedAt: solvedCount >= totalCount ? new Date().toISOString() : null,
        };

        setFeedback({
          isCorrect,
          explanation: seedEx.explanation,
          xpEarned: isCorrect ? seedEx.xpValue : 0,
          prediction,
        });
        onLocalXp?.(isCorrect ? seedEx.xpValue : 0, isCorrect);
        if (!isCorrect && onMistakeRecorded) {
          onMistakeRecorded({
            key: `ex-${activeExercise.id}`,
            exerciseId: activeExercise.id,
            chapterId: activeChapter.id,
            chapterTitle: activeChapter.title,
            subject: activeChapter.subject || 'mathematics',
            gradeLevel: activeChapter.gradeLevel,
            exerciseType: activeExercise.exerciseType,
            prompt: activeExercise.prompt,
            hint: activeExercise.hint,
            options: activeExercise.options,
            explanation: seedEx.explanation,
            correctAnswer: seedEx.correctAnswer,
            lastSubmittedAnswer: answerInput.trim(),
            wrongCount: 1,
            lastWrongAt: new Date().toISOString(),
            resolved: false,
            source: 'exercise',
          });
        }
        onAttemptRecorded(localProgress, 0, []);
      }
      setSubmitting(false);
      return;
    }

    try {
      const res = await apiFetch('/api/progress/attempt', {
        method: 'POST',
        body: JSON.stringify({
          exerciseId: activeExercise.id,
          submittedAnswer: answerInput.trim(),
          responseTimeMs,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Erreur lors de la validation.');
      }

      setFeedback({
        isCorrect: data.isCorrect,
        explanation: data.explanation,
        xpEarned: data.xpEarned,
        prediction: data.prediction,
        newBadges: data.newlyUnlockedBadges,
      });

      if (!data.isCorrect && onMistakeRecorded) {
        onMistakeRecorded({
          key: `ex-${activeExercise.id}`,
          exerciseId: activeExercise.id,
          chapterId: activeChapter.id,
          chapterTitle: activeChapter.title,
          subject: activeChapter.subject || 'mathematics',
          gradeLevel: activeChapter.gradeLevel,
          exerciseType: activeExercise.exerciseType,
          prompt: activeExercise.prompt,
          hint: activeExercise.hint,
          options: activeExercise.options,
          explanation: data.explanation || '',
          lastSubmittedAnswer: answerInput.trim(),
          wrongCount: 1,
          lastWrongAt: new Date().toISOString(),
          resolved: false,
          source: 'exercise',
        });
      }

      if (data.progress) {
        onAttemptRecorded(data.progress, data.userXp, data.newlyUnlockedBadges || []);
      }
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : 'Erreur réseau.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!activeChapter) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-12 text-center text-slate-600 dark:text-slate-400">
        Chargement du programme scientifique...
      </div>
    );
  }

  const activeSubjectMeta = SUBJECTS.find((s) => s.id === selectedSubject) || SUBJECTS[0];
  const activeGradeFocus =
    selectedSubject === 'physics_chemistry'
      ? PHYSICS_GRADE_FOCUS[selectedGrade]
      : selectedSubject === 'svt'
        ? SVT_GRADE_FOCUS[selectedGrade]
        : selectedSubject === 'history_geography'
          ? HG_GRADE_FOCUS[selectedGrade]
          : selectedSubject === 'french_philosophy'
            ? FRENCH_GRADE_FOCUS[selectedGrade]
            : selectedSubject === 'english_lv1'
              ? ENGLISH_GRADE_FOCUS[selectedGrade]
              : activeGradeMeta?.focus;

  const padClass = layoutDensity === 'compact' ? 'p-4' : 'p-6';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Sélecteur de discipline (6 matières du tronc commun 6ᵉ → Terminale) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="grid grid-cols-2 sm:inline-flex sm:flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 sm:self-start">
          {SUBJECTS.map((subj) => {
            const active = selectedSubject === subj.id;
            const Icon =
              subj.id === 'physics_chemistry'
                ? Atom
                : subj.id === 'svt'
                  ? Dna
                  : subj.id === 'history_geography'
                    ? Landmark
                    : subj.id === 'french_philosophy'
                      ? Feather
                      : subj.id === 'english_lv1'
                        ? Languages
                        : Calculator;
            return (
              <button
                key={subj.id}
                type="button"
                onClick={() => onSelectSubject(subj.id)}
                aria-pressed={active}
                className={`inline-flex items-center gap-2 px-3 sm:px-3.5 py-2 min-h-11 md:min-h-0 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{subj.shortLabel}</span>
              </button>
            );
          })}
        </div>

        <div className="text-xs text-slate-500 dark:text-slate-400">
          {/* Nombre réel de chapitres, écrit une fois pour la matière choisie (audit 3.3) */}
          {activeSubjectMeta.tagline} · <span>{`${subjectChapters.length} chapitres`}</span>
        </div>
      </div>

      {/* En-tête de section & Sélecteur de niveau 6e -> Terminale */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-2xl">
          {/* Titre d'abord, précision en dessous : l'œil lit l'essentiel en premier */}
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
            {activeSubjectMeta.label} · {activeGradeMeta?.label}
          </h1>
          <div className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">
            {activeGradeMeta?.cycle} · {activeGradeFocus}
          </div>
        </div>

        {/* Sélecteur segmenté de niveau scolaire */}
        <div className="flex flex-nowrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full self-start lg:self-auto">
          {GRADE_LEVELS.map((grade) => {
            const active = selectedGrade === grade.id;
            return (
              <button
                key={grade.id}
                type="button"
                onClick={() => onSelectGrade(grade.id)}
                className={`px-2.5 sm:px-3 py-1.5 min-h-11 md:min-h-0 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {grade.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Sélecteur de chapitres du niveau actif */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {gradeChapters.map((ch, chIdx) => {
          const isSelected = ch.id === activeChapter.id;
          const prog = progressMap.get(ch.id);
          const completed = prog?.status === 'completed';
          const mastery = Math.round(prog?.masteryScore ?? 0);

          return (
            <a
              key={ch.id}
              href={toPath({ section: 'curriculum', subject: selectedSubject, grade: ch.gradeLevel, chapterSlug: ch.slug })}
              onClick={(e) => {
                if (!isPlainLeftClick(e)) return; // Ctrl/⌘-clic : nouvel onglet sur l'adresse du chapitre
                e.preventDefault();
                onSelectChapter(ch.id);
                revealWorkspace(true);
              }}
              aria-current={isSelected ? 'page' : undefined}
              className={`block text-left rounded-xl border ${padClass} transition-colors cursor-pointer ${
                isSelected
                  ? 'border-slate-900 dark:border-white bg-white dark:bg-slate-900 shadow-sm'
                  : 'border-slate-200 dark:border-slate-800 bg-white/60 dark:bg-slate-900/50 hover:bg-white dark:hover:bg-slate-900'
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                <span>
                  {/* Position dans le niveau : orderIndex vaut 101, 102… pour certaines matières */}
                  Chapitre 0{chIdx + 1} · {ch.estimatedMinutes} min · {ch.xpReward} XP
                </span>
                {completed && (
                  <span className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Validé
                  </span>
                )}
              </div>
              <div className="mt-1.5 text-base font-semibold text-slate-900 dark:text-white">
                {ch.title}
              </div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                {ch.subtitle}
              </p>
              <div className="mt-3 flex items-center justify-between text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                <span>Maîtrise : {mastery}%</span>
                <span>
                  {prog?.completedExercisesCount ?? 0}/{ch.exercises.length} exercices
                </span>
              </div>
              <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-indigo-600 dark:bg-indigo-400 transition-all duration-300"
                  style={{ width: `${mastery}%` }}
                />
              </div>
            </a>
          );
        })}
      </div>

      {/* Espace de travail principal en deux zones (Scène 3D + Quiz/Prédiction) */}
      <div ref={workspaceRef} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start scroll-mt-36 lg:scroll-mt-24">
        {/* Colonne gauche : Scène 3D WebGL + Synthèse théorique */}
        {/* Sous lg, les colonnes s'effacent (contents) : 3D, exercice, cours, puis réussite */}
        <div className="contents lg:block lg:col-span-7 lg:space-y-5">
          <div className="order-1">
          <Viewport3D
            onMissionComplete={onMissionComplete}
            onMissionFailed={(r) => onMissionFailed?.(r, activeChapter)}
            missionXpEnabled={missionXpEnabled}
            preset={activeChapter.scenePreset}
            chapterSlug={activeChapter.slug}
            chapterTitle={activeChapter.title}
            defaultParams={activeChapter.defaultParams}
            themeMode={themeMode}
            accentColor={accentColor}
            showGrid={showGrid}
          />
          </div>

          <div className="order-3">
          <ChapterStudyDeck
            chapter={activeChapter}
            padClass={padClass}
            accentColor={accentColor}
            isAuthenticated={isAuthenticated}
            backendAvailable={backendAvailable}
            onRequireSignIn={onRequireSignIn}
            apiFetch={apiFetch}
            onXpSynced={onXpSynced}
            onPrintDocument={onPrintDocument}
          />
          </div>
        </div>

        {/* Colonne droite : Prédiction temps réel + Exercices & Quiz interactifs */}
        <div className="contents lg:block lg:col-span-5 lg:space-y-5">
          {/* Carte de prédiction bayésienne en temps réel */}
          <div
            className={`order-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${padClass}`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <TrendingUp className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <span>Réussite estimée</span>
              </div>
              {/* Estimation calculée sur les réponses : rien à montrer avant la première réponse */}
              <span className="text-lg font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                {estimatedRate == null ? '—' : `${Math.round(estimatedRate)}%`}
              </span>
            </div>
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              {feedback?.prediction?.recommendedAction ||
                (isAuthenticated
                  ? 'Calculé en temps réel à partir de vos réponses et de votre temps de résolution.'
                  : 'Connecte-toi pour enregistrer ta progression en ligne.')}
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Maîtrise</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {Math.round(activeChapterProg?.masteryScore ?? 0)}%
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Exercices</div>
                <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {activeChapterProg?.completedExercisesCount ?? 0}/
                  {activeChapter.exercises.length}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Statut</div>
                <div className="font-medium text-slate-900 dark:text-white">
                  {activeChapterProg?.status === 'completed'
                    ? 'Maîtrisé'
                    : activeChapterProg?.status === 'in_progress'
                      ? 'En cours'
                      : 'À débuter'}
                </div>
              </div>
            </div>
          </div>

          {/* Zone d'exercice interactif */}
          <div
            className={`order-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 ${padClass}`}
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Exercices pratiques & Quiz
              </div>
              <div className="flex items-center gap-1">
                {activeChapter.exercises.map((ex, idx) => (
                  <button
                    key={ex.id}
                    type="button"
                    onClick={() => handleSelectExercise(idx)}
                    className={`w-7 h-7 rounded-md text-xs font-mono tabular-nums font-semibold transition-colors cursor-pointer ${
                      activeExerciseIdx === idx
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>
            </div>

            {activeExercise && (
              <form onSubmit={handleSubmitAnswer} className="mt-4 space-y-4">
                <div className="text-xs text-slate-500 dark:text-slate-400">
                  {activeExercise.exerciseType === 'quiz' ? 'Quiz interactif' : 'Exercice numérique'}{' '}
                  · +{activeExercise.xpValue} XP
                </div>

                <p className="text-sm font-medium leading-relaxed text-slate-900 dark:text-slate-100">
                  {activeExercise.prompt}
                </p>

                {shownOptions ? (
                  <div className="space-y-2">
                    {shownOptions.map((opt) => {
                      const chosen = answerInput === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          onClick={() => setAnswerInput(opt)}
                          className={`w-full text-left px-3.5 py-2.5 text-sm rounded-lg border transition-colors cursor-pointer ${
                            chosen
                              ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/50 text-slate-900 dark:text-white font-medium'
                              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div>
                    <input
                      type="text"
                      value={answerInput}
                      onChange={(e) => setAnswerInput(e.target.value)}
                      placeholder="Saisissez votre résultat numérique (ex: 12 ou 0.75)"
                      className="w-full px-3.5 py-2.5 text-sm font-mono tabular-nums rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                    />
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => setShowHint((h) => !h)}
                    className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>{showHint ? 'Masquer l’indice' : 'Afficher un indice'}</span>
                  </button>

                  <button
                    type="submit"
                    disabled={submitting || signingIn || !answerInput.trim()}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg transition-colors disabled:opacity-50 cursor-pointer ${ACCENT_RING_MAP[accentColor]}`}
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>
                      {signingIn
                        ? 'Connexion...'
                        : submitting
                          ? 'Analyse...'
                          : 'Valider la réponse'}
                    </span>
                  </button>
                </div>

                {showHint && (
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300">
                    Indice : {activeExercise.hint}
                  </div>
                )}

                {submitError && (
                  <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
                    {submitError}
                  </div>
                )}

                {feedback && (
                  <div
                    className={`p-3.5 rounded-lg border text-xs space-y-2 ${
                      feedback.isCorrect
                        ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200'
                        : 'bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200'
                    }`}
                  >
                    <div className="font-semibold flex items-center justify-between">
                      <span>
                        {feedback.isCorrect
                          ? `Réponse exacte ! (+${feedback.xpEarned} XP)`
                          : 'À retravailler — voici le raisonnement :'}
                      </span>
                      {activeExerciseIdx < activeChapter.exercises.length - 1 && (
                        <button
                          type="button"
                          onClick={() => handleSelectExercise(activeExerciseIdx + 1)}
                          className="inline-flex items-center gap-1 underline font-semibold cursor-pointer"
                        >
                          <span>Suivant</span>
                          <ChevronRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <p className="leading-relaxed">{feedback.explanation}</p>
                    {feedback.newBadges && feedback.newBadges.length > 0 && (
                      <div className="pt-2 border-t border-emerald-200 dark:border-emerald-800 flex items-center gap-2 font-semibold">
                        <Award className="w-4 h-4 shrink-0" />
                        <span>
                          Nouveau badge débloqué :{' '}
                          {feedback.newBadges.map((b) => b.title).join(', ')}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </form>
            )}

            {onLaunchDynamicQuiz && (
              <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Besoin d’un entraînement varié ?
                </span>
                <button
                  type="button"
                  onClick={() => onLaunchDynamicQuiz(activeChapter.id)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Créer un quiz sur ce chapitre</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
