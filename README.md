# Voyant – diagnostic auto

Web app installable (PWA) qui se connecte à un boîtier OBD2 **ELM327 Bluetooth LE** (Vgate iCar Pro BLE 4.0 et compatibles).
Plus simple qu'OBD iCar Pro : pas de compteurs, trajets ni banc, seulement le diagnostic et les options.

## Onglet Diagnostic (toutes les marques)
Norme OBD commune à toutes les voitures (essence depuis 2001, diesel depuis 2004 en Europe ; 1996 aux États-Unis).
- Identité : VIN (09 02), marque et pays déduits du VIN (`js/marques.js`), protocole, batterie (ATRV), énergie (PID 51), kilométrage (PID A6).
  - Si le VIN est illisible parce que deux calculateurs répondent en même temps, il est redemandé au seul moteur (7E0).
- Voyant moteur, nombre de codes et tests antipollution (01 01), fusionnés quand plusieurs calculateurs répondent (moteur, boîte automatique, hybride) : un test n'est « fait » que si tous l'ont fait. Filtre à particules essence reconnu.
- Défauts mémorisés (03), en attente (07), permanents (0A), conditions au moment de la panne (02).
- **Essai complet de Voyant** (`js/essai.js`) : toutes les lectures à la suite sur la vraie voiture, en lecture seule (aucun effacement, aucun test d'actionneur, aucun réglage changé) : boîtier et voiture, défauts du moteur, valeurs standard, autres calculateurs, « L'essentiel » des valeurs constructeur (40 demandes au plus), boîtier habitacle et tableau de bord Renault (identification et états seulement), options. Une étape qui échoue n'arrête pas les suivantes. Le rapport (chaque lecture, durée, erreur) et le journal de l'essai se partagent en fichier.
- **Contrôle avant achat d'occasion** (`js/occasion.js`), lecture seule. Il cherche ce qui trahit un problème caché :
  - défauts effacés juste avant la visite : distance (PID 31), démarrages à froid (PID 30) et temps moteur (PID 4E) depuis l'effacement presque à zéro, tests antipollution pas refaits. Si les défauts n'ont pas été effacés récemment, un test des vapeurs d'essence pas fini est jugé normal (il est long à se faire) ;
  - panne effacée mais pas réparée : code permanent (0A) sans le code mémorisé (03) ;
  - pièce venue d'une autre voiture ou jamais programmée : VIN de chaque calculateur (`22 F190` en UDS, `21 81` sur les calculateurs Renault en KWP, 17 caractères puis un CRC). La référence est le VIN le plus fréquent, moteur compris : si deux calculateurs sont d'accord contre le moteur, c'est le moteur qui vient d'ailleurs. Un tableau de bord d'une autre voiture est signalé comme le plus grave (kilométrage peut-être faux) ;
  - kilométrage qui ne colle pas avec celui que l'on tape : kilométrage du moteur (PID A6), ou distance depuis l'effacement plus grande que le compteur ;
  - verdict en 4 niveaux (Rien de suspect, À vérifier, Méfiance, Gros doute), les chiffres lus, le VIN de chaque calculateur et 3 vérifications à faire soi-même (carte grise, témoins au contact, HistoVec). Les textes disent que ce sont des indices, pas des preuves. Le rapport se partage et se met en PDF comme le diagnostic.
- **Chercher un code**, même sans boîtier : code tapé de plusieurs façons (`p0420`, `C0035-31` avec le type de panne, `0420`), code Renault interne (`DF001`, expliqué), code hexadécimal BMW, ou des mots (« catalyseur », « ratés cylindre 3 ») cherchés dans les fiches françaises, sans tenir compte des accents. Bouton « Chercher sur internet » (code et marque seulement), aussi dans le rapport pour les codes sans fiche.
- **Ratés d'allumage par cylindre** (service 06, CAN) : MID A2 à AD, TID 0B (moyenne des 10 derniers trajets) et 0C (trajet en cours). Format vérifié dans python-OBD.
- **Voitures récentes « OBD sur UDS »** (SAE J1979-2), qui ne répondent plus à 01 00. Lecture seule :
  - valeurs par `22 F4xx` (même numéro que le PID) ;
  - VIN par `22 F802`, sinon `22 F190` ;
  - défauts du moteur en UDS (`19 02 FF` sur 7E0) ;
  - voyant déduit des défauts (bit 7 du statut) ;
  - effacement `14 FF FF FF`.
  - À vérifier sur une vraie voiture : seule la variante simulée est testée.
- Si seul le calculateur moteur répond en UDS (certaines électriques), Voyant lit ses défauts et les autres calculateurs.
- Verdict en 5 niveaux : Tout va bien, À surveiller, À faire réparer, Urgent, Arrête le moteur.
- Explications en français (`js/codes.js`) : titre, gravité, causes probables, que faire. Il y a 282 fiches, dont les ratés d'allumage, le mélange, le catalyseur, les sondes lambda, la distribution, les capteurs, le turbo, l'EGR, le FAP, le préchauffage, le réseau, l'AdBlue, les capteurs NOx, et les batteries hybrides et électriques. Les autres codes gardent la description de la norme, en anglais (`data/codes-en.json`, base Wal33D/dtc-database, licence MIT).
- **Autres calculateurs** (voitures en CAN 11 bits, en général depuis 2008), en lecture seule. Le module est `js/calculateurs.js`.
  - Les adresses par marque viennent de `data/calculateurs.json` (base OBDb, licence CC BY-SA 4.0, reprise d'OBD iCar Pro). Il y a 85 marques. Pour une marque inconnue, l'appli essaie les adresses communes à au moins 3 constructeurs.
  - Lecture UDS `19 02 AF` (comme DDT4all avec un ELM327 : seulement les défauts présents, en attente, confirmés ou avec voyant ; réponse plus courte, moins de trames mélangées), `19 02 FF` si le calculateur refuse ce masque, sinon KWP `18 02 FF 00` ou `17 FF 00`. Le type de panne est traduit en français (norme SAE J2012).
  - La gravité et le conseil dépendent du calculateur : airbag, ABS / ESP, direction, boîte…
- Codes propres aux marques : `data/marques/*.json`, 32 marques, avec Seat, Škoda et Cupra rattachées à Volkswagen, etc. Il n'y en a pas pour Renault ni PSA.
- **Contrôle technique** : Prêt, À vérifier ou Pas prêt, d'après le voyant moteur, les défauts airbag et ABS, et les tests antipollution.
- **Depuis le dernier diagnostic** : nouveaux défauts, défauts revenus après un effacement, défauts disparus. Les effacements sont notés dans l'historique.
- Effacement, avec confirmation et moteur coupé : `04` pour le moteur, `14 FF FF FF` ou `14 FF 00` pour les autres calculateurs.
- **Test batterie et alternateur** :
  - 4 étapes : moteur coupé, creux pendant le démarrage, ralenti, puis phares et ventilation allumés ;
  - seuils : 12,3 V au repos, 9,6 / 10 V au démarrage, de 13,0 à 15,0 V en charge ;
  - tient compte des alternateurs pilotés.
- **Animation 3D** pendant le diagnostic (`js/anim3d.js`) : voiture en fil de fer dessinée sur un canvas, sans bibliothèque. La partie lue s'allume (moteur, roues pour l'ABS, habitacle pour l'airbag…). Image fixe si le téléphone demande moins d'animations.
- Circuit 24 V (camions, cars) reconnu : seuils du test batterie doublés.
- **Valeurs en direct : courbes et enregistrement** (`js/direct.js`).
  - Touche une valeur pour voir sa courbe (3 au plus, chacune avec sa propre échelle, sans double axe) ; les valeurs suivies sont lues à chaque tour, les autres un tour sur six. Courbe des 2 dernières minutes, ou de tout l'enregistrement. Le doigt sur la courbe donne la valeur et l'heure du point le plus proche. Limite haute ou basse en pointillé quand elle est proche. Écart minimal par unité (1 V, 10 °C, 200 tr/min…) : une valeur stable reste plate. Le trait est coupé après 10 s sans mesure.
  - « Enregistrer » garde chaque mesure (aussi sur le téléphone toutes les 10 s, `voyant:enregistrement`, 20 000 tours au plus), puis « Partager le fichier » donne un CSV (point-virgule, virgule décimale, UTF-8 avec BOM : s'ouvre tel quel dans Excel et Numbers en français). Après une coupure Bluetooth suivie d'une reconnexion automatique, les valeurs et l'enregistrement reprennent seuls ; « Reprendre » continue le même fichier.
- **Ratés en direct** : depuis le rapport, les compteurs du service 06 sont relus toutes les 1,5 s, moteur tournant.
- Niveau d'AdBlue (PID 85, octet F). État de santé de la batterie de traction des électriques et hybrides rechargeables (SAE J1979-3, `22 F4 B2`, A × 100 / 255), testé seulement en simulation.

## Onglet Garage
Module `js/garage.js`. Tout est gardé dans `localStorage`, sous la clé `voyant:voitures`.
- **Voitures** : ajoutées à la première connexion (clé : VIN), ou à la main. Chacune garde son kilométrage, lu par le PID A6 ou noté à la main.
- **Entretien** : vidange, filtres, liquide de frein, freins, pneus, bougies, distribution, contrôle technique.
  - Les intervalles habituels sont réglables pour chaque voiture.
  - Rappels « Bientôt » ou « À faire » (moins de 1 500 km ou 30 jours), aussi affichés sur la carte de la voiture dans l'onglet Diagnostic.
- **Historique par voiture**, exportable en PDF par la fenêtre d'impression.
- **Dépannage** : le journal technique est gardé sur le téléphone (`voyant:journal`, 4 000 lignes au plus, une ligne « ==== Voyant ouvert le… » à chaque ouverture), même après une coupure Bluetooth ou la fermeture de l'appli. Bouton « Partager le journal » (fichier texte par la feuille de partage, sinon texte, presse-papiers ou téléchargement), aussi dans la fiche du boîtier (touche le bandeau en haut).
- **Plaque d'immatriculation** saisie à la main, mise en forme SIV (AB-123-CD) ou FNI (123 ABC 75). Elle s'affiche comme une plaque française dans le Garage, sur la carte de la voiture connectée et dans le PDF.
- **Échéances** par voiture (assurance, garantie, vignette d'autoroute…) : rappel 30 jours avant dans l'onglet Diagnostic, bouton « Renouveler ».
- **Sauvegarde** : exporte toutes les clés `voyant:` dans un fichier JSON (feuille de partage de l'iPhone, sinon téléchargement). L'import vérifie le fichier, demande confirmation, remplace les données de Voyant puis recharge la page.
- **Thème** au choix : violet (par défaut : verre dépoli sur fond aux reflets violets), sombre, clair ou automatique (`data-theme` sur `<html>`, clé `voyant:theme`).
- **Voiture 3D en vitrine** sur l'accueil et la carte de la voiture connectée : elle tourne seule et se fait pivoter au doigt. Elle ne tourne que lorsqu'elle est visible.
- Animation 3D aussi pendant la lecture des options.
- Partage du rapport en texte, **PDF** par la fenêtre d'impression (mise en page papier), valeurs en direct, historique local.
- Bluetooth :
  - après une coupure, 3 essais de reconnexion automatique ;
  - si le navigateur garde l'autorisation (`getDevices`), bouton « Reconnecter » sans passer par la liste.
- Connexion plus solide (reprise d'OBD iCar Pro) :
  - le protocole et les réglages de ligne qui ont marché sont retenus et essayés en premier la fois suivante ;
  - « Recherche approfondie » (1 minute) quand rien ne répond : 14 combinaisons de protocole et de réglages, une par une ;
  - contact coupé : le réseau CAN répond « NO DATA », la connexion est gardée et l'appli guette le contact (toutes les 4 s pendant 3 min, puis toutes les 15 s jusqu'à 10 min) ;
  - mode rapide (`01 0C 1`) quand le boîtier le gère.

## Onglet Valise (calculateur par calculateur)
- Liste des calculateurs de la marque et du modèle, bouton « Chercher ceux qui répondent ».
- Pour chacun : identification (références, versions), défauts avec effacement confirmé, valeurs constructeur en lecture seule (base OBDb, choix du modèle et de l'année, lecture en direct).
- « L'essentiel » : seulement les valeurs les plus utiles (températures d'embrayage et d'huile, points de léchage, launch control, suralimentation, état de santé de batterie, entretien), lues en quelques secondes. Sur la boîte EDC d'une Clio 4 : 12 demandes au lieu de 148.
- Tests d'actionneurs sur le boîtier habitacle Renault / Dacia (T4 : Clio 4, Captur 1… ; C1A : Clio 5, Sandero 3…) : feux, portes, vitres, essuie-glaces, dégivrage, témoins. Boîtier identifié avant tout envoi, confirmation si la version n'est pas vérifiée, arrêt automatique, bouton « Tout arrêter ». Pas de démarreur, de super-condamnation ni d'alimentation forcée.
- Mégane 3 / Scénic 3 (boîtier BCM95) : états en direct seulement (portes, commodos, clignotants, essuyage, pédales, bouton de démarrage, tension, température extérieure, vitesse), aucune commande. Une démo « Scénic 3 » est dans « Quels véhicules ? ».
- Boîtier T4 : états en direct (portes, verrouillage, commodos, pédales, batterie, pression et température des pneus), animations lumineuses (tout s'éteint à la fin ; celles qui verrouillent demandent confirmation).
- Tableau de bord Renault (743 → 763) : témoins, aiguilles, écran, sons, éclairage. Identifié avant (fournisseur GK5 ou ANC, logiciel 0062), arrêt automatique.
- Autres marques, en lecture seule : boîtiers de carrosserie par famille (PSA, Fiat, VW, Toyota, Ford, GM, Kia / Hyundai, Honda…), y compris en CAN 29 bits, avec les états de carrosserie OBDb traduits ; note quand la prise OBD ne câble pas le bus du boîtier.
- Ligne K (broche 7) : moteur des BMW d'avant 2001, boîtier habitacle des Clio II et de certaines Kia / Hyundai. Identification et défauts en lecture seule, puis retour au mode OBD normal.

## Onglet Options (par marque)
Réglages à activer ou désactiver, rangés dans les calculateurs (`js/options.js`). Les recettes sont reprises d'OBD iCar Pro, qui les tient des bases Renault DDT.
- **Renault / Dacia, famille Clio 4** (Clio 4 dont RS, Captur 1, Twingo 3, Dacia 2012-2020) :
  - boîtier habitacle T4 (745 → 765) : Stop & Start, vitres fermées au verrouillage, bip au verrouillage, essuie-glace arrière en marche arrière, warnings au freinage d'urgence ;
  - compteur (743 → 763) : heure, éco-conduite, page température, bip du limiteur ;
  - Stop & Start dans le calculateur moteur (7E0, 29F5) pour Kadjar, Mégane 4, Scénic 4 et Talisman (surtout les diesels).
  - **Mégane 3, Scénic 3, Grand Scénic 3, Fluence** : boîtier habitacle BCM95 (745 → 765, KWP, `10C0`) : reverrouillage automatique (`210B` octet 3 / `3B15`), éclairage d'accompagnement (`210A` octet 3 bit 0x01 / `3B3A`), balayage anti-gouttes (`2107` octet 3 bit 0x20 / `3B50`), warnings au freinage d'urgence (`2109` octet 3 bit 0x80 / `3B1B`). Chaque écriture choisie ne contient que ce réglage. Reconnu par `2180` : diag 4, fournisseur 001, logiciel 140E et une des 37 versions connues (octets 19-20). Positions vérifiées identiques dans les 17 définitions Renault BCM95_SW6 à SW25 et BCMX95 (base DDT, miroir public `laravelcompany/ecudocs.com`, comparées le 23 décembre 2026). Pas retenus : fermeture des vitres au verrouillage (exige l'anti-pincement sur chaque vitre), alerte de carte absente et verrouillage en s'éloignant (bloc antidémarrage), feux de jour, capteur de pluie et feux automatiques (dépendent de l'équipement), pression des pneus.
  - Un boîtier habitacle n'est reconnu T4 que si sa version exacte est dans la liste : avant v19, « fournisseur 001 ou 021, diag 4 à 13 » laissait passer les boîtiers d'autres modèles (Mégane 3, Scénic 3, Laguna 3, Kadjar, Twingo 2…), où les mêmes numéros désignent d'autres réglages.
  - Stop & Start dans le boîtier de servitude (74D → 76D) quand le moteur ne l'a pas (Kadjar essence…) : USM des Kadjar, Mégane 4, Scénic 4, Talisman, Espace 5, Koleos 2 (`0153`, bit 0x80), UPC des Mégane 3, Scénic 3, Laguna 3, Kangoo 2, Master 3 (`0752`, bit 0x01), EMM des Clio 4, Captur, Twingo 3 (`216B` / `3B6B`, bit 0x40). Seulement si la version du boîtier (diag / fournisseur / logiciel, par `2180` ou `F1A0` / `F18A` / `F194`) est dans la liste tirée de la base Renault par OBD iCar Pro (analyse du 11 décembre 2026).
- **Nissan, Infiniti, Mercedes, Smart, Lada à pièces Renault** : seulement le Stop & Start, dans le calculateur moteur (29F5) si sa version (diag / fournisseur / logiciel) est dans la liste des 146 moteurs Renault de la base, ou dans le boîtier de servitude (USM du Qashqai J11…). Sinon rien n'est envoyé.
- **Stop & Start des autres marques** : guide des méthodes rapportées par les propriétaires (OBDeleven / VCDS, Diagbox, FORScan, BimmerCode, AlfaOBD…), celle de la marque en premier. Voyant n'envoie rien pour ces marques.
- Sécurité :
  - identification du calculateur avant tout envoi (fournisseur et version), sinon rien n'est envoyé ; un calculateur non reconnu n'est plus interrogé pour les options suivantes ;
  - batterie d'au moins 11,8 V, moteur coupé ;
  - seul le bit du réglage est modifié, puis il est relu ;
  - valeur d'origine gardée sur le téléphone, avec un bouton « Tout remettre comme à l'origine ».
- Ajouter une marque : décrire ses calculateurs et options dans `options.js`, avec des recettes vérifiées. Ne jamais en deviner.

## Tous les véhicules

- **Camions, cars, bus, engins agricoles et de chantier** (`js/j1939.js`), norme SAE J1939, lecture seule. Voyant la cherche tout seul quand rien ne répond en OBD, et en premier sur un circuit 24 V. Il essaie d'abord le protocole A (250 kbit/s), puis le B réglé à 500 kbit/s (`AT PB 42 01`).
  - Il demande à tous les calculateurs : DM1 (`00FECA`, défauts actifs et voyants, dont le STOP rouge), DM2 (`00FECB`, défauts passés), VIN (`00FEEC`), heures moteur, distance totale, température et AdBlue.
  - En-têtes sur 4 octets (`AT H1`, `AT JHF0`) pour savoir quel calculateur répond. Les transferts en plusieurs trames sont réassemblés.
  - Codes SPN + FMI traduits en français (environ 130 SPN courants, les 32 FMI). Nom des calculateurs d'après le tableau d'adresses J1939.
  - Pas d'effacement, de Valise ni d'Options sur un poids lourd. « Démo d'un camion » dans « Quels véhicules ? ».
- **Euro VI et normes récentes :** la recherche « OBD sur UDS » essaie aussi le CAN 29 bits (WWH-OBD).
- **Chercher tous les calculateurs**, toutes marques : question de présence `3E 00` (ne change rien) à chaque adresse de diagnostic, de `700` à `7F7` en 11 bits, puis `18 DA xx F1` en 29 bits. Filtre large, en-têtes affichés pour savoir qui répond. Le nom vient de la base en français, sinon de ce que donne le calculateur (`22 F197`). Les calculateurs trouvés sont gardés par voiture (`voyant:calculateurs:<VIN>`), puis lus à chaque diagnostic et dans la Valise. Environ 1 à 2 minutes.
- **Autres calculateurs aussi sur les voitures en CAN 29 bits** (avant : seulement en 11 bits).
- **Numéros de série :** environ 135 codes constructeurs ajoutés (nouvelles marques chinoises et électriques, usines récentes : Renault Ampere `VYS`, Tesla Berlin `XP7`, Leapmotor, Xiaomi, Li Auto, NIO, Lucid, Ineos…). Pays corrigés : plage `H` = Chine, `VX` à `V2` = France.

## Fiabilité

- **Une lecture ratée n'est jamais « aucun défaut ».** Pour chaque liste de défauts, Voyant fait la différence entre une vraie réponse vide (`NO DATA`, `43 00`) et une absence de réponse (délai dépassé, `CAN ERROR`, liaison coupée…). Dans le second cas, il relit une fois, puis note la liste comme « non lue ». Le verdict devient alors « Lecture incomplète », jamais « Tout va bien ». L'état « Prêt pour le CT » et la comparaison avec le diagnostic précédent ne s'appuient pas sur un résultat incomplet.
- **Cohérence :** si la voiture annonce N défauts (01 01) mais en donne une liste vide, la liste est relue avant de conclure.
- **Coupure Bluetooth pendant un diagnostic :** la lecture s'arrête net avec un message clair, au lieu d'afficher un rapport auquel il manquerait des défauts.
- **Écriture d'un réglage sans réponse du calculateur :** le réglage est relu pour savoir s'il a changé, au lieu de dire à tort « rien n'a été modifié ». Un vrai refus reste signalé comme tel. La valeur d'origine est gardée avant toute écriture : si la mémoire est pleine, rien n'est envoyé.
- **Mémoire du téléphone pleine :** la connexion et le diagnostic continuent, et Voyant prévient une fois. Le Garage affiche l'erreur au lieu de perdre la modification sans rien dire.
- **Réseau faible** (une barre, sous-sol) : au bout de 3,5 s, l'appli s'ouvre avec la copie gardée sur le téléphone.
- **Erreurs imprévues :** elles sont notées dans le journal, que l'on peut partager depuis Garage > Dépannage.

## Fichiers
- `public/js/obd.js` : Bluetooth, file de commandes ELM327, découpage des trames CAN, services OBD.
- `public/js/demo.js` : Clio 4 simulée (moteur, boîtier T4, compteur) pour le mode démo et les tests.
- `public/js/valise.js` : onglet Valise (calculateurs, valeurs OBDb, tests d'actionneurs, états T4 et BCM95, tableau de bord).
- `public/js/kline.js` : calculateurs en ligne K (initialisation rapide ou à 5 bauds, lecture seule).
- `public/js/essai.js` : essai complet (toutes les lectures enchaînées) et son rapport.
- `public/js/occasion.js` : analyse du contrôle avant achat.
- `public/js/direct.js` : enregistrement des valeurs en direct, fichier CSV, courbes en SVG.
- `public/js/j1939.js` : poids lourds (SAE J1939) : décodage des défauts, noms en français, compteurs.
- `public/js/app.js` : interface.
- `public/sw.js` : réseau d'abord, cache en secours.

## Tester
- `npm test` : toute la chaîne sur la voiture simulée (diagnostic, options, effacement).
- `npm run dev` : ouvre http://127.0.0.1:8765, puis « Essayer sans voiture (démo) ».
- iPhone : Safari n'a pas le Bluetooth web. Il y a deux solutions :
  - l'appli **Bluefy** ;
  - l'appli iPhone de `ios/` (voir `ios/LISEZMOI.md`), qui a besoin de Xcode pour l'installation.

## Publier
GitHub Pages : https://theotrocellier-hub.github.io/voyant/
- `npm run publier` lance `npm test`, envoie `main`, puis publie le dossier `public` sur la branche `gh-pages`, celle que sert GitHub Pages. Si un test échoue, rien n'est publié.
- Pas de fonction serveur.
- L'ancienne adresse voyant-diagnostic.netlify.app renvoie vers la nouvelle.

## Données constructeur (mise à jour)
`scripts/donnees/` : `telecharger-obdb.sh` télécharge tous les dépôts OBDb, `construire-obdb.py` et `construire-carrosserie.py` (repris d'OBD iCar Pro) préparent `public/data/obdb/` et `public/data/calculateurs.json`. Les noms de mesures sont traduits en français : liste intégrée, puis `traductions.json` (1 898 gabarits : noms Renault, puis les plus vus des autres marques et de Peugeot, Citroën, DS, Opel, Dacia ; « # » = un nombre recopié dans l'ordre). Le 12 décembre 2026, 57 % des noms hors Renault sont en français (19 % avant), 80 % pour Peugeot, Citroën, DS, Opel et Dacia (60 % avant). `calculateurs.json` n'a pas été refait ce jour-là : la liste des calculateurs ne dépend pas des noms. Le mode d'emploi est en tête de `construire-obdb.py`. Dernière mise à jour : 9 décembre 2026 (643 modèles avec données, 85 marques).

## Licences des données
- `data/calculateurs.json` et `data/obdb/` : OBDb (github.com/OBDb), licence CC BY-SA 4.0. Noms traduits en français par Voyant.
- `data/codes-en.json` et `data/marques/` : Wal33D/dtc-database, licence MIT.

Détails dans `public/data/LICENCES.md`.
