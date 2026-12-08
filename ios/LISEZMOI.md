# Appli iPhone « Voyant »

Vraie appli iPhone : elle affiche le site https://theotrocellier-hub.github.io/voyant/ et gère elle-même le Bluetooth
avec le boîtier (CoreBluetooth). Plus besoin de Bluefy. Chaque publication du site arrive toute seule dans l'appli.
C'est la même base que l'appli iPhone d'OBD iCar Pro, renommée. Les noms internes du projet (OBDiCar) sont gardés.

- `OBDiCar/BLEBridge.swift` : le Bluetooth (recherche, connexion, notifications, écriture).
- `OBDiCar/bluetooth-polyfill.js` : donne à la page `navigator.bluetooth`, comme Chrome ou Bluefy.
- `OBDiCar/WebView.swift` : l'affichage du site, l'export de fichiers et l'ouverture des liens externes dans Safari.
- `OBDiCar/OBDiCarApp.swift` : l'appli et la fenêtre de choix du boîtier.

Nom affiché : Voyant. Identifiant : `fr.voyant.app`. Les deux applis, iCar Pro et Voyant, peuvent être installées en même temps.

## Installer sur l'iPhone (compte Apple gratuit)

1. Installer Xcode (App Store du Mac), l'ouvrir une fois et accepter l'installation des composants iOS.
2. Ouvrir `ios/OBDiCar.xcodeproj`.
3. Dans Xcode › Réglages › Comptes, ajouter son identifiant Apple.
4. Cliquer sur le projet OBDiCar › cible OBDiCar › Signing & Capabilities, puis choisir son « Team » (Personal Team).
   Si Xcode dit que l'identifiant est déjà pris, changer le « Bundle Identifier » (par exemple `fr.voyant.app2`).
5. Brancher l'iPhone avec un câble, le choisir en haut de Xcode, puis appuyer sur ▶︎.
6. La première fois, sur l'iPhone :
   - Réglages › Confidentialité et sécurité › Mode développeur : l'activer, puis redémarrer ;
   - Réglages › Général › VPN et gestion de l'appareil : faire confiance à son identifiant Apple.

Avec le compte gratuit, l'appli s'arrête au bout de 7 jours. Il suffit alors de rebrancher l'iPhone et d'appuyer sur ▶︎ (1 minute).
