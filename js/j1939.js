// Poids lourds, bus, cars, engins agricoles et de chantier : norme SAE J1939 (CAN 29 bits, 250 ou 500 kbit/s).
// Lecture seule, avec les commandes de la notice ELM327 (protocole A = J1939 250 kbit/s ; B avec AT PB 42 01 = 500 kbit/s) :
// une question est un numéro de groupe (PGN) envoyé tel qu'il s'écrit (format ELM « JE », par défaut), à tous les calculateurs.
//   DM1 (00 FE CA) : défauts actifs et état des voyants ; DM2 (00 FE CB) : défauts passés ;
//   VIN (00 FE EC), heures moteur (00 FE E5), distance totale (00 FE C1 ou 00 FE E0), température moteur (00 FE EE).
// En-têtes affichés en 4 octets (AT H1, AT JHF0) : « 18 FE CA 00 … » = priorité, PGN, adresse de celui qui répond.
// Code défaut J1939 : SPN (ce qui est en défaut) + FMI (le type de panne), 4 octets par défaut (SAE J1939-73, méthode 4).

const h2 = n => n.toString(16).toUpperCase().padStart(2, '0');

// Adresses préférées des calculateurs (SAE J1939, tableau des adresses) : nom en français
export const ADRESSES = {
  0x00: 'Moteur', 0x01: 'Moteur n° 2', 0x02: 'Turbo', 0x03: 'Boîte de vitesses', 0x04: 'Boîte de vitesses n° 2', 0x05: 'Levier de vitesses',
  0x07: 'Prise de force', 0x08: 'Essieu directeur', 0x09: 'Pont moteur', 0x0B: 'Freins (ABS / EBS)', 0x0C: 'Freins essieu avant',
  0x0D: 'Freins pont arrière', 0x0F: 'Ralentisseur moteur', 0x10: 'Ralentisseur de transmission', 0x11: 'Régulateur de vitesse',
  0x12: 'Alimentation en carburant', 0x13: 'Direction', 0x14: 'Suspension avant', 0x15: 'Suspension arrière', 0x17: 'Tableau de bord',
  0x18: 'Chronotachygraphe', 0x19: 'Climatisation', 0x1A: 'Alternateur et charge', 0x1D: 'Antivol', 0x1E: 'Réseau électrique',
  0x1F: 'Démarreur', 0x20: 'Liaison remorque', 0x21: 'Boîtier de carrosserie', 0x24: 'Prise de force avant', 0x25: 'Passerelle de diagnostic',
  0x27: 'Ordinateur de bord', 0x28: 'Afficheur de cabine', 0x29: 'Frein sur échappement', 0x2A: 'Régulateur de distance', 0x2D: 'Frein d\'endurance',
  0x2F: 'Suspension pneumatique', 0x30: 'Circuit d\'air comprimé', 0x31: 'Cabine', 0x33: 'Pression des pneus', 0x37: 'Commandes d\'éclairage',
  0x3D: 'Dépollution (échappement)', 0x3E: 'Contrôle de stabilité', 0x3F: 'Capteur d\'huile', 0x44: 'Chauffage auxiliaire', 0x47: 'Châssis',
  0x49: 'Chargeur de batterie de traction', 0x4E: 'Ventilateur moteur', 0x50: 'Frein de parking', 0x51: 'Dépollution (entrée)', 0x52: 'Dépollution (sortie)',
  0x53: 'Airbag', 0x55: 'Filtre à particules', 0x5A: 'Gestion du groupe motopropulseur', 0x5C: 'Climatisation n° 2', 0xEE: 'Chronotachygraphe',
};
export const nomAdresse = sa => ADRESSES[sa] || 'Calculateur ' + h2(sa);

// Type de panne (FMI, SAE J1939-73)
export const FMI = ['valeur trop haute (grave)', 'valeur trop basse (grave)', 'valeur incohérente ou intermittente', 'tension trop haute ou court-circuit au plus',
  'tension trop basse ou court-circuit à la masse', 'courant trop faible ou circuit ouvert', 'courant trop fort ou court-circuit à la masse',
  'réponse mécanique incorrecte', 'fréquence ou durée d\'impulsion anormale', 'mise à jour anormale (signal absent)', 'variation anormalement rapide',
  'cause indéterminée', 'calculateur ou composant défectueux', 'hors calibration', 'instruction spéciale', 'valeur un peu trop haute',
  'valeur trop haute (modéré)', 'valeur un peu trop basse', 'valeur trop basse (modéré)', 'donnée reçue erronée', 'donnée qui dérive vers le haut',
  'donnée qui dérive vers le bas', '', '', '', '', '', '', '', '', '', 'condition présente'];

// SPN les plus courants (SAE J1939-71) : nom, domaine, gravité de base (1 à 3)
const SPN = {
  27: ['Position de la vanne EGR', 'Dépollution', 2], 51: ['Position du papillon', 'Moteur', 2], 84: ['Vitesse du véhicule', 'Châssis', 2],
  91: ['Pédale d\'accélérateur', 'Moteur', 2], 94: ['Pression d\'alimentation en carburant', 'Carburant', 2], 96: ['Niveau de carburant', 'Carburant', 1],
  97: ['Eau dans le gazole', 'Carburant', 2], 98: ['Niveau d\'huile moteur', 'Moteur', 2], 100: ['Pression d\'huile moteur', 'Moteur', 3],
  101: ['Pression du carter', 'Moteur', 2], 102: ['Pression de suralimentation', 'Moteur', 2], 105: ['Température d\'air d\'admission', 'Moteur', 2],
  107: ['Colmatage du filtre à air', 'Moteur', 1], 108: ['Pression atmosphérique', 'Moteur', 1], 110: ['Température du liquide de refroidissement', 'Moteur', 3],
  111: ['Niveau du liquide de refroidissement', 'Moteur', 3], 117: ['Pression d\'air de freinage (circuit 1)', 'Freins', 3], 118: ['Pression d\'air de freinage (circuit 2)', 'Freins', 3],
  157: ['Pression de la rampe d\'injection', 'Carburant', 3], 158: ['Tension après contact', 'Électricité', 2], 164: ['Pression de commande des injecteurs', 'Carburant', 3],
  167: ['Tension de charge (alternateur)', 'Électricité', 2], 168: ['Tension de la batterie', 'Électricité', 2], 171: ['Température extérieure', 'Capteurs', 1],
  173: ['Température des gaz d\'échappement', 'Dépollution', 2], 174: ['Température du carburant', 'Carburant', 1], 175: ['Température de l\'huile moteur', 'Moteur', 2],
  177: ['Température de l\'huile de boîte', 'Boîte de vitesses', 2], 188: ['Régime de ralenti', 'Moteur', 1], 190: ['Régime moteur', 'Moteur', 2],
  412: ['Température des gaz EGR', 'Dépollution', 2], 513: ['Couple moteur réel', 'Moteur', 2], 520: ['Ralentisseur', 'Freins', 2],
  523: ['Rapport engagé', 'Boîte de vitesses', 2], 558: ['Contact pédale d\'accélérateur au repos', 'Moteur', 2], 563: ['ABS actif', 'Freins', 2],
  597: ['Contact de frein', 'Freins', 2], 598: ['Contact d\'embrayage', 'Boîte de vitesses', 1], 629: ['Calculateur', 'Électronique', 2],
  630: ['Mémoire de calibration', 'Électronique', 2], 636: ['Capteur de position vilebrequin', 'Moteur', 3], 637: ['Calage vilebrequin / arbre à cames', 'Moteur', 3],
  639: ['Réseau de communication J1939', 'Électronique', 2], 641: ['Commande du turbo à géométrie variable', 'Moteur', 2],
  651: ['Injecteur cylindre 1', 'Carburant', 3], 652: ['Injecteur cylindre 2', 'Carburant', 3], 653: ['Injecteur cylindre 3', 'Carburant', 3],
  654: ['Injecteur cylindre 4', 'Carburant', 3], 655: ['Injecteur cylindre 5', 'Carburant', 3], 656: ['Injecteur cylindre 6', 'Carburant', 3],
  677: ['Relais du démarreur', 'Électricité', 2], 723: ['Capteur de régime arbre à cames', 'Moteur', 3], 729: ['Préchauffage de l\'air d\'admission', 'Moteur', 1],
  789: ['Capteur de roue avant gauche', 'Freins', 2], 790: ['Capteur de roue avant droite', 'Freins', 2], 791: ['Capteur de roue arrière gauche', 'Freins', 2],
  792: ['Capteur de roue arrière droite', 'Freins', 2], 1081: ['Voyant de préchauffage', 'Moteur', 1], 1127: ['Pression de suralimentation (turbo 1)', 'Moteur', 2],
  1136: ['Température du calculateur', 'Électronique', 1], 1172: ['Température d\'entrée du compresseur', 'Moteur', 1], 1176: ['Pression d\'entrée du turbo', 'Moteur', 1],
  1189: ['Position de la soupape de décharge', 'Moteur', 2], 1209: ['Pression des gaz d\'échappement', 'Dépollution', 2], 1231: ['Réseau de communication n° 2', 'Électronique', 2],
  1235: ['Réseau de communication n° 3', 'Électronique', 2], 1239: ['Fuite de carburant', 'Carburant', 3], 1322: ['Ratés d\'allumage (plusieurs cylindres)', 'Moteur', 3],
  1323: ['Ratés cylindre 1', 'Moteur', 3], 1324: ['Ratés cylindre 2', 'Moteur', 3], 1325: ['Ratés cylindre 3', 'Moteur', 3], 1326: ['Ratés cylindre 4', 'Moteur', 3],
  1327: ['Ratés cylindre 5', 'Moteur', 3], 1328: ['Ratés cylindre 6', 'Moteur', 3], 1569: ['Limitation de puissance du moteur', 'Moteur', 2],
  1659: ['Débit du liquide de refroidissement', 'Moteur', 2], 1761: ['Niveau d\'AdBlue', 'Dépollution', 2], 2629: ['Température de sortie du turbo', 'Moteur', 2],
  2659: ['Débit de la vanne EGR', 'Dépollution', 2], 2791: ['Commande de la vanne EGR', 'Dépollution', 2], 2795: ['Position du turbo à géométrie variable', 'Moteur', 2],
  3031: ['Température de l\'AdBlue', 'Dépollution', 2], 3216: ['Capteur NOx avant catalyseur', 'Dépollution', 2], 3226: ['Capteur NOx après catalyseur', 'Dépollution', 2],
  3242: ['Température d\'entrée du filtre à particules', 'Dépollution', 2], 3246: ['Température de sortie du filtre à particules', 'Dépollution', 2],
  3251: ['Pression différentielle du filtre à particules', 'Dépollution', 2], 3361: ['Dosage de l\'AdBlue', 'Dépollution', 2], 3364: ['Qualité de l\'AdBlue', 'Dépollution', 2],
  3464: ['Commande du papillon', 'Moteur', 2], 3480: ['Pression du carburant de régénération', 'Dépollution', 2], 3509: ['Alimentation des capteurs n° 1', 'Électronique', 2],
  3510: ['Alimentation des capteurs n° 2', 'Électronique', 2], 3511: ['Alimentation des capteurs n° 3', 'Électronique', 2], 3597: ['Alimentation du calculateur', 'Électricité', 2],
  3700: ['Régénération du filtre à particules', 'Dépollution', 1], 3719: ['Encrassement du filtre à particules', 'Dépollution', 2], 3936: ['Filtre à particules', 'Dépollution', 2],
  4334: ['Pression de dosage de l\'AdBlue', 'Dépollution', 2], 4364: ['Efficacité du catalyseur SCR (NOx)', 'Dépollution', 2], 4376: ['Vanne de retour de l\'AdBlue', 'Dépollution', 2],
  4765: ['Température d\'entrée du catalyseur d\'oxydation', 'Dépollution', 2], 4766: ['Température de sortie du catalyseur d\'oxydation', 'Dépollution', 2],
  5246: ['Bridage du moteur pour défaut AdBlue (SCR)', 'Dépollution', 3], 5394: ['Vanne de dosage de l\'AdBlue', 'Dépollution', 2],
  5491: ['Chauffage de l\'AdBlue', 'Dépollution', 2], 520192: ['Code propre au constructeur', 'Constructeur', 1],
};

const CONSEIL = {
  3: 'Défaut grave : arrête-toi dès que possible sans danger, puis fais réparer avant de repartir (risque de casse ou de panne sur la route).',
  2: 'À faire vérifier bientôt par un atelier poids lourds : le moteur peut passer en puissance réduite.',
  1: 'Sans urgence : à signaler au prochain entretien.',
};

// fiche d'un défaut J1939, au même format que les fiches des codes OBD
export function ficheJ1939(spn, fmi){
  const s = SPN[spn] || (spn >= 520192 ? SPN[520192] : null);
  const type = FMI[fmi] || '';
  const g = s ? s[2] : 1;
  return {
    code: `SPN ${spn} FMI ${fmi}`, titre: s ? s[0] : `Paramètre n° ${spn}`, gravite: g, domaine: s ? s[1] : 'Poids lourd', en: '', connu: !!s,
    causes: [], conseil: CONSEIL[g],
    explication: (s ? `${s[0]} : ` : `Paramètre n° ${spn} (SPN) : `) + (type ? type + '.' : 'type de panne ' + fmi + '.')
      + (s ? '' : ' Ce numéro n\'est pas dans la liste de Voyant : la notice du constructeur ou un atelier poids lourds le traduit.'),
  };
}

// réponse brute (en-têtes sur 4 octets, espaces) → messages { sa, pgn, octets }, transferts en plusieurs trames réassemblés
export function lireJ1939(brut){
  const sortie = [], morceaux = new Map();
  for (const l of brut.split(/[\r\n]+/)){
    const t = l.trim().toUpperCase().split(/\s+/);
    if (t.length < 5 || !t.every(x => /^[0-9A-F]{2}$/.test(x))) continue; // « 012 » (longueur), NO DATA, SEARCHING…
    const o = t.map(x => parseInt(x, 16)), pf = o[1], ps = o[2], sa = o[3], d = o.slice(4);
    if (pf === 0xEB){ // TP.DT : n° de trame puis 7 octets
      const m = morceaux.get(sa) || morceaux.set(sa, []).get(sa); m.push(d); continue;
    }
    if (pf === 0xEC) continue; // TP.CM (annonce d'un transfert)
    const pgn = (o[0] & 1) << 16 | pf << 8 | (pf >= 0xF0 ? ps : 0);
    sortie.push({ sa, pgn, octets: d });
  }
  for (const [sa, l] of morceaux) sortie.push({ sa, pgn: null, octets: l.sort((a, b) => a[0] - b[0]).flatMap(x => x.slice(1)) });
  return sortie;
}

// DM1 / DM2 → { lampes, codes: [{ spn, fmi, n }] } ; octets de remplissage (FF) et « aucun défaut » (00 00 00 00) ignorés
export function decoderDm(o){
  if (!o || o.length < 2) return null;
  const lampe = (b, sh) => ((b >> sh) & 3) === 1;
  const lampes = { mil: lampe(o[0], 6), stop: lampe(o[0], 4), alerte: lampe(o[0], 2), protection: lampe(o[0], 0) };
  const codes = [];
  for (let j = 2; j + 3 < o.length; j += 4){
    const [a, b, c, d] = o.slice(j, j + 4);
    if (a === 0xFF && b === 0xFF && c === 0xFF) continue;
    const spn = a | b << 8 | (c & 0xE0) << 11, fmi = c & 0x1F;
    if (!spn && !fmi) continue;
    if (spn === 0x7FFFF) continue;
    codes.push({ spn, fmi, n: d & 0x7F });
  }
  return { lampes, codes };
}

// valeur d'un groupe diffusé ou demandé (octets en ordre « petit-boutiste »), null si « non disponible » (FF…)
const entier = (o, i, n) => { let v = 0; for (let k = n - 1; k >= 0; k--) v = v * 256 + o[i + k]; return o.slice(i, i + n).every(x => x === 0xFF) || o.length < i + n ? null : v; };
export const COMPTEURS = [
  { pgn: '00FEE5', nom: 'Heures de fonctionnement du moteur', u: 'h', f: o => { const v = entier(o, 0, 4); return v == null ? null : v * 0.05; } },
  { pgn: '00FEC1', nom: 'Distance totale', u: 'km', f: o => { const v = entier(o, 0, 4); return v == null ? null : v * 5 / 1000; } },
  { pgn: '00FEE0', nom: 'Distance totale', u: 'km', f: o => { const v = entier(o, 4, 4); return v == null ? null : v * 0.125; } },
  { pgn: '00FEEE', nom: 'Température du moteur', u: '°C', f: o => o[0] === 0xFF || !o.length ? null : o[0] - 40 },
  { pgn: '00FE56', nom: 'Niveau d\'AdBlue', u: '%', f: o => o[0] === 0xFF || !o.length ? null : o[0] * 0.4 },
];
