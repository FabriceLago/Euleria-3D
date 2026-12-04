# Euleria 3D

Révisions de la 6ᵉ à la Terminale avec des modèles 3D, des exercices corrigés, des quiz et des examens blancs.
En ligne : https://euleria3d.com

React 19 + Vite + Tailwind (navigateur), Express (`server.ts`), PostgreSQL sur Supabase (Drizzle), connexion Google par Firebase Auth, Three.js pour la 3D.

## Lancer le projet sur son ordinateur

Prérequis : Node.js 22 ou plus.

```bash
npm ci
cp .env.example .env      # puis remplir (voir les commentaires du fichier)
npm run dev               # http://localhost:3000
```

## Vérifier avant une PR

Les mêmes contrôles tournent automatiquement sur chaque PR (`.github/workflows/ci.yml`) :

```bash
npx tsc --noEmit                                         # types
for f in scripts/*.check.ts; do npx tsx "$f"; done       # tests
npm run build                                            # construction (dist/ + server.js)
```

## Mise en ligne

Fusionner dans `main` = mise en ligne automatique sur Hostinger (environ 1 minute) : `npm run build` puis `npm start`.
Les réglages de production se font dans hPanel → site Node.js → Variables d'environnement (liste dans `.env.example`).

## Base de données

- Schéma : `src/db/schema.ts` ; script complet pour une base neuve : `supabase/schema.sql` (Supabase → SQL Editor).
- Les migrations sont appliquées à la main : on ajoute d'abord, on supprime plus tard (voir `docs/retour-arriere.md`).

## Documentation

| Sujet | Fichier |
|---|---|
| Être prévenu d'une panne | `docs/surveillance.md` |
| Revenir en arrière | `docs/retour-arriere.md` |
| Sauvegarde et restauration de la base | `docs/sauvegarde-base.md` |
| Bilan de l'audit | `docs/bilan-audit.md` |
| Audit de sécurité | `docs/securite.md` |
| Test avec des élèves | `docs/test-utilisateurs.md` |
| Accessibilité, performance, référencement, modération | autres fichiers de `docs/` |
