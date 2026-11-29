# Référencement (audit bloc 5)

## Ce qui est en place

| Point | Comment | Où |
|---|---|---|
| 5.1 Contenu lisible sans JavaScript | Accueil et pages légales : HTML statique. Pages de l'appli : le serveur insère le contenu de la page (titre du chapitre, résumé, leçon, liens vers les autres chapitres) dans le HTML ; React le remplace au chargement | `public/accueil.html`, `src/lib/seoPages.ts`, `server.ts` |
| 5.2 robots.txt, sitemap, canonique | `robots.txt` déclare le plan du site ; `/sitemap.xml` liste 174 adresses (accueil, 42 pages matière/classe, 126 chapitres, quiz, atelier 3D, pages légales) ; chaque page porte sa balise `canonical` | `public/robots.txt`, `server.ts` |
| 5.3 Titre et description uniques | Un titre et une description par chapitre, par matière/classe et par section (170 pages de l'appli, vérifiées uniques par `scripts/seoPages.check.ts`) ; le titre de l'onglet suit la navigation | `src/lib/seoPages.ts`, `src/App.tsx` |
| Pages personnelles | `/bilan` et `/entraide` : `noindex` (pas d'intérêt dans un moteur de recherche) | `src/lib/seoPages.ts` |
| Adresse inconnue | Vraie erreur 404 (chapitre inexistant compris), jamais une page vide indexée | `server.ts` |

Vérifier soi-même ce que voit un robot sans JavaScript :

```
curl -s https://euleria3d.com/cours/svt/terminale/svt-term-meiose-brassages-genetiques | grep -E "<title>|<h1|canonical"
```

## 5.4 Google Search Console — FAIT le 29/11/2026

Propriété de type **Domaine** `euleria3d.com` validée par enregistrement TXT (`google-site-verification=…`, ajouté
au DNS Hostinger, visible via dns.google). `sitemap.xml` envoyé ; indexation demandée pour l'accueil, `/cours/maths/6e` et
`/cours/svt/terminale/svt-term-meiose-brassages-genetiques`. Reste : relire les rapports Pages et Performances après une à
deux semaines (étape 5).

Procédure suivie :

À faire **sur le domaine définitif** (sinon tout est à refaire après le changement, voir `changement-domaine.md`).

1. Aller sur search.google.com/search-console avec un compte Google, « Ajouter une propriété » → type **Domaine** → saisir
   le nom de domaine (sans `https://`).
2. Google donne un enregistrement **TXT** : hPanel Hostinger → Domaines → DNS → ajouter cet enregistrement TXT, puis
   cliquer « Valider » dans Search Console (la propagation peut prendre de quelques minutes à quelques heures).
3. Menu **Sitemaps** → saisir `sitemap.xml` → Envoyer. Le statut doit passer à « Opération effectuée » avec 174 URL découvertes.
4. Menu **Inspection de l'URL** → coller l'adresse d'un chapitre → « Tester l'URL en ligne » : la capture doit montrer
   le titre et le contenu du chapitre. Puis « Demander une indexation » pour 2 ou 3 pages importantes.
5. Revenir après une à deux semaines : rapport **Pages** (pages indexées) et **Performances** (requêtes qui amènent des visiteurs).
