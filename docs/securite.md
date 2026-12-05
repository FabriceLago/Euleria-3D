# Audit de sécurité — 4 décembre 2026

Périmètre : code du dépôt (serveur Express, appli React), base Supabase (conseiller de sécurité), dépendances npm, historique Git complet, comportement du serveur construit en mode production (tests en local).

## Résultat

| | Nombre |
|---|---|
| Failles exploitables trouvées | **0** |
| Faiblesses corrigées | 5 |
| Alertes Supabase voulues, expliquées ci-dessous | 3 |
| Actions à faire hors code | 3 (dont 1 urgente) |

## Corrigé

| Constat | Gravité | Correction |
|---|---|---|
| `websocket-driver` 0.8.0 (dépendance de Firebase) : 3 failles d'épuisement mémoire (GHSA-7487-9gcw-9w8w, GHSA-v674-7268-hvqh, GHSA-j7r2-xppq-m353) | Haute (selon npm) | `npm audit fix` → **0 vulnérabilité** |
| Routes de lecture publiques (programme, classement, salons, cartes de révision) sans limite : surcharge volontaire de la base possible | Moyenne | Limite générale sur `/api` : 600 requêtes/minute par adresse (large, pour une classe derrière une seule adresse), en plus des limites strictes par route |
| Activités suspectes non journalisées (requêtes bloquées, origines étrangères refusées) | Moyenne | Ligne `[sécurité] …` dans le journal Hostinger, une seule fois par adresse et par fenêtre |
| Variables d'environnement jamais vérifiées au démarrage | Faible | En production, le journal liste les variables manquantes (noms seulement), un `NODE_ENV` incorrect et un `SQL_ADMIN_PASSWORD` qui n'a rien à faire en ligne |
| Jeton de connexion de taille illimitée sur les routes protégées | Faible | Jeton vide ou de plus de 4 096 caractères refusé avant toute vérification |
| `autoprefixer` installé mais inutilisé (Tailwind 4 le fait déjà) | Hygiène | Retiré |

## Vérifié, déjà en place

| Demande | État | Preuve |
|---|---|---|
| Vraie authentification | ✅ | Connexion Google (Firebase) ; chaque route protégée vérifie le jeton côté serveur (`src/middleware/auth.ts`) ; compte seulement à partir de 15 ans |
| Hacher les mots de passe | Sans objet | Aucun mot de passe : la connexion passe par Google, rien n'est stocké chez nous |
| Liens de réinitialisation qui expirent | Sans objet | Pas de mot de passe, donc pas de réinitialisation |
| Cookies de session / protection CSRF | Sans objet | Aucun cookie : le jeton part dans l'en-tête `Authorization`, qu'un site tiers ne peut pas joindre à une requête, donc pas de CSRF possible |
| Cacher les clés d'API | ⚠️ | Aucun secret dans le code ni dans le navigateur. **Mais** la variable d'hébergement `VITE_SUPABASE_ANON_KEY` contient une clé Supabase *secrète* (avertissement à chaque construction) : la construction la retire du site (`vite.config.ts`), elle n'a donc pas été exposée, mais elle ne doit pas rester là (voir « À faire », point 1). La clé web Firebase (`AIza…`) est publique par conception |
| Sécuriser la base | ✅ | RLS sur toutes les tables ; chaque élève ne lit que ses lignes ; `exercises` (les réponses) et les signalements du chat sont fermés au navigateur |
| Requêtes paramétrées | ✅ | Tout passe par Drizzle ; les rares `sql\`…\`` n'insèrent que des colonnes et des nombres, envoyés en paramètres ; aucune concaténation de texte dans du SQL |
| Valider les formulaires côté serveur | ✅ | Identifiants et noms de salon contrôlés (`Number.isInteger`, `ROOM_SLUG_REGEX`), XP importés plafonnés, âge vérifié, réponses de quiz et de missions recalculées côté serveur |
| Failles XSS | ✅ | Aucun `innerHTML`, `dangerouslySetInnerHTML` ni `eval` ; React échappe tout ; caractères de contrôle retirés du chat ; CSP stricte (preuve : `docs/preuve-chat-xss.jpeg`) |
| Imposer HTTPS | ✅ | HSTS 1 an + `upgrade-insecure-requests` ; http → https en 301 |
| En-têtes de sécurité | ✅ | CSP, HSTS, X-Frame-Options DENY, nosniff, Referrer-Policy, Permissions-Policy, `x-powered-by` retiré (A+ sur securityheaders.com le 29/11) |
| Restreindre CORS | ✅ | Liste blanche (`APP_URL`, `ALLOWED_ORIGINS`) ; origine étrangère → 403 (testé) ; WebSocket protégé de la même façon |
| Limiter les requêtes | ✅ | Limites strictes par route qui écrit ou calcule (5 à 60/min), plafond par élève sur le chat, et désormais filet général sur `/api` ; 429 avec `Retry-After` (testé) |
| Taille des requêtes | ✅ | Corps JSON limité à 64 ko (413 testé), messages WebSocket à 16 ko |
| Routes admin verrouillées | Sans objet | Aucune route d'administration ; la modération du chat est automatique (signalements) |
| Type et taille des fichiers envoyés | Sans objet | Le site n'accepte aucun envoi de fichier |
| Prix et paiement | Sans objet | Gratuit, aucun paiement |
| Mode debug désactivé | ✅ | En production : pas de serveur Vite ; erreurs génériques côté navigateur, détail seulement dans le journal |
| Fichiers exposés | ✅ | `.env`, `.git`, `server.ts`, `package.json`, `src/…`, `supabase/schema.sql`, `docs/…`, `node_modules/…` : tous en 404 (testé). Seul `dist/` est servi |
| Secrets dans l'historique Git | ✅ | Tout l'historique scanné (clés Supabase, AWS, GitHub, OpenAI, clés privées, chaînes PostgreSQL, JWT) : **aucun secret** ; aucun fichier `.env` ou de clé n'a jamais été commité |
| Révoquer les clés compromises | ⚠️ À faire | Aucune clé n'a fuité dans le code ni dans le site, mais la clé Supabase secrète stockée par erreur dans les variables d'hébergement doit être remplacée et révoquée (« À faire », point 1) |
| Dépendances vulnérables / inutiles | ✅ | 0 vulnérabilité (`@fastify/busboy` 3.2.7 en PR #59, `minimatch` 11.0.10 en PR #61) ; `@google/genai` (PR #56) et `autoprefixer` retirés |

## Alertes Supabase voulues

- **Vue `public_leaderboard` en `SECURITY DEFINER`** (niveau « erreur ») : elle doit lire `users` malgré la RLS pour construire le classement, mais n'expose que rang, pseudonyme et XP des 50 premiers élèves *volontaires*, exactement ce que montre déjà `/api/leaderboard`.
- **Fonctions `current_euleria_user_id` et `euleria_sync_xp`** appelables par un élève connecté : la première ne renvoie que son propre identifiant, la seconde ne modifie que sa propre ligne (+100 XP au plus toutes les 5 s).
- **Tables `exercises` et `chat_message_reports` sans règle RLS** : cela ferme complètement l'accès depuis le navigateur ; le serveur y accède avec son propre compte.

## Tests (serveur construit, mode production, en local)

| Test | Attendu | Obtenu |
|---|---|---|
| En-têtes de sécurité sur `/` | présents | ✅ |
| 10 fichiers sensibles | 404 | ✅ 10/10 |
| Requête depuis `https://pirate.example` | 403 + ligne au journal | ✅ |
| `/api/me` sans jeton, jeton faux, jeton de 6 000 caractères | 401 | ✅ |
| Corps de 100 ko | 413 | ✅ |
| JSON invalide | 400 sans trace technique | ✅ |
| 32 requêtes/min sur `/api/health/db` | 429 dès la 31ᵉ + une ligne au journal | ✅ |
| 605 requêtes/min sur `/api` | 429 dès la 601ᵉ, pages toujours servies | ✅ |
| Démarrage sans les variables de base | variables manquantes listées au journal | ✅ |

## À faire hors code

1. **Urgent : remplacer la clé Supabase secrète** : hPanel → site Node.js → Variables d'environnement → `VITE_SUPABASE_ANON_KEY` = la clé *publique* (`sb_publishable_…`, Supabase → Project Settings → API Keys), puis relancer une construction ; ensuite, dans Supabase, révoquer l'ancienne clé secrète (et en créer une nouvelle si un outil s'en sert). Vérification : l'avertissement « clé SECRÈTE » disparaît du journal de construction.
2. **Restreindre la clé web Firebase au domaine** : Google Cloud Console → projet Firebase → API et services → Identifiants → clé « Browser key » → Restrictions d'application : *Sites web* → `https://euleria3d.com/*` et `https://flagoconsulting.com/*`. Elle reste publique, mais ne servira plus depuis un autre site.
3. **Surveiller le journal Hostinger** (hPanel → site Node.js → journaux) : chercher `[sécurité]` et `[configuration]`.

## Limites

- Le pare-feu de Hostinger a bloqué l'adresse de l'auditeur après les essais sur `/.env` et `/.git` en production (comportement attendu) ; les tests ont donc été refaits sur le serveur construit en local. Les en-têtes en ligne avaient été vérifiés le 29/11 (A+).
- Pas de test d'intrusion par un tiers, ni d'analyse des réglages internes de Hostinger et de Google.
