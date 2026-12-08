import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import express from 'express';
import { WebSocketServer, WebSocket } from 'ws';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import { adminAuth } from './src/lib/firebase-admin.ts';
import {
  acceptChatRules,
  AgeRequiredError,
  confirmAgeAndCreateUser,
  deleteUserAccount,
  getLeaderboard,
  getOrCreateUser,
  getUserByUid,
  purgeInactiveUsers,
  setLeaderboardOptIn,
  updateUserPreferences,
} from './src/db/users.ts';
import { hasMinimumAge, MIN_ACCOUNT_AGE } from './src/db/age.ts';
import { APP_ROUTE_PATTERN } from './src/lib/routes.ts';
import { escapeHtml, renderAppHtml, renderSitemap, seoForPath } from './src/lib/seoPages.ts';
import {
  assertValidChapterCardKey,
  awardDynamicQuizXp,
  importGuestXp,
  createChatMessage,
  getChapterExercisesForGenerator,
  getChapterFlashcardsAndSheet,
  getFullCurriculum,
  getStudyRoomsWithMessages,
  getUserDashboardData,
  getUserExamHistory,
  getUserMistakesNotebook,
  getUserStudyPlan,
  recordExamSession,
  recordExerciseAttempt,
  recordFlashcardReview,
  reportChatMessage,
  ValidationError,
} from './src/db/learning.ts';
import {
  evaluateDynamicQuestionAnswer,
  generateDynamicQuiz,
  sanitizeQuizQuestions,
  type GeneratedQuizQuestion,
  type QuizDifficulty,
  type QuizMode,
} from './src/services/dynamicQuizEngine.ts';
import { evaluateExerciseAnswer } from './src/services/predictionEngine.ts';
import {
  buildMockExamQuestions,
  getExamPresetBySlug,
  gradeMockExam,
  MOCK_EXAM_PRESETS,
  sanitizeExamQuestions,
  type GeneratedExamQuestion,
  type MockExamPreset,
} from './src/services/mockExamEngine.ts';
import {
  computeSm2NextState,
  type FlashcardRating,
} from './src/services/flashcardEngine.ts';
import type { ChapterItem, GradeLevel, SubjectId } from './src/types/learning.ts';
import { validateMissionCompletion } from './src/missions/serverValidation.ts';
import { guestImportXp } from './src/lib/guestProgress.ts';
import { pingDb } from './src/db/index.ts';
import { makeTextTranslator, parseLang, requestLang, reverseDict, translateDeep, type Dict, type Lang } from './src/i18n/core.ts';
import enDict from './src/i18n/locales/en.json' with { type: 'json' };
import nlDict from './src/i18n/locales/nl.json' with { type: 'json' };

// Dictionnaires de traduction (FR → langue) et inverses (langue → FR) pour corriger les réponses
const DICTS: Record<Lang, Dict> = { fr: {}, en: enDict as Dict, nl: nlDict as Dict };
const REVERSE_DICTS: Record<Lang, Dict> = { fr: {}, en: reverseDict(DICTS.en), nl: reverseDict(DICTS.nl) };
function reqLang(req: { query?: unknown; url?: string }): Lang {
  const q = (req as express.Request).query;
  if (q && typeof q === 'object') return parseLang((q as Record<string, unknown>).lang);
  return parseLang(new URL(req.url || '/', 'http://x').searchParams.get('lang'));
}
/** Réponse saisie dans la langue de l'élève → texte français de référence. */
function answerToFr(answer: string, lang: Lang): string {
  return REVERSE_DICTS[lang][answer] ?? answer;
}

const PORT = Number(process.env.PORT) || 3000;
const DIST_DIR = path.resolve(process.cwd(), 'dist');
const RUNNING_UNDER_TSX = process.execArgv.some((arg) => arg.includes('tsx'));
const IS_PROD =
  process.env.NODE_ENV === 'production' ||
  (!RUNNING_UNDER_TSX && fs.existsSync(path.join(DIST_DIR, 'index.html')));

interface ConnectedClient {
  clientId: string;
  ws: WebSocket;
  userUid: string | null;
  dbUserId: number | null;
  displayName: string;
  gradeLevel: string;
  roomSlug: string;
  duelCode: string | null;
  lang: Lang;
}

interface DuelParticipantInternal {
  client: ConnectedClient;
  score: number;
  correctCount: number;
  answeredCurrent: boolean;
  xpAwarded: number;
}

interface DuelRoomInternal {
  code: string;
  hostClientId: string;
  subject: SubjectId | 'all';
  gradeLevel: GradeLevel;
  status: 'waiting' | 'active' | 'finished';
  questions: GeneratedQuizQuestion[];
  currentIndex: number;
  questionTimeLimitMs: number;
  questionStartedAt: number | null;
  participants: Map<string, DuelParticipantInternal>;
  lastRoundReveal: {
    questionId: string;
    prompt: string;
    correctAnswer: string;
    explanation: string;
  } | null;
  roundTimer: ReturnType<typeof setTimeout> | null;
  createdAt: number;
}

const clients = new Set<ConnectedClient>();
const duelRooms = new Map<string, DuelRoomInternal>();

function sendToClient(client: ConnectedClient, event: string, payload: unknown) {
  if (client.ws.readyState === WebSocket.OPEN) {
    client.ws.send(JSON.stringify({ event, payload: translateDeep(payload, DICTS[client.lang]) }));
  }
}

function getDuelLobbyPayload() {
  return Array.from(duelRooms.values())
    .filter((room) => room.status !== 'finished' && room.participants.size > 0)
    .sort((a, b) => b.createdAt - a.createdAt)
    .slice(0, 15)
    .map((room) => {
      const host = room.participants.get(room.hostClientId);
      return {
        code: room.code,
        hostName: host?.client.displayName || 'Hôte',
        subject: room.subject,
        gradeLevel: room.gradeLevel,
        status: room.status,
        playerCount: room.participants.size,
        maxPlayers: 6,
        questionCount: room.questions.length,
      };
    });
}

function broadcastDuelLobby() {
  broadcastEvent('duel:lobby', { rooms: getDuelLobbyPayload() });
}

function broadcastDuelState(room: DuelRoomInternal) {
  const activeQ =
    room.status === 'active' && room.currentIndex < room.questions.length
      ? room.questions[room.currentIndex]
      : null;

  const participants = Array.from(room.participants.values())
    .map((p) => ({
      clientId: p.client.clientId,
      displayName: p.client.displayName,
      gradeLevel: p.client.gradeLevel,
      score: p.score,
      correctCount: p.correctCount,
      answeredCurrent: p.answeredCurrent,
      isHost: p.client.clientId === room.hostClientId,
      xpAwarded: p.xpAwarded,
    }))
    .sort((a, b) => b.score - a.score);

  for (const p of room.participants.values()) {
    sendToClient(p.client, 'duel:state', {
      code: room.code,
      subject: room.subject,
      gradeLevel: room.gradeLevel,
      status: room.status,
      currentIndex: room.currentIndex,
      totalQuestions: room.questions.length,
      questionTimeLimitMs: room.questionTimeLimitMs,
      questionStartedAt: room.questionStartedAt,
      currentQuestion: activeQ
        ? {
            id: activeQ.id,
            chapterTitle: activeQ.chapterTitle,
            gradeLevel: activeQ.gradeLevel,
            exerciseType: activeQ.exerciseType,
            prompt: activeQ.prompt,
            options: activeQ.options,
          }
        : null,
      participants,
      myClientId: p.client.clientId,
      lastRoundReveal: room.lastRoundReveal,
    });
  }
}

async function finishDuelRoom(room: DuelRoomInternal) {
  if (room.roundTimer) {
    clearTimeout(room.roundTimer);
    room.roundTimer = null;
  }
  room.status = 'finished';
  room.questionStartedAt = null;

  const ranked = Array.from(room.participants.values()).sort((a, b) => b.score - a.score);
  const topScore = ranked[0]?.score ?? 0;
  let anyXpAwarded = false;
  // Pas d'XP pour un duel en solo ou contre soi-même (plusieurs onglets du même compte)
  const distinctUsers = new Set(ranked.map((p) => p.client.dbUserId).filter(Boolean)).size;
  const awarded = new Set<number>();

  for (const p of ranked) {
    if (distinctUsers >= 2 && p.correctCount > 0 && p.client.dbUserId && !awarded.has(p.client.dbUserId)) {
      awarded.add(p.client.dbUserId);
      const reward = capDailyXp(p.client.dbUserId, p.score === topScore && topScore > 0 ? 30 : 15);
      if (reward === 0) continue;
      try {
        await awardDynamicQuizXp(p.client.dbUserId, reward);
        p.xpAwarded = reward;
        anyXpAwarded = true;
      } catch {
        // Non-blocking XP reward
      }
    }
  }

  broadcastDuelState(room);
  broadcastDuelLobby();

  if (anyXpAwarded) {
    try {
      const leaderboard = await getLeaderboard(25);
      broadcastEvent('leaderboard:updated', { leaderboard });
    } catch {
      // Ignore transient broadcast error
    }
  }
}

function advanceDuelRound(room: DuelRoomInternal) {
  if (room.roundTimer) {
    clearTimeout(room.roundTimer);
    room.roundTimer = null;
  }
  if (room.status !== 'active') return;

  const prevQ = room.questions[room.currentIndex];
  if (prevQ) {
    room.lastRoundReveal = {
      questionId: prevQ.id,
      prompt: prevQ.prompt,
      correctAnswer: prevQ.correctAnswer,
      explanation: prevQ.explanation,
    };
  }

  const nextIdx = room.currentIndex + 1;
  if (nextIdx >= room.questions.length) {
    void finishDuelRoom(room);
    return;
  }

  room.currentIndex = nextIdx;
  room.questionStartedAt = Date.now();
  for (const p of room.participants.values()) {
    p.answeredCurrent = false;
  }

  broadcastDuelState(room);

  room.roundTimer = setTimeout(() => {
    advanceDuelRound(room);
  }, room.questionTimeLimitMs);
}

function removeClientFromDuel(client: ConnectedClient) {
  if (!client.duelCode) return;
  const code = client.duelCode;
  client.duelCode = null;
  const room = duelRooms.get(code);
  if (!room) return;

  room.participants.delete(client.clientId);
  if (room.participants.size === 0) {
    if (room.roundTimer) clearTimeout(room.roundTimer);
    duelRooms.delete(code);
    broadcastDuelLobby();
    return;
  }

  if (room.hostClientId === client.clientId) {
    const nextHost = room.participants.values().next().value;
    if (nextHost) room.hostClientId = nextHost.client.clientId;
  }

  broadcastDuelState(room);
  broadcastDuelLobby();
}

function pruneStaleDuels() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [code, room] of duelRooms.entries()) {
    if (room.createdAt < cutoff || room.participants.size === 0) {
      if (room.roundTimer) clearTimeout(room.roundTimer);
      duelRooms.delete(code);
    }
  }
}

function broadcastEvent(event: string, payload: unknown, filterRoomSlug?: string) {
  const serialized = JSON.stringify({ event, payload });
  for (const client of clients) {
    if (client.ws.readyState !== WebSocket.OPEN) continue;
    if (filterRoomSlug && client.roomSlug !== filterRoomSlug) continue;
    client.ws.send(serialized);
  }
}

// Diffusé à tous les clients, connectés ou non : uniquement le pseudonyme et le salon (public mineur)
function broadcastPresence() {
  const activeUsersMap = new Map<string, { pseudonym: string; roomSlug: string }>();
  for (const client of clients) {
    if (client.userUid) {
      activeUsersMap.set(client.userUid, {
        pseudonym: client.displayName,
        roomSlug: client.roomSlug,
      });
    }
  }
  broadcastEvent('presence:update', {
    onlineCount: clients.size,
    authenticatedUsers: Array.from(activeUsersMap.values()),
  });
}

const ROOM_SLUG_REGEX = /^[a-z0-9-]{2,64}$/;
const CARD_KEY_REGEX = /^(concept|formula|ex-\d{1,2})$/;

function stripControlChars(input: string): string {
  return Array.from(input)
    .filter((ch) => {
      const code = ch.charCodeAt(0);
      return code >= 32 && code !== 127;
    })
    .join('');
}

const configuredOrigins = new Set<string>(
  [process.env.APP_URL || '', ...(process.env.ALLOWED_ORIGINS || '').split(',')]
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean)
);

function isOriginAllowed(origin: string, req: http.IncomingMessage): boolean {
  if (configuredOrigins.has(origin)) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    const rawHost = req.headers['x-forwarded-host'] || req.headers.host;
    const reqHost = Array.isArray(rawHost) ? rawHost[0] : rawHost;
    if (reqHost && parsed.host === reqHost) {
      return true;
    }
    // localhost seulement en dev ; plus de joker *.run.app (tout le monde peut y héberger un site)
    return !IS_PROD && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
  } catch {
    return false;
  }
}

function createRateLimiter(options: {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  /** Par défaut : adresse IP. 'user' : élève authentifié (à placer après requireAuth). */
  keyBy?: 'ip' | 'user';
}): express.RequestHandler {
  const hits = new Map<string, number[]>();
  const warned = new Set<string>(); // clés déjà journalisées pendant leur blocage
  let opCount = 0;

  return (req, res, next) => {
    const now = Date.now();
    const cutoff = now - options.windowMs;
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const uid = (req as AuthRequest).user?.uid;
    const key = `${options.keyPrefix}:${options.keyBy === 'user' && uid ? `u:${uid}` : ip}`;

    const timestamps = (hits.get(key) || []).filter((ts) => ts > cutoff);
    if (timestamps.length >= options.maxRequests) {
      // Activité suspecte : journalisée une fois par fenêtre et par clé (pas à chaque requête refusée)
      if (!warned.has(key)) {
        warned.add(key);
        console.warn(`[sécurité] limite atteinte (${options.keyPrefix}) pour ${options.keyBy === 'user' && uid ? 'un élève connecté' : ip} sur ${req.method} ${req.originalUrl.split('?')[0].slice(0, 120)}`);
      }
      const oldest = timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      return res.status(429).json({
        error: 'Trop de requêtes. Veuillez patienter quelques instants.',
      });
    }

    warned.delete(key);
    timestamps.push(now);
    hits.set(key, timestamps);

    opCount += 1;
    if (opCount % 200 === 0 || hits.size > 2000) {
      for (const [k, list] of hits.entries()) {
        const fresh = list.filter((ts) => ts > cutoff);
        if (fresh.length === 0) {
          hits.delete(k);
          warned.delete(k);
        }
        else hits.set(k, fresh);
      }
    }

    next();
  };
}

// Plafond journalier d'XP "rejouable" (quiz dynamiques + duels) par utilisateur, anti-farm.
// ponytail: en mémoire, remis à zéro au redémarrage ; passer en base si multi-instance.
const DAILY_REPLAYABLE_XP_CAP = 1500;
const dailyXpLedger = new Map<number, { day: string; xp: number }>();
function capDailyXp(dbUserId: number, requested: number): number {
  const day = new Date().toISOString().slice(0, 10);
  let entry = dailyXpLedger.get(dbUserId);
  if (!entry || entry.day !== day) {
    if (dailyXpLedger.size > 50_000) dailyXpLedger.clear();
    entry = { day, xp: 0 };
    dailyXpLedger.set(dbUserId, entry);
  }
  const granted = Math.max(0, Math.min(Math.round(requested), DAILY_REPLAYABLE_XP_CAP - entry.xp));
  entry.xp += granted;
  return granted;
}

async function tryVerifyOptionalAuth(req: express.Request): Promise<{
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
} | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token || token.length > 4096) {
    return null;
  }
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    // Compte sans âge minimum confirmé : traité comme visiteur (rien n'est enregistré)
    const account = await getUserByUid(decoded.uid);
    if (!account?.ageConfirmedAt) return null;
    return {
      uid: decoded.uid,
      email: decoded.email,
      name: decoded.name,
      picture: decoded.picture,
    };
  } catch {
    return null;
  }
}

function sendRouteError(res: express.Response, error: unknown, fallbackMessage: string) {
  if (error instanceof AgeRequiredError) {
    return res.status(403).json({ error: error.message, code: error.code });
  }
  if (error instanceof ValidationError) {
    return res.status(error.statusCode).json({ error: error.message });
  }
  // Ne jamais renvoyer error.message au client (fuite de détails SQL/infra)
  console.error(fallbackMessage, error);
  return res.status(500).json({ error: fallbackMessage });
}

// Vérification des réglages au démarrage : noms seulement, jamais les valeurs.
// On n'arrête pas le serveur (le site reste utilisable sans base, en mode invité), mais le journal le dit clairement.
function checkEnvironment() {
  if (!IS_PROD) return;
  const required = ['APP_URL', 'SQL_HOST', 'SQL_DB_NAME', 'SQL_USER', 'SQL_PASSWORD'];
  const missing = required.filter((name) => !(process.env[name] || '').trim());
  if (missing.length) console.error(`[configuration] variables manquantes : ${missing.join(', ')}`);
  if (process.env.NODE_ENV !== 'production') console.error('[configuration] NODE_ENV devrait valoir "production" en ligne');
  if (process.env.SQL_ADMIN_PASSWORD) console.error('[configuration] SQL_ADMIN_PASSWORD ne doit pas être défini en production');
}

async function startServer() {
  checkEnvironment();
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Changement de domaine (audit 4.3) : avec CANONICAL_HOST=nouveau-domaine, tout autre nom redirige en 301
  // (même chemin conservé). Inactif tant que la variable n'est pas définie. Voir docs/changement-domaine.md
  const CANONICAL_HOST = (process.env.CANONICAL_HOST || '').trim().toLowerCase();
  if (CANONICAL_HOST) {
    app.use((req, res, next) => {
      if (req.hostname === CANONICAL_HOST || req.hostname === 'localhost') return next();
      res.redirect(301, `https://${CANONICAL_HOST}${req.originalUrl}`);
    });
  }

  // Adresse unique : www.<domaine> → <domaine> (301), chemin et paramètres conservés
  app.use((req, res, next) => {
    if (req.hostname.startsWith('www.')) {
      return res.redirect(301, `https://${req.hostname.slice(4)}${req.originalUrl}`);
    }
    next();
  });

  // En-têtes de sécurité HTTP. La CSP n'autorise que ce que l'app charge réellement :
  // ses propres fichiers, Google Fonts, la connexion Google (Firebase), Supabase et le websocket du site.
  // Pas de CSP en développement : Vite y injecte des scripts inline.
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('X-Frame-Options', 'DENY'); // anti-clickjacking (anciens navigateurs ; frame-ancestors pour les autres)
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin-allow-popups'); // compatible avec la fenêtre de connexion Google
    if (IS_PROD) {
      res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
      res.setHeader(
        'Content-Security-Policy',
        [
          "default-src 'self'",
          "script-src 'self' https://apis.google.com",
          "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com", // attributs style de React
          "font-src 'self' https://fonts.gstatic.com data:",
          "img-src 'self' data: blob: https://lh3.googleusercontent.com", // photo de profil (visible par l'élève seul)
          // fonts.gstatic.com : le service worker télécharge les polices par fetch (soumis à connect-src, pas à font-src)
          `connect-src 'self' wss://${req.hostname} https://*.googleapis.com https://fonts.gstatic.com https://*.firebaseapp.com https://*.supabase.co wss://*.supabase.co`,
          'frame-src https://*.firebaseapp.com https://accounts.google.com', // connexion Google
          "worker-src 'self' blob:",
          "manifest-src 'self'",
          "object-src 'none'",
          "base-uri 'self'",
          "form-action 'self'",
          "frame-ancestors 'none'",
          'upgrade-insecure-requests',
        ].join('; ')
      );
    }
    next();
  });

  app.use(express.json({ limit: '64kb' }));

  // Traduction de toutes les réponses JSON selon ?lang= (fr par défaut, aucun coût)
  app.use((req, res, next) => {
    const lang = reqLang(req);
    if (lang !== 'fr') {
      const send = res.json.bind(res);
      res.json = (body: unknown) => send(translateDeep(body, DICTS[lang]));
    }
    next();
  });

  // Interception propre des corps JSON malformés ou trop volumineux (évite toute trace HTML)
  app.use(
    (
      err: unknown,
      _req: express.Request,
      res: express.Response,
      next: express.NextFunction
    ) => {
      if (err && typeof err === 'object') {
        const status =
          'status' in err && typeof (err as { status?: unknown }).status === 'number'
            ? (err as { status: number }).status
            : 'statusCode' in err && typeof (err as { statusCode?: unknown }).statusCode === 'number'
              ? (err as { statusCode: number }).statusCode
              : null;
        if (status === 413) {
          return res.status(413).json({ error: 'Requête trop volumineuse.' });
        }
        if (err instanceof SyntaxError && status === 400) {
          return res.status(400).json({ error: 'Corps JSON invalide.' });
        }
      }
      next(err);
    }
  );

  // Politique CORS stricte par liste blanche d'origines autorisées
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin) {
      res.setHeader('Vary', 'Origin');
      if (isOriginAllowed(origin, req)) {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, PUT, DELETE, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
        if (req.method === 'OPTIONS') {
          return res.sendStatus(204);
        }
      } else if (req.method === 'OPTIONS') {
        console.warn(`[sécurité] origine refusée : ${origin.slice(0, 100)} (${req.ip})`);
        return res.status(403).json({ error: 'Origine non autorisée.' });
      }
    } else if (req.method === 'OPTIONS') {
      return res.sendStatus(204);
    }
    next();
  });

  // Filet général sur toute l'API, lectures comprises (programme, classement, salons…) contre la surcharge volontaire.
  // Large exprès : une classe entière partage souvent une seule adresse IP derrière le réseau du collège.
  app.use('/api', createRateLimiter({ windowMs: 60_000, maxRequests: 600, keyPrefix: 'api' }));

  const preferencesLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20, keyPrefix: 'prefs' });
  const attemptLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 40, keyPrefix: 'attempt' });
  const quizGenerateLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20, keyPrefix: 'quiz-gen' });
  const quizAnswerLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60, keyPrefix: 'quiz-ans' });
  const missionLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 20, keyPrefix: 'mission' });
  const examStartLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 12, keyPrefix: 'exam-start' });
  const examSubmitLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 12, keyPrefix: 'exam-sub' });
  const flashcardLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60, keyPrefix: 'fc-rev' });
  // Chat : plafond large par IP (une classe entière derrière le réseau d'un collège) + plafond strict par élève
  const chatMessageLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 60, keyPrefix: 'chat-msg' });
  const chatUserLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 10, keyPrefix: 'chat-user', keyBy: 'user' });
  const chatReportLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 10, keyPrefix: 'chat-report', keyBy: 'user' });

  // Santé API
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
  });

  // Surveillance externe (UptimeRobot…) : 503 si la base ne répond pas.
  // Route à part : /api/health sert de sonde à la connexion et ne doit pas dépendre de la base.
  const healthDbLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 30, keyPrefix: 'health-db' });
  app.get('/api/health/db', healthDbLimiter, async (_req, res) => {
    try {
      await pingDb();
      res.json({ status: 'ok', db: 'ok' });
    } catch (error: unknown) {
      console.error('Health DB:', error);
      res.status(503).json({ status: 'error', db: 'unreachable' });
    }
  });

  // Programme complet 6e -> Terminale (lecture publique depuis Cloud SQL)
  app.get('/api/curriculum', async (_req, res) => {
    try {
      const curriculum = await getFullCurriculum();
      res.json({ chapters: curriculum });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Classement public : uniquement les élèves volontaires, sous pseudonyme → { rank, pseudonym, xp }.
  // Jamais de nom, photo, classe, identifiant ni heure d'activité (public mineur).
  app.get('/api/leaderboard', async (_req, res) => {
    try {
      const rows = await getLeaderboard(25);
      res.json({ leaderboard: rows });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Salons d'entraide et historique des messages (authentifié ou lecture)
  app.get('/api/rooms', async (req, res) => {
    try {
      const rawRoom = typeof req.query.room === 'string' ? req.query.room.trim() : undefined;
      if (rawRoom && !ROOM_SLUG_REGEX.test(rawRoom)) {
        return res.status(400).json({ error: 'Identifiant de salon invalide.' });
      }
      const data = await getStudyRoomsWithMessages(rawRoom);
      res.json(data);
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Profil + progression + prédictions BKT + badges de l'élève authentifié
  app.get('/api/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      }
      const user = await getOrCreateUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@euleria.local`,
        req.user.name,
        req.user.picture
      );
      const dashboard = await getUserDashboardData(user.id);
      res.json({ user, ...dashboard });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Âge minimum (audit 2.3) : mois + année de naissance déclarés, jamais stockés.
  // 15 ans ou plus → compte créé ; moins → aucun compte (et toute donnée existante effacée).
  app.post('/api/me/age', preferencesLimiter, requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      }
      const birthYear = Number(req.body?.birthYear);
      const birthMonth = Number(req.body?.birthMonth);
      if (!Number.isInteger(birthYear) || !Number.isInteger(birthMonth) || birthMonth < 1 || birthMonth > 12) {
        return res.status(400).json({ error: 'Mois et année de naissance requis.' });
      }
      if (!hasMinimumAge(birthYear, birthMonth)) {
        await deleteUserAccount(req.user.uid);
        return res.status(403).json({
          error: `Il faut avoir au moins ${MIN_ACCOUNT_AGE} ans pour créer un compte.`,
          code: 'under_age',
        });
      }
      const user = await confirmAgeAndCreateUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@euleria.local`,
        req.user.name,
        req.user.picture
      );
      res.json({ user });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Suppression réelle du compte (audit 2.4) : toutes les données sont effacées de la base
  app.delete('/api/me', preferencesLimiter, requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      }
      const deleted = await deleteUserAccount(req.user.uid);
      broadcastEvent('leaderboard:updated', { leaderboard: await getLeaderboard(25) });
      res.json({ deleted });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Acceptation des règles du chat (audit 2.5)
  app.post('/api/me/chat-rules', preferencesLimiter, requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      }
      await getOrCreateUser(req.user.uid, req.user.email || `${req.user.uid}@euleria.local`, req.user.name, req.user.picture);
      const user = await acceptChatRules(req.user.uid);
      res.json({ user });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Opt-in / opt-out du classement public (pseudonyme tiré au sort à la première activation)
  app.put('/api/me/leaderboard', preferencesLimiter, requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      }
      if (typeof req.body?.optIn !== 'boolean') {
        return res.status(400).json({ error: 'Le champ optIn (booléen) est requis.' });
      }
      await getOrCreateUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@euleria.local`,
        req.user.name,
        req.user.picture
      );
      const updated = await setLeaderboardOptIn(req.user.uid, req.body.optIn);
      const leaderboard = await getLeaderboard(25);
      broadcastEvent('leaderboard:updated', { leaderboard });
      res.json({ user: updated, leaderboard });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Personnalisation de l'interface & niveau scolaire
  app.patch('/api/me/preferences', preferencesLimiter, requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      }
      const allowedGrades = ['6e', '5e', '4e', '3e', '2nde', '1ere', 'terminale'];
      const allowedThemes = ['light', 'dark'];
      const allowedAccents = ['indigo', 'emerald', 'amber', 'sky'];
      const allowedDensities = ['comfortable', 'compact'];

      const body = req.body || {};
      const updates: Record<string, string | boolean | number> = {};

      if (typeof body.displayName === 'string') {
        const cleanName = stripControlChars(body.displayName).trim().slice(0, 40);
        if (cleanName.length >= 2) {
          updates.displayName = cleanName;
        }
      }
      if (typeof body.gradeLevel === 'string' && allowedGrades.includes(body.gradeLevel)) {
        updates.gradeLevel = body.gradeLevel;
      }
      if (typeof body.themeMode === 'string' && allowedThemes.includes(body.themeMode)) {
        updates.themeMode = body.themeMode;
      }
      if (typeof body.accentColor === 'string' && allowedAccents.includes(body.accentColor)) {
        updates.accentColor = body.accentColor;
      }
      if (typeof body.layoutDensity === 'string' && allowedDensities.includes(body.layoutDensity)) {
        updates.layoutDensity = body.layoutDensity;
      }
      if (typeof body.show3DHints === 'boolean') {
        updates.show3DHints = body.show3DHints;
      }
      if (typeof body.weeklyXpGoal === 'number' && Number.isFinite(body.weeklyXpGoal)) {
        updates.weeklyXpGoal = Math.max(100, Math.min(5000, Math.round(body.weeklyXpGoal)));
      }

      if (Object.keys(updates).length === 0) {
        return res.status(400).json({ error: 'Aucune préférence valide fournie.' });
      }

      await getOrCreateUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@euleria.local`,
        req.user.name,
        req.user.picture
      );
      const updated = await updateUserPreferences(req.user.uid, updates);
      res.json({ user: updated });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Soumission d'un quiz ou exercice pratique + calcul prédictif temps réel + diffusion WS
  app.post('/api/progress/attempt', attemptLimiter, requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      }
      const { exerciseId, submittedAnswer, responseTimeMs } = req.body || {};
      const parsedExerciseId = Number(exerciseId);
      if (
        !Number.isInteger(parsedExerciseId) ||
        parsedExerciseId <= 0 ||
        typeof submittedAnswer !== 'string' ||
        !submittedAnswer.trim() ||
        submittedAnswer.length > 256
      ) {
        return res.status(400).json({ error: 'Paramètres invalides pour la validation.' });
      }

      const user = await getOrCreateUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@euleria.local`,
        req.user.name,
        req.user.picture
      );

      const outcome = await recordExerciseAttempt({
        userId: user.id,
        exerciseId: parsedExerciseId,
        submittedAnswer: answerToFr(submittedAnswer.trim(), reqLang(req)),
        responseTimeMs: Number(responseTimeMs) || 6000,
      });

      // Mise à jour temps réel du classement via WebSocket
      const leaderboard = await getLeaderboard(25);
      broadcastEvent('leaderboard:updated', { leaderboard });

      res.json(outcome);
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Sessions serveur pour le générateur de quiz dynamiques (évite toute falsification de réponses/XP)
  interface DynamicQuizSession {
    ownerUid: string | null;
    questions: GeneratedQuizQuestion[];
    answeredIds: Set<string>;
    currentStreak: number;
    totalCorrect: number;
    createdAt: number;
  }
  const dynamicQuizSessions = new Map<string, DynamicQuizSession>();

  function pruneOldQuizSessions() {
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    for (const [id, sess] of dynamicQuizSessions.entries()) {
      if (sess.createdAt < cutoff) dynamicQuizSessions.delete(id);
    }
    if (dynamicQuizSessions.size > 500) {
      const oldestKey = dynamicQuizSessions.keys().next().value;
      if (oldestKey) dynamicQuizSessions.delete(oldestKey);
    }
  }

  // Génération d'un quiz dynamique à partir des chapitres sélectionnés
  app.post('/api/quiz/generate', quizGenerateLimiter, async (req, res) => {
    try {
      const { chapterIds, questionCount, difficulty, mode } = req.body || {};
      if (!Array.isArray(chapterIds) || chapterIds.length === 0) {
        return res.status(400).json({ error: 'Sélectionnez au moins un chapitre pour générer le quiz.' });
      }

      const cleanIds = Array.from(
        new Set(chapterIds.map((id: unknown) => Number(id)).filter((n) => Number.isInteger(n) && n > 0))
      ).slice(0, 25);

      if (cleanIds.length === 0) {
        return res.status(400).json({ error: 'Identifiants de chapitres invalides.' });
      }

      const validDifficulty: QuizDifficulty =
        difficulty === 'decouverte' || difficulty === 'defi' ? difficulty : 'standard';
      const validMode: QuizMode =
        mode === 'qcm' || mode === 'numerique' ? mode : 'mixte';
      const validCount = Math.max(3, Math.min(15, Number(questionCount) || 6));

      const allChapters = (await getFullCurriculum()) as ChapterItem[];
      const idSet = new Set(cleanIds);
      const selectedChapters = allChapters.filter((ch) => idSet.has(ch.id));

      if (selectedChapters.length === 0) {
        return res.status(404).json({ error: 'Aucun chapitre correspondant trouvé en base.' });
      }

      const exercisesMap = await getChapterExercisesForGenerator(cleanIds);
      const questions = generateDynamicQuiz(selectedChapters, allChapters, exercisesMap, {
        questionCount: validCount,
        difficulty: validDifficulty,
        mode: validMode,
      });

      const authUser = await tryVerifyOptionalAuth(req);
      pruneOldQuizSessions();
      const sessionId = crypto.randomUUID();
      dynamicQuizSessions.set(sessionId, {
        ownerUid: authUser?.uid ?? null,
        questions,
        answeredIds: new Set(),
        currentStreak: 0,
        totalCorrect: 0,
        createdAt: Date.now(),
      });

      res.json({
        sessionId,
        difficulty: validDifficulty,
        mode: validMode,
        chapterCount: selectedChapters.length,
        questions: sanitizeQuizQuestions(questions),
      });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur lors de la génération du quiz.');
    }
  });

  // Validation immédiate d'une réponse du quiz dynamique + calcul automatique d'XP + synchro Cloud SQL
  app.post('/api/quiz/answer', quizAnswerLimiter, async (req, res) => {
    try {
      const { sessionId, questionId, submittedAnswer, responseTimeMs } = req.body || {};
      if (
        typeof sessionId !== 'string' ||
        typeof questionId !== 'string' ||
        typeof submittedAnswer !== 'string' ||
        submittedAnswer.length > 256
      ) {
        return res.status(400).json({ error: 'Paramètres de réponse invalides.' });
      }

      const session = dynamicQuizSessions.get(sessionId);
      if (!session) {
        return res.status(404).json({ error: 'Session de quiz expirée. Générez un nouveau quiz.' });
      }

      const authUser = await tryVerifyOptionalAuth(req);
      if (session.ownerUid && (!authUser || authUser.uid !== session.ownerUid)) {
        return res.status(403).json({ error: 'Cette session de quiz appartient à un autre élève.' });
      }

      const question = session.questions.find((q) => q.id === questionId);
      if (!question) {
        return res.status(404).json({ error: 'Question introuvable dans cette session.' });
      }

      if (session.answeredIds.has(questionId)) {
        return res.status(409).json({ error: 'Cette question a déjà été validée.' });
      }

      const isFinalQuestion = session.answeredIds.size + 1 >= session.questions.length;
      const evaluation = evaluateDynamicQuestionAnswer({
        question,
        submittedAnswer: answerToFr(submittedAnswer.trim(), reqLang(req)),
        responseTimeMs: Math.max(500, Math.min(Number(responseTimeMs) || 10000, 300000)),
        currentStreak: session.currentStreak,
        isFinalQuestion,
        totalCorrectSoFar: session.totalCorrect,
        totalQuestions: session.questions.length,
      });

      session.answeredIds.add(questionId);
      session.currentStreak = evaluation.nextStreak;
      if (evaluation.isCorrect) {
        session.totalCorrect += 1;
      }

      let persisted = false;
      let userXp: number | null = null;
      let newlyUnlockedBadges: Array<{
        id: number;
        slug: string;
        title: string;
        description: string;
        iconName: string;
        xpThreshold: number;
        conditionType: string;
      }> = [];

      if (authUser) {
        const dbUser = await getOrCreateUser(
          authUser.uid,
          authUser.email || `${authUser.uid}@euleria.local`,
          authUser.name,
          authUser.picture
        );
        const awarded = await awardDynamicQuizXp(
          dbUser.id,
          capDailyXp(dbUser.id, evaluation.xpBreakdown.totalXp)
        );
        persisted = true;
        userXp = awarded.userXp;
        newlyUnlockedBadges = awarded.newlyUnlockedBadges;

        if (evaluation.xpBreakdown.totalXp > 0) {
          const leaderboard = await getLeaderboard(25);
          broadcastEvent('leaderboard:updated', { leaderboard });
        }
      }

      res.json({
        isCorrect: evaluation.isCorrect,
        correctAnswer: question.correctAnswer,
        explanation: question.explanation,
        xpBreakdown: evaluation.xpBreakdown,
        currentStreak: session.currentStreak,
        totalCorrect: session.totalCorrect,
        answeredCount: session.answeredIds.size,
        totalQuestions: session.questions.length,
        persisted,
        userXp,
        newlyUnlockedBadges,
      });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  app.post('/api/missions/complete', missionLimiter, requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user) return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      const check = validateMissionCompletion(req.body);
      if (!check.ok) return res.status(400).json({ error: 'Résultat de mission invalide.' });
      const user = await getOrCreateUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@euleria.local`,
        req.user.name,
        req.user.picture
      );
      const xpEarned = capDailyXp(user.id, check.xp); // même plafond quotidien que les quiz rejouables
      const awarded = await awardDynamicQuizXp(user.id, xpEarned);
      broadcastEvent('leaderboard:updated', { leaderboard: await getLeaderboard(25) });
      return res.json({ xpEarned, userXp: awarded.userXp, newlyUnlockedBadges: awarded.newlyUnlockedBadges });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Progression gagnée sans compte, reprise à la première connexion (plafonnée, une seule fois : compte à 0 XP)
  app.post('/api/me/import-guest', preferencesLimiter, requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user) return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      const xp = guestImportXp(req.body?.xp);
      if (xp === null) return res.status(400).json({ error: 'Progression invalide.' });
      const user = await getOrCreateUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@euleria.local`,
        req.user.name,
        req.user.picture
      );
      const imported = await importGuestXp(user.id, xp);
      if (!imported) return res.status(409).json({ error: 'Ce compte a déjà une progression.' });
      broadcastEvent('leaderboard:updated', { leaderboard: await getLeaderboard(25) });
      return res.json({ xpEarned: xp, userXp: imported.userXp, newlyUnlockedBadges: imported.newlyUnlockedBadges });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Sessions d'examens blancs (Brevet / Bac / Bilans) en mémoire côté serveur (clés de réponse protégées)
  const mockExamSessions = new Map<
    string,
    {
      ownerUid: string | null;
      preset: MockExamPreset;
      gradeLabel: string;
      questions: GeneratedExamQuestion[];
      startedAt: number;
      submitted: boolean;
    }
  >();

  function pruneOldExamSessions() {
    const cutoff = Date.now() - 2 * 60 * 60 * 1000;
    for (const [id, sess] of mockExamSessions.entries()) {
      if (sess.startedAt < cutoff) mockExamSessions.delete(id);
    }
    if (mockExamSessions.size > 300) {
      const oldestKey = mockExamSessions.keys().next().value;
      if (oldestKey) mockExamSessions.delete(oldestKey);
    }
  }

  // Démarrer un examen blanc chronométré multi-matières
  app.post('/api/exams/start', examStartLimiter, async (req, res) => {
    try {
      const { examSlug, gradeLevel } = req.body || {};
      if (typeof examSlug !== 'string') {
        return res.status(400).json({ error: 'Identifiant d’épreuve manquant.' });
      }
      const preset = getExamPresetBySlug(examSlug);
      if (!preset) {
        return res.status(404).json({
          error: 'Épreuve introuvable.',
          availablePresets: MOCK_EXAM_PRESETS.map((p) => p.slug),
        });
      }

      const validGrades: GradeLevel[] = ['6e', '5e', '4e', '3e', '2nde', '1ere', 'terminale'];
      const requestedGrade =
        typeof gradeLevel === 'string' && validGrades.includes(gradeLevel as GradeLevel)
          ? (gradeLevel as GradeLevel)
          : undefined;

      const allChapters = (await getFullCurriculum()) as ChapterItem[];
      const relevantChapterIds = allChapters
        .filter((ch) => preset.subjects.includes((ch.subject || 'mathematics') as any))
        .map((ch) => ch.id);
      const exercisesMap = await getChapterExercisesForGenerator(relevantChapterIds);

      const { questions, gradeLabel } = buildMockExamQuestions({
        preset,
        allChapters,
        exercisesMap,
        requestedGrade,
      });

      if (questions.length === 0) {
        return res.status(500).json({ error: 'Impossible de composer le sujet d’examen.' });
      }

      const authUser = await tryVerifyOptionalAuth(req);
      pruneOldExamSessions();
      const examSessionId = crypto.randomUUID();
      mockExamSessions.set(examSessionId, {
        ownerUid: authUser?.uid ?? null,
        preset,
        gradeLabel,
        questions,
        startedAt: Date.now(),
        submitted: false,
      });

      res.json({
        examSessionId,
        exam: {
          slug: preset.slug,
          title: preset.title,
          shortLabel: preset.shortLabel,
          gradeLabel,
          timeLimitSec: preset.timeLimitSec,
          questionCount: questions.length,
          subjects: preset.subjects,
        },
        questions: sanitizeExamQuestions(questions),
      });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur lors de la création de l’examen blanc.');
    }
  });

  // Soumettre la copie d'examen blanc, corriger sur /20, attribuer la Mention et enregistrer en base
  app.post('/api/exams/submit', examSubmitLimiter, async (req, res) => {
    try {
      const { examSessionId, answers, elapsedSeconds } = req.body || {};
      if (
        typeof examSessionId !== 'string' ||
        typeof answers !== 'object' ||
        answers === null ||
        Array.isArray(answers)
      ) {
        return res.status(400).json({ error: 'Copie d’examen incomplète.' });
      }

      const session = mockExamSessions.get(examSessionId);
      if (!session) {
        return res.status(404).json({ error: 'Session d’examen expirée. Relancez une épreuve.' });
      }
      if (session.submitted) {
        return res.status(409).json({ error: 'Cette copie d’examen a déjà été corrigée.' });
      }

      const authUser = await tryVerifyOptionalAuth(req);
      if (session.ownerUid && (!authUser || authUser.uid !== session.ownerUid)) {
        return res.status(403).json({ error: 'Cette session d’examen appartient à un autre élève.' });
      }

      session.submitted = true;

      const serverElapsed = Math.max(1, Math.round((Date.now() - session.startedAt) / 1000));
      // Le chrono serveur fait foi ; le client peut seulement déclarer moins (pause côté UI)
      const clientElapsed = Number(elapsedSeconds);
      const durationSeconds = Math.min(
        serverElapsed,
        session.preset.timeLimitSec,
        Number.isFinite(clientElapsed) && clientElapsed > 0 ? Math.round(clientElapsed) : Infinity
      );

      const validQuestionIds = new Set(session.questions.map((q) => q.id));
      const safeAnswers: Record<string, string> = {};
      for (const [k, v] of Object.entries(answers as Record<string, unknown>)) {
        if (validQuestionIds.has(k) && typeof v === 'string') {
          safeAnswers[k] = answerToFr(v.trim().slice(0, 256), reqLang(req));
        }
      }

      const report = gradeMockExam({
        preset: session.preset,
        gradeLabel: session.gradeLabel,
        questions: session.questions,
        answers: safeAnswers,
        durationSeconds,
      });

      let persisted = false;
      let savedExamId: number | null = null;
      let userXp: number | null = null;
      let newlyUnlockedBadges: Array<{
        id: number;
        slug: string;
        title: string;
        description: string;
        iconName: string;
        xpThreshold: number;
        conditionType: string;
      }> = [];

      if (authUser) {
        const dbUser = await getOrCreateUser(
          authUser.uid,
          authUser.email || `${authUser.uid}@euleria.local`,
          authUser.name,
          authUser.picture
        );
        const saved = await recordExamSession({
          userId: dbUser.id,
          examSlug: report.examSlug,
          examTitle: report.examTitle,
          gradeLabel: report.gradeLabel,
          scoreOn20: report.scoreOn20,
          correctCount: report.correctCount,
          totalQuestions: report.totalQuestions,
          mention: report.mention,
          durationSeconds: report.durationSeconds,
          xpAwarded: report.xpAwarded,
          subjectBreakdown: report.subjectBreakdown,
        });
        persisted = true;
        savedExamId = saved.sessionId;
        userXp = saved.userXp;
        newlyUnlockedBadges = saved.newlyUnlockedBadges;

        if (report.xpAwarded > 0) {
          const leaderboard = await getLeaderboard(25);
          broadcastEvent('leaderboard:updated', { leaderboard });
        }
      }

      res.json({
        ...report,
        persisted,
        savedExamId,
        userXp,
        newlyUnlockedBadges,
      });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur lors de la correction de la copie.');
    }
  });

  // Historique des examens blancs de l'élève connecté
  app.get('/api/exams/history', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      }
      const user = await getOrCreateUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@euleria.local`,
        req.user.name,
        req.user.picture
      );
      const data = await getUserExamHistory(user.id, 20);
      res.json(data);
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Tableau de bord de révision personnalisé (objectifs hebdo, SM-2 à revoir, chapitres prioritaires)
  app.get('/api/me/study-plan', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      }
      const user = await getOrCreateUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@euleria.local`,
        req.user.name,
        req.user.picture
      );
      const plan = await getUserStudyPlan(user.id);
      res.json(plan);
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Carnet d'erreurs intelligent ("Mes pièges à éviter")
  app.get('/api/me/mistakes', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      }
      const user = await getOrCreateUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@euleria.local`,
        req.user.name,
        req.user.picture
      );
      const notebook = await getUserMistakesNotebook(user.id);
      res.json(notebook);
    } catch (error: unknown) {
      sendRouteError(res, error, 'Impossible de charger le carnet d’erreurs.');
    }
  });

  // Fiche de révision & Flashcards SM-2 d'un chapitre (avec état personnel si connecté)
  app.get('/api/chapters/:id/flashcards', async (req, res) => {
    try {
      const chapterId = Number(req.params.id);
      if (!Number.isInteger(chapterId) || chapterId <= 0) {
        return res.status(400).json({ error: 'Identifiant de chapitre invalide.' });
      }

      let dbUserId: number | null = null;
      const authHeader = req.headers.authorization;
      if (authHeader && authHeader.startsWith('Bearer ')) {
        try {
          const token = authHeader.split('Bearer ')[1];
          const decoded = await adminAuth.verifyIdToken(token);
          const dbUser = await getOrCreateUser(
            decoded.uid,
            decoded.email || `${decoded.uid}@euleria.local`,
            decoded.name,
            decoded.picture
          );
          dbUserId = dbUser.id;
        } catch {
          // Mode invité si jeton absent ou expiré
        }
      }

      const payload = await getChapterFlashcardsAndSheet(chapterId, dbUserId);
      if (!payload) {
        return res.status(404).json({ error: 'Chapitre introuvable.' });
      }
      res.json(payload);
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Enregistrement d'une révision SM-2 de flashcard (+5 XP anti-farm et badge Mémoire durable)
  app.post('/api/chapters/:id/flashcards/review', flashcardLimiter, async (req, res) => {
    try {
      const chapterId = Number(req.params.id);
      if (!Number.isInteger(chapterId) || chapterId <= 0) {
        return res.status(400).json({ error: 'Identifiant de chapitre invalide.' });
      }

      const { cardKey, rating, currentState } = req.body || {};
      const validRatings: FlashcardRating[] = ['again', 'hard', 'good', 'easy'];
      const cleanCardKey = typeof cardKey === 'string' ? cardKey.trim() : '';
      if (
        !CARD_KEY_REGEX.test(cleanCardKey) ||
        !validRatings.includes(rating)
      ) {
        return res.status(400).json({ error: 'Paramètres de révision invalides.' });
      }

      await assertValidChapterCardKey(chapterId, cleanCardKey);

      const authUser = await tryVerifyOptionalAuth(req);
      if (authUser) {
        const dbUser = await getOrCreateUser(
          authUser.uid,
          authUser.email || `${authUser.uid}@euleria.local`,
          authUser.name,
          authUser.picture
        );

        const saved = await recordFlashcardReview({
          userId: dbUser.id,
          chapterId,
          cardKey: cleanCardKey,
          rating: rating as FlashcardRating,
        });

        if (saved.xpEarned > 0) {
          const leaderboard = await getLeaderboard(25);
          broadcastEvent('leaderboard:updated', { leaderboard });
        }

        return res.json({
          ...saved,
          persisted: true,
        });
      }

      // Mode exploration sans compte : calcul SM-2 temps réel sans persistance
      const next = computeSm2NextState(
        {
          easeFactor: Number(currentState?.easeFactor) || 2.5,
          intervalDays: Number(currentState?.intervalDays) || 0,
          repetitions: Number(currentState?.repetitions) || 0,
        },
        rating as FlashcardRating
      );

      return res.json({
        sm2: {
          easeFactor: next.easeFactor,
          intervalDays: next.intervalDays,
          repetitions: next.repetitions,
          lastRating: next.lastRating,
          nextReviewAt: next.nextReviewAt.toISOString(),
          lastReviewedAt: next.lastReviewedAt.toISOString(),
          isDue: next.isDue,
          isMastered: next.isMastered,
        },
        xpEarned: 0,
        userXp: null,
        newlyUnlockedBadges: [],
        persisted: false,
      });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  // Envoi d'un message collaboratif dans un salon d'entraide
  // Signalement d'un message : au 3e élève différent, le message est masqué pour tous et retiré en direct
  app.post('/api/rooms/messages/:id/report', chatMessageLimiter, requireAuth, chatReportLimiter, async (req: AuthRequest, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      }
      const messageId = Number(req.params.id);
      if (!Number.isInteger(messageId) || messageId <= 0) {
        return res.status(400).json({ error: 'Identifiant de message invalide.' });
      }
      const user = await getOrCreateUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@euleria.local`,
        req.user.name,
        req.user.picture
      );
      const result = await reportChatMessage(messageId, user.id);
      if (result.hidden) broadcastEvent('chat:hidden', { id: messageId });
      res.json({ reported: true, hidden: result.hidden });
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  app.post('/api/rooms/:slug/messages', chatMessageLimiter, requireAuth, chatUserLimiter, async (req: AuthRequest, res) => {
    try {
      if (!req.user) {
        return res.status(401).json({ error: 'Utilisateur non authentifié.' });
      }
      const roomSlug = typeof req.params.slug === 'string' ? req.params.slug.trim() : '';
      if (!ROOM_SLUG_REGEX.test(roomSlug)) {
        return res.status(400).json({ error: 'Identifiant de salon invalide.' });
      }
      const { content, sharedChapterId } = req.body || {};
      if (typeof content !== 'string' || !content.trim() || content.length > 1000) {
        return res.status(400).json({ error: 'Le message doit contenir entre 1 et 1000 caractères.' });
      }

      let parsedSharedChapterId: number | null = null;
      if (sharedChapterId !== undefined && sharedChapterId !== null && sharedChapterId !== '') {
        const candidate = Number(sharedChapterId);
        if (!Number.isInteger(candidate) || candidate <= 0) {
          return res.status(400).json({ error: 'Identifiant de chapitre partagé invalide.' });
        }
        parsedSharedChapterId = candidate;
      }

      const user = await getOrCreateUser(
        req.user.uid,
        req.user.email || `${req.user.uid}@euleria.local`,
        req.user.name,
        req.user.picture
      );
      // Règles du chat acceptées avant toute participation (audit 2.5)
      if (!user.chatRulesAcceptedAt) {
        return res.status(403).json({ error: 'Accepte d’abord les règles du chat.', code: 'chat_rules_required' });
      }

      const result = await createChatMessage({
        roomSlug,
        userId: user.id,
        content,
        sharedChapterId: parsedSharedChapterId,
      });

      broadcastEvent('chat:message', result.message, roomSlug);
      res.status(201).json(result);
    } catch (error: unknown) {
      sendRouteError(res, error, 'Erreur serveur');
    }
  });

  const server = http.createServer(app);

  // Serveur WebSocket temps réel sur le même port 3000 (/ws), charge utile plafonnée à 16 Ko
  const MAX_WS_CLIENTS = 2000;
  const MAX_WS_PER_IP = 10;
  const wsPerIp = new Map<string, number>();
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 16 * 1024,
    // Bloque le Cross-Site WebSocket Hijacking depuis une origine étrangère
    verifyClient: ({ origin, req }: { origin: string; req: http.IncomingMessage }) =>
      !origin || isOriginAllowed(origin, req),
  });

  wss.on('connection', (ws, req) => {
    const ip = req.socket.remoteAddress || 'unknown';
    const ipCount = wsPerIp.get(ip) || 0;
    if (clients.size >= MAX_WS_CLIENTS || ipCount >= MAX_WS_PER_IP) {
      ws.close(1013, 'Too many connections');
      return;
    }
    wsPerIp.set(ip, ipCount + 1);
    ws.on('close', () => {
      const n = (wsPerIp.get(ip) || 1) - 1;
      if (n <= 0) wsPerIp.delete(ip);
      else wsPerIp.set(ip, n);
    });

    const client: ConnectedClient = {
      clientId: crypto.randomUUID().slice(0, 8),
      ws,
      userUid: null,
      dbUserId: null,
      displayName: `Élève-${Math.floor(100 + Math.random() * 900)}`,
      gradeLevel: '6e',
      roomSlug: 'entraide-college',
      duelCode: null,
      lang: reqLang(req),
    };
    let msgTimestamps: number[] = [];
    clients.add(client);
    broadcastPresence();
    sendToClient(client, 'duel:lobby', { rooms: getDuelLobbyPayload() });

    ws.on('message', async (raw) => {
      const now = Date.now();
      msgTimestamps = msgTimestamps.filter((ts) => ts > now - 10_000);
      if (msgTimestamps.length >= 30) {
        ws.close(1008, 'Rate limit exceeded');
        return;
      }
      msgTimestamps.push(now);

      try {
        const data = JSON.parse(raw.toString());
        if (!data || typeof data !== 'object') return;

        if (
          data.type === 'auth' &&
          typeof data.token === 'string' &&
          data.token.length > 0 &&
          data.token.length <= 4096
        ) {
          try {
            const decoded = await adminAuth.verifyIdToken(data.token);
            const dbUser = await getOrCreateUser(
              decoded.uid,
              decoded.email || `${decoded.uid}@euleria.local`,
              decoded.name,
              decoded.picture
            );
            client.userUid = dbUser.uid;
            client.dbUserId = dbUser.id;
            // Nom visible des autres (présence, duels) : le pseudonyme, jamais le nom Google
            client.displayName = dbUser.pseudonym || client.displayName;
            client.gradeLevel = dbUser.gradeLevel;
            broadcastPresence();
            if (client.duelCode) {
              const activeRoom = duelRooms.get(client.duelCode);
              if (activeRoom) broadcastDuelState(activeRoom);
            }
          } catch (authErr: unknown) {
            const code =
              typeof authErr === 'object' && authErr !== null && 'code' in authErr
                ? String((authErr as { code?: unknown }).code)
                : '';

            client.userUid = null;
            client.dbUserId = null;
            if (code === 'auth/id-token-expired') {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ event: 'auth:expired' }));
              }
              return;
            }
            if (
              code === 'auth/argument-error' ||
              code === 'auth/invalid-id-token' ||
              code === 'auth/id-token-revoked'
            ) {
              if (ws.readyState === WebSocket.OPEN) {
                ws.send(JSON.stringify({ event: 'auth:invalid' }));
              }
              return;
            }
            if (authErr instanceof AgeRequiredError) return; // âge non confirmé : reste visiteur, sans bruit
            console.error('WebSocket auth error:', authErr);
          }
        } else if (
          data.type === 'room:join' &&
          typeof data.roomSlug === 'string' &&
          ROOM_SLUG_REGEX.test(data.roomSlug.trim())
        ) {
          client.roomSlug = data.roomSlug.trim();
          broadcastPresence();
        } else if (data.type === 'duel:list') {
          pruneStaleDuels();
          sendToClient(client, 'duel:lobby', { rooms: getDuelLobbyPayload() });
        } else if (data.type === 'duel:create') {
          pruneStaleDuels();
          if (duelRooms.size >= 50) {
            sendToClient(client, 'duel:error', { message: 'Trop de duels actifs. Réessayez dans un instant.' });
            return;
          }
          removeClientFromDuel(client);

          const validSubjects = new Set<string>([
            'all',
            'mathematics',
            'physics_chemistry',
            'svt',
            'history_geography',
            'french_philosophy',
            'english_lv1',
          ]);
          const validGrades: GradeLevel[] = ['6e', '5e', '4e', '3e', '2nde', '1ere', 'terminale'];
          const reqSubject: SubjectId | 'all' =
            typeof data.subject === 'string' && validSubjects.has(data.subject)
              ? (data.subject as SubjectId | 'all')
              : 'all';
          const reqGrade: GradeLevel =
            typeof data.gradeLevel === 'string' && validGrades.includes(data.gradeLevel as GradeLevel)
              ? (data.gradeLevel as GradeLevel)
              : ((validGrades.includes(client.gradeLevel as GradeLevel) ? client.gradeLevel : '3e') as GradeLevel);
          const reqCount = Math.max(3, Math.min(8, Number(data.questionCount) || 5));

          const allChapters = (await getFullCurriculum()) as ChapterItem[];
          let pool = allChapters.filter(
            (c) => c.gradeLevel === reqGrade && (reqSubject === 'all' || c.subject === reqSubject)
          );
          if (pool.length === 0) {
            pool = allChapters.filter((c) => c.gradeLevel === reqGrade);
          }
          const chapterIds = pool.map((c) => c.id);
          const exMap = await getChapterExercisesForGenerator(chapterIds);
          const questions = generateDynamicQuiz(pool, allChapters, exMap, {
            questionCount: reqCount,
            difficulty: 'standard',
            mode: 'qcm',
          });

          const code = `EUL-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
          const room: DuelRoomInternal = {
            code,
            hostClientId: client.clientId,
            subject: reqSubject,
            gradeLevel: reqGrade,
            status: 'waiting',
            questions,
            currentIndex: 0,
            questionTimeLimitMs: 25_000,
            questionStartedAt: null,
            participants: new Map([
              [
                client.clientId,
                {
                  client,
                  score: 0,
                  correctCount: 0,
                  answeredCurrent: false,
                  xpAwarded: 0,
                },
              ],
            ]),
            lastRoundReveal: null,
            roundTimer: null,
            createdAt: Date.now(),
          };

          duelRooms.set(code, room);
          client.duelCode = code;
          broadcastDuelState(room);
          broadcastDuelLobby();
        } else if (data.type === 'duel:join' && typeof data.code === 'string') {
          const cleanCode = data.code.trim().toUpperCase().slice(0, 12);
          const room = duelRooms.get(cleanCode);
          if (!room) {
            sendToClient(client, 'duel:error', { message: 'Code de duel introuvable.' });
            return;
          }
          if (room.status !== 'waiting' && !room.participants.has(client.clientId)) {
            sendToClient(client, 'duel:error', { message: 'Ce duel a déjà commencé.' });
            return;
          }
          if (room.participants.size >= 6 && !room.participants.has(client.clientId)) {
            sendToClient(client, 'duel:error', { message: 'Ce duel est complet (6 participants max).' });
            return;
          }
          if (client.duelCode && client.duelCode !== cleanCode) {
            removeClientFromDuel(client);
          }
          if (!room.participants.has(client.clientId)) {
            room.participants.set(client.clientId, {
              client,
              score: 0,
              correctCount: 0,
              answeredCurrent: false,
              xpAwarded: 0,
            });
          }
          client.duelCode = cleanCode;
          broadcastDuelState(room);
          broadcastDuelLobby();
        } else if (data.type === 'duel:start' && typeof data.code === 'string') {
          const cleanCode = data.code.trim().toUpperCase();
          const room = duelRooms.get(cleanCode);
          if (!room || room.hostClientId !== client.clientId) return;
          if (room.status !== 'waiting') return;

          room.status = 'active';
          room.currentIndex = 0;
          room.questionStartedAt = Date.now();
          room.lastRoundReveal = null;
          for (const p of room.participants.values()) {
            p.score = 0;
            p.correctCount = 0;
            p.answeredCurrent = false;
            p.xpAwarded = 0;
          }
          broadcastDuelState(room);
          broadcastDuelLobby();

          room.roundTimer = setTimeout(() => {
            advanceDuelRound(room);
          }, room.questionTimeLimitMs);
        } else if (
          data.type === 'duel:answer' &&
          typeof data.code === 'string' &&
          typeof data.questionId === 'string' &&
          typeof data.answer === 'string'
        ) {
          const room = duelRooms.get(data.code.trim().toUpperCase());
          if (!room || room.status !== 'active') return;
          const participant = room.participants.get(client.clientId);
          if (!participant || participant.answeredCurrent) return;
          const activeQ = room.questions[room.currentIndex];
          if (!activeQ || activeQ.id !== data.questionId) return;

          const cleanAns = answerToFr(data.answer.trim().slice(0, 256), client.lang);
          const isCorrect = evaluateExerciseAnswer(
            activeQ.exerciseType,
            cleanAns,
            activeQ.correctAnswer,
            activeQ.numericTolerance ?? 0.05
          );
          participant.answeredCurrent = true;
          if (isCorrect) {
            const elapsed = room.questionStartedAt ? Date.now() - room.questionStartedAt : 15_000;
            const remainingRatio = Math.max(
              0,
              Math.min(1, (room.questionTimeLimitMs - elapsed) / room.questionTimeLimitMs)
            );
            const speedBonus = Math.round(remainingRatio * 50);
            participant.score += 100 + speedBonus;
            participant.correctCount += 1;
          }

          const allAnswered = Array.from(room.participants.values()).every((p) => p.answeredCurrent);
          if (allAnswered) {
            advanceDuelRound(room);
          } else {
            broadcastDuelState(room);
          }
        } else if (data.type === 'duel:leave') {
          removeClientFromDuel(client);
          sendToClient(client, 'duel:left', {});
        }
      } catch (err) {
        console.error('WebSocket message error:', err);
      }
    });

    ws.on('close', () => {
      removeClientFromDuel(client);
      clients.delete(client);
      broadcastPresence();
    });
  });

  // Intégration Vite (dev) ou fichiers statiques buildés (production)
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    // index: false — « / » n'est plus l'appli mais la page d'accueil publique (route ci-dessous)
    app.use(express.static(DIST_DIR, { index: false }));
    // Fichier de build absent (page restée sur une ancienne version) : vraie 404, jamais la page HTML
    app.use('/assets', (_req, res) => {
      res.status(404).type('text/plain').send('Not found');
    });
    // Route d'API inconnue : 404 JSON (jamais la page de l'app)
    app.use('/api', (_req, res) => {
      res.status(404).json({ error: 'Route introuvable.' });
    });
    // Page d'accueil publique (audit 4.1) : HTML statique, lisible sans JavaScript ; l'appli vit sous /cours/…
    app.get('/', (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'accueil.html'));
    });
    // Adresse publique du site : le futur domaine dès qu'il est déclaré, sinon celui de la requête
    const siteOrigin = (req: express.Request) => (CANONICAL_HOST ? `https://${CANONICAL_HOST}` : `${req.protocol}://${req.get('host')}`);
    let appTemplate: string | null = null; // index.html du build, lu une fois
    // Dictionnaire EN/NL du build (assets/nl-<hash>.js) : préchargé dès le HTML au lieu d'attendre le démarrage de l'app
    let dictFiles: string[] | null = null;
    const titleTranslators: Partial<Record<Lang, (text: string) => string | null>> = {};
    const dictFile = (lang: Lang) =>
      (dictFiles ??= fs.readdirSync(path.join(DIST_DIR, 'assets'))).find((f) => new RegExp(`^_dict-${lang}-ui-[\\w-]{8}\\.js$`).test(f)); // partie interface (vite.config.ts)
    // Plan du site pour les moteurs de recherche (audit 5.2) : accueil, matières/classes, 126 chapitres, pages légales
    app.get('/sitemap.xml', (req, res) => {
      res.type('application/xml').send(renderSitemap(siteOrigin(req)));
    });
    // Adresses de l'app (/cours/…, /quiz…) : même appli, mais chaque page arrive avec son titre, sa description,
    // son adresse canonique et son contenu lisible sans JavaScript (audit 5.1, 5.3). Chapitre inconnu : vraie 404
    app.get(APP_ROUTE_PATTERN, (req, res) => {
      const page = seoForPath(req.path);
      if (!page || page.status === 404) return res.status(404).sendFile(path.join(DIST_DIR, '404.html'));
      appTemplate ??= fs.readFileSync(path.join(DIST_DIR, 'index.html'), 'utf8');
      let html = renderAppHtml(appTemplate, page, siteOrigin(req));
      const lang = requestLang(req.query.lang, req.get('cookie'), req.get('accept-language'));
      const dict = lang === 'fr' ? undefined : dictFile(lang);
      if (dict) html = html.replace('</head>', `<link rel="modulepreload" href="/assets/${dict}" />\n</head>`);
      if (lang !== 'fr') {
        // Titre d'onglet déjà traduit : l'appli ne recharge pas seoPages (et tous les chapitres) au démarrage
        const tr = (titleTranslators[lang] ??= makeTextTranslator(DICTS[lang], lang));
        const title = seoForPath(req.path, (s) => tr(s) ?? s)?.title;
        if (title) html = html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${escapeHtml(title)}</title>`);
      }
      res.vary('Accept-Language').vary('Cookie').type('html').send(html);
    });
    app.use((_req, res) => {
      res.status(404).sendFile(path.join(DIST_DIR, '404.html'));
    });
  }

  // Conservation limitée (politique de confidentialité) : comptes inactifs depuis 12 mois supprimés, chaque jour
  const runPurge = async () => {
    const removed = await purgeInactiveUsers();
    if (removed > 0) console.log(`Comptes inactifs supprimés : ${removed}`);
  };
  setTimeout(runPurge, 60_000);
  setInterval(runPurge, 24 * 60 * 60 * 1000);

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Euleria 3D server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Fatal server startup error:', err);
  process.exit(1);
});
