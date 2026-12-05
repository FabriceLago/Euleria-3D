# Passer à un domaine au nom d'Euleria (audit 4.3)

**05/12/2026 : flagoconsulting.com abandonné.** Le site Hostinger s'appelle désormais `euleria3d.com` (site Node.js
recréé depuis GitHub, `main` ; Node 24, build `npm run build`, entrée `server.js`). `flagoconsulting.com` n'est plus
rattaché à Euleria et peut accueillir un autre site : la redirection 301 décrite plus bas n'existe donc plus.
Retiré aussi des domaines autorisés de Firebase et des restrictions de la clé web. `CANONICAL_HOST=euleria3d.com`
reste utile (www → domaine nu, adresses canoniques).

**FAIT le 29/11/2026** : `euleria3d.com` acheté (expire le 29/11/2027), rattaché au site, HTTPS actif, `www` → domaine nu,
domaine autorisé dans Firebase, `CANONICAL_HOST=euleria3d.com` actif. Vérifié : `https://flagoconsulting.com/cours/svt/6e`
→ 301 vers `https://euleria3d.com/cours/svt/6e` ; canonicals et sitemap en euleria3d.com ; fenêtre de connexion Google
ouverte sans erreur de domaine (PR #43, #44).

Le code est prêt : il reste des étapes à faire **soi-même** (achat, comptes). Compter environ 30 minutes, plus la propagation DNS.

## 1. Acheter le domaine

Chez Hostinger (le site y est déjà hébergé), par exemple un nom en `euleria…`. Vérifier la disponibilité et le prix avant de payer.

## 2. Le rattacher au site

hPanel → le site → **Domaines** : ajouter le nouveau domaine au même site (alias ou domaine principal), puis attendre le
certificat HTTPS (automatique).

## 3. Autoriser la connexion Google sur ce domaine

**Indispensable**, sinon « Connexion Google » échoue sur le nouveau domaine :
Firebase console → Authentication → Settings → **Authorized domains** → ajouter le nouveau domaine.

## 4. Activer la redirection 301

hPanel → le site Node.js → **Variables d'environnement** : `CANONICAL_HOST=nouveau-domaine` (sans `https://`), puis
redémarrer l'appli. Toute adresse sur l'ancien nom (`flagoconsulting.com/cours/svt/6e`…) est alors redirigée en 301
vers la même adresse sur le nouveau domaine. Test :

```
curl -sI https://flagoconsulting.com/cours/svt/6e   →  HTTP 301, Location: https://nouveau-domaine/cours/svt/6e
```

## 5. Mettre à jour les adresses écrites en dur

Remplacer `https://flagoconsulting.com` par le nouveau domaine dans :

- `public/accueil.html` (canonical, og:url, og:image, twitter:image)
- `index.html` (og:image, twitter:image)
- `public/mentions-legales.html` (« Le site Euleria 3D (flagoconsulting.com) »)
- `public/robots.txt` (ligne `Sitemap:`)

Les adresses canoniques des pages de l'appli et le plan du site (`/sitemap.xml`) suivent tout seuls
`CANONICAL_HOST` : rien à changer pour eux.

Puis fusionner : la mise en ligne est automatique.

## 6. Vérifier l'aperçu des liens

Coller l'adresse dans une conversation WhatsApp : l'image `og-image.jpg` (1200 × 630) doit apparaître. Les outils de
débogage de Facebook ou LinkedIn permettent de forcer la relecture si un ancien aperçu reste en cache.

La déclaration du domaine dans Google Search Console fait partie du bloc 5 (point 5.4).
