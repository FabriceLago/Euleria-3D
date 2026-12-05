# Euleria 3D — Bilan du plan de corrections

Audit du 24 novembre 2026, bilan au **29 novembre 2026**. Site : **https://euleria3d.com** (l'ancien
flagoconsulting.com a redirigé en 301 jusqu'au 05/12/2026 ; ce domaine sert depuis à un autre site, voir
`docs/changement-domaine.md`). Chaque point reprend le critère « Validé quand » de l'audit et indique où se
trouve la preuve. Les mesures « en ligne » ont été refaites le 29/11 sur le site public.

**État : 29 points sur 30 faits. Reste le 3.1 (test avec 3 personnes extérieures) : kit prêt, test à faire passer.**

## Bloc 1 — Solide

| Point | Fait | Preuve |
|---|---|---|
| 1.1 Fuite `/api/leaderboard` | Classement en opt-in (désactivé par défaut), sous un pseudonyme tiré au sort. La réponse ne contient plus que pseudonyme, XP et rang | En ligne : `curl https://euleria3d.com/api/leaderboard` → `{"leaderboard":[]}` (aucun élève n'a activé le classement). Avant/après : PR #17, `scripts/leaderboard.check.ts` |
| 1.2 Audit de toutes les routes `/api/*` | 24 routes et le WebSocket passés en revue ; 3 fuites corrigées (nom réel et photo dans le chat, la présence et les duels → pseudonyme) | Tableau en annexe. Corrections : PR #18 |
| 1.3 Chat | Messages affichés en texte brut ; 10 messages/min par élève ; « Signaler » (masqué pour tous au 3ᵉ signalement) et « Masquer » ; pas de messages privés ; modération écrite | Capture `docs/preuve-chat-xss.jpeg` : `<img src=x onerror=alert(1)>` posté dans « Entraide Collège » s'affiche comme du texte, aucune image créée, aucune alerte, console vide. Décision : `docs/moderation-chat.md` (Fabrice Lago, sous 24 h) |
| 1.4 En-têtes HTTP | Vraie CSP (`default-src 'self'`…, `frame-ancestors 'none'`), X-Frame-Options DENY, HSTS, nosniff, Referrer-Policy, Permissions-Policy | **securityheaders.com : A+** (scan du 29/11/2026, 16:49 UTC). PR #21 |
| 1.5 Vraies 404 | Adresse inconnue → page 404 ; chapitre inexistant → 404 ; `robots.txt` = vrai fichier texte | En ligne : `/nimporte-quoi` → 404, `/cours/maths/6e/inexistant` → 404, `/robots.txt` → 200 `text/plain`. PR #22 |
| 1.6 Secrets et sauvegardes | Aucune clé secrète dans le JavaScript livré ni dans Git ; sauvegarde chiffrée automatique chaque nuit ; restauration testée | Recherche dans le build : aucune chaîne de connexion PostgreSQL, secret OAuth ou clé Supabase secrète. Procédure et test de restauration du **28/11/2026** (12 tables, nombres de lignes identiques à la production) : `docs/sauvegarde-base.md`. PR #23, #24, #26 |
| 1.7 Dette technique 3D | `THREE.Timer` au lieu de `THREE.Clock`, `PCFShadowMap` au lieu de `PCFSoftShadowMap` | Console sans erreur ni avertissement sur les pages testées. PR #27 |

## Bloc 2 — Légal

| Point | Fait | Preuve |
|---|---|---|
| 2.1 Mentions légales | Éditeur, pays, contact, hébergeur Hostinger | `/mentions-legales.html` |
| 2.2 Confidentialité | Données collectées (compte Google, progression, messages), finalités, durées, accès, suppression | `/confidentialite.html` |
| 2.3 Âge | Compte réservé aux **15 ans et plus** : mois et année de naissance demandés à la première connexion, contrôlés par le serveur ; seule la date de confirmation est gardée, jamais la date de naissance. Sous 15 ans : tout le site reste utilisable **sans compte**, rien n'est enregistré | PR #28, `src/db/age.ts`, `scripts/age.check.ts` |
| 2.4 Suppression de compte | Bouton dans l'appli ; suppression réelle en base : le compte et tout ce qui lui est rattaché (progression, messages, examens…) par suppression en cascade ; comptes inactifs effacés après 12 mois | `DELETE /api/me`, `src/db/schema.ts` (`onDelete: 'cascade'`), PR #28 |
| 2.5 Règles du chat | Affichées et à accepter avant le premier message | PR #28 |
| 2.6 Cookies et stockage | Liste de tout ce qui est stocké ; aucun traceur publicitaire ni mesure d'audience, donc pas de bandeau | `/cookies.html` |
| Accès | Les trois pages sont liées dans le pied de page de chaque écran (accueil et appli) | PR #30 |

## Bloc 3 — Utilisable

| Point | Fait | Preuve |
|---|---|---|
| 3.1 Test des 5 secondes | **À faire passer.** Kit prêt : profils, 10 tâches, notes, grille de résultats | `docs/test-utilisateurs.md`, `docs/test-utilisateurs-grille.xlsx`. Pré-test fait par le développeur sur le site en ligne (téléphone et ordinateur) : 3 problèmes trouvés et corrigés (PR #48) |
| 3.2 Jargon | 24 textes réécrits (BKT, PostgreSQL, bayésien, SM-2, WebSocket, WebGL… retirés de l'interface) | Tableau avant/après : PR #31 |
| 3.3 « 21 » | Nombre réel : 21 chapitres par matière ; affiché « 21 chapitres » | PR #31 |
| 3.4 Promesse tenue | Vérifié : les 6 matières ont chacune 21 chapitres et 63 exercices, rien à masquer | Contrôle du programme (`/api/curriculum`) |
| 3.5 Vraies adresses | Une adresse par page (`/cours/svt/terminale/…`), vrais liens, bouton retour et favoris | PR #33, `scripts/routes.check.ts` |
| 3.6 Mobile 375 px | 0 élément qui déborde sur toutes les sections | Captures et méthode : `docs/mobile-375/` |
| 3.7 Accessibilité | Curseurs étiquetés, tout au clavier, équivalent texte de la scène 3D, contrastes corrigés | **Lighthouse Accessibilité 100** sur les 5 sections ; test clavier complet : `docs/accessibilite.md` |
| 3.8 Performance et repli | 3D chargée à l'approche de l'écran ; sans WebGL, carte de remplacement et chapitre utilisable ; sans accélération graphique, 3D lancée à la demande | **PageSpeed Insights mobile : accueil 95, chapitre 99** (bureau 99 et 99). `docs/performance.md` |
| 3.9 Mise à jour PWA | Bandeau « Mise à jour disponible — Recharger » | PR #32 (constaté à chaque déploiement) |

## Bloc 4 — Attrayant

| Point | Fait | Preuve |
|---|---|---|
| 4.1 Accueil public | Page séparée de l'appli : promesse, vidéo de la scène 3D (ADN), pour qui (élève, parent, enseignant), gratuit, bouton « Commencer gratuitement » | `https://euleria3d.com/`, PR #37 |
| 4.2 Confiance | Section « Pourquoi vous pouvez lui faire confiance » : qui est derrière, aucune publicité ni revente, rien de collecté sans compte, protections du compte | Accueil, PR #37 |
| 4.3 Identité | Domaine **euleria3d.com** ; ancien domaine en **301** page par page ; logo, favicon, image d'aperçu des liens (1200 × 630) | En ligne : `flagoconsulting.com/cours/svt/6e` → 301 vers `euleria3d.com/cours/svt/6e`. `docs/changement-domaine.md`, PR #43, #45 |
| 4.4 Ton et gamification | Élève : tutoiement, XP, jours de suite, 8 badges, visibles avec ou sans compte ; progression sans compte reprise à la création du compte. Parent : vocabulaire sobre | PR #38, #46 |

## Bloc 5 — Trouvable

| Point | Fait | Preuve |
|---|---|---|
| 5.1 Contenu sans JavaScript | Le serveur insère le contenu de chaque page (titre, résumé, leçon, liens) dans le HTML | `curl` d'une page chapitre : titre et texte présents. `docs/referencement.md` |
| 5.2 robots, sitemap, canonical | `robots.txt`, `/sitemap.xml` (174 adresses), balise canonical sur chaque page | En ligne, PR #39 |
| 5.3 Titres uniques | Titre et description uniques pour les 170 pages de l'appli | `scripts/seoPages.check.ts` |
| 5.4 Search Console | Propriété Domaine euleria3d.com validée, sitemap envoyé, indexation demandée (29/11/2026) | `docs/referencement.md` (rapports à relire vers le 10/12) |

## Annexe — Audit des routes `/api/*` (point 1.2)

Règle commune : toute route qui touche un compte identifie l'élève **par son jeton de connexion vérifié (Firebase)**,
jamais par un identifiant envoyé dans l'adresse ou le corps de la requête. Un élève ne peut donc pas désigner le
compte d'un autre. Toutes les routes d'écriture sont limitées en débit.

| Route | Méthode | Connexion | Renvoie | Test IDOR |
|---|---|---|---|---|
| `/api/health` | GET | Non | `ok` et l'heure | Sans objet |
| `/api/health/db` | GET | Non | `ok` si la base répond, sinon 503 (surveillance, voir `surveillance.md`) | Sans objet |
| `/api/curriculum` | GET | Non | Programme public (chapitres, exercices) | Sans objet |
| `/api/leaderboard` | GET | Non | Pseudonyme, XP, rang des volontaires uniquement | Sans objet |
| `/api/rooms` | GET | Non | Salons et messages non masqués (auteur = pseudonyme) | Sans objet |
| `/api/me` | GET | Oui | Son propre profil et sa progression | Fait : aucun identifiant accepté |
| `/api/me/age` | POST | Oui | Confirmation de l'âge | Fait |
| `/api/me` | DELETE | Oui | Suppression de son propre compte | Fait |
| `/api/me/chat-rules` | POST | Oui | Acceptation des règles | Fait |
| `/api/me/leaderboard` | PUT | Oui | Son choix d'apparaître au classement | Fait |
| `/api/me/preferences` | PATCH | Oui | Ses préférences d'affichage | Fait |
| `/api/me/import-guest` | POST | Oui | Reprise de sa progression sans compte (plafond 1 000 XP, une fois) | Fait |
| `/api/me/study-plan` | GET | Oui | Son plan de révision | Fait |
| `/api/me/mistakes` | GET | Oui | Son carnet d'erreurs | Fait |
| `/api/progress/attempt` | POST | Oui | Correction de sa réponse, ses XP | Fait |
| `/api/missions/complete` | POST | Oui | Ses XP de mission (plafond quotidien) | Fait |
| `/api/exams/history` | GET | Oui | Son historique d'examens | Fait |
| `/api/quiz/generate` | POST | Facultative | Questions, session à identifiant aléatoire | Fait : session liée à son propriétaire |
| `/api/quiz/answer` | POST | Facultative | Correction d'une question | Fait : refus si la session appartient à un autre |
| `/api/exams/start` | POST | Facultative | Sujet d'examen, session à identifiant aléatoire | Fait : idem |
| `/api/exams/submit` | POST | Facultative | Note et correction | Fait : refus si la session appartient à un autre |
| `/api/chapters/:id/flashcards` | GET | Facultative | Fiches publiques du chapitre (+ son propre suivi s'il est connecté) | Fait : `:id` = chapitre public |
| `/api/chapters/:id/flashcards/review` | POST | Facultative | Son propre suivi de révision | Fait |
| `/api/rooms/:slug/messages` | POST | Oui | Publication sous son pseudonyme (règles acceptées, débit limité) | Fait |
| `/api/rooms/messages/:id/report` | POST | Oui | Signalement d'un message (un par élève, pas le sien) | Fait : `:id` = message public |
| WebSocket `/ws` | — | Facultative | Présence, messages, duels : pseudonymes uniquement | Fait : identité tirée du jeton |
