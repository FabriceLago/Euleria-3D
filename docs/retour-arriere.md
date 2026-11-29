# Revenir en arrière après une mise en ligne ratée

Toute fusion dans `main` est mise en ligne automatiquement par Hostinger (environ 1 minute).
Revenir en arrière = **annuler la fusion dans `main`** : Hostinger remet alors en ligne la version précédente de la même façon.

## 1. Le code (cas le plus courant)

1. Sur GitHub, ouvrir la PR fautive (onglet **Pull requests → Closed**).
2. En bas de la PR, bouton **Revert** : GitHub crée une nouvelle PR qui annule exactement ces changements.
3. Attendre la coche verte de la vérification, puis **Merge**.
4. Vérifier, une à deux minutes plus tard :
   - `https://euleria3d.com/` s'affiche ;
   - `https://euleria3d.com/api/health/db` répond `{"status":"ok","db":"ok"}`.

En ligne de commande, même résultat :

```bash
git checkout main && git pull
git log --oneline -5                 # repérer « Merge pull request #NN »
git checkout -b revert/pr-NN
git revert -m 1 <empreinte-du-merge>
git push -u origin revert/pr-NN      # puis ouvrir la PR et la fusionner
```

Ne jamais réécrire l'historique de `main` (`git reset`, `push --force`) : l'annulation reste visible et peut elle-même être annulée.

Les élèves qui ont déjà la page ouverte voient « Mise à jour disponible » et rechargent ; rien d'autre à faire.

## 2. Une variable d'environnement

hPanel → site Node.js → **Variables d'environnement** : remettre l'ancienne valeur, puis redémarrer.
Les variables `VITE_…` sont intégrées à la construction : après les avoir changées, relancer un déploiement (ou fusionner n'importe quelle PR).

## 3. La base de données

Annuler le code ne défait pas une migration déjà appliquée. Règle pour que le retour en arrière du code reste possible :

- une migration **ajoute** seulement (nouvelle table, nouvelle colonne facultative) ; l'ancien code l'ignore sans planter ;
- supprimer ou renommer une colonne se fait **dans un second temps**, une fois le nouveau code en ligne depuis quelques jours.

Si des données ont été abîmées ou perdues : restauration depuis la sauvegarde de la nuit, voir `sauvegarde-base.md`.

## 4. Après coup

Noter en deux lignes dans la PR d'annulation ce qui a cassé et pourquoi la vérification ne l'a pas vu ; ajouter un test dans `scripts/*.check.ts` si c'est possible.
