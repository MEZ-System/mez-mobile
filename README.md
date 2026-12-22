# MEZ Mobile

Appli web du téléphone pour le MEZ-Dash : 11 valeurs moteur en direct, **alertes en langage simple** (mêmes textes que Studio) et choix de carto **Roulage / Puissance**, en Bluetooth via le MEZ-Dash. Le calculateur garde toujours la décision et revient en Roulage si le lien se coupe.

Adresse : **https://mez-system.github.io/mez-mobile/** (après activation de GitHub Pages).

- **Android** : ouvrir l'adresse dans Chrome, puis « Ajouter à l'écran d'accueil ».
- **iPhone** : Safari n'a pas le Bluetooth web. Installer **Bluefy – Web BLE Browser** (gratuit, App Store) et ouvrir l'adresse dedans.
- L'écran reste allumé tant que l'appli est reliée (écran éteint = retour en Roulage).
- Bouton « Démo sans Dash » : essai sans matériel, dans n'importe quel navigateur.

Dans Studio : Stratégies > Carto puissance > Source de la bascule = « Téléphone (Bluetooth via MEZ-Dash ou MEZ CAN Hub) » ou « Interrupteur + téléphone », puis « Vérifier et envoyer ».

Ce dépôt ne contient que la page web (aucun firmware, aucun secret). Source de référence : `app-mobile/` du dépôt MEZ-Dash. À chaque mise à jour, changer `CACHE` dans `sw.js` pour que les téléphones rechargent.

## Personnaliser l'affichage

Carte « Affichage » : Route (par défaut), Circuit, Réglage ou Tout, puis « Personnaliser » pour choisir les mesures, leur ordre et celles en grand. Le choix reste sur le téléphone. Les alertes et la carto restent toujours visibles.
