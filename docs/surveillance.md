# Être prévenu en cas de panne

Deux adresses à surveiller :

| Adresse | Répond 200 si… | Répond autre chose si… |
|---|---|---|
| `https://euleria3d.com/` | le site s'affiche | le serveur est arrêté |
| `https://euleria3d.com/api/health/db` | le serveur **et** la base répondent | la base est injoignable (503) |

`/api/health` (sans `/db`) ne vérifie pas la base exprès : la connexion Google s'en sert pour savoir si le serveur tourne.

## Mise en place (UptimeRobot, gratuit, 5 minutes)

1. Créer un compte sur uptimerobot.com (offre gratuite : contrôle toutes les 5 minutes).
2. **Add New Monitor** → type **HTTP(s)**, nom « Euleria – site », URL `https://euleria3d.com/`.
3. Deuxième monitor : nom « Euleria – base », URL `https://euleria3d.com/api/health/db`.
4. Dans **Alert Contacts**, laisser l'e-mail du compte coché pour les deux.

Un e-mail arrive quand une adresse ne répond plus, puis un autre quand elle revient.

## En cas d'alerte

- **« site » en panne** : hPanel → le site Node.js → redémarrer ; regarder les journaux du dernier déploiement.
- **« base » seule en panne** : tableau de bord Supabase → état du projet (en pause ? incident en cours sur status.supabase.com ?).
- Une mise en ligne ratée : voir la marche à suivre pour revenir en arrière.
