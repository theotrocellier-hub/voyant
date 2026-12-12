// Fiches en français des codes défaut : titre, gravité, explication simple, causes probables et conseil.
// Gravité : 1 = pas urgent, 2 = à faire réparer bientôt, 3 = urgent (limiter la conduite).
// Les codes sans fiche gardent la description d'origine (base Wal33D/dtc-database, anglais, licence MIT).

export const GRAVITES = {
  1: { nom: 'Pas urgent', classe: 'g1' },
  2: { nom: 'À faire réparer bientôt', classe: 'g2' },
  3: { nom: 'Urgent', classe: 'g3' },
};

const F = {};
const plage = (lettre, de, a) => Array.from({ length: a - de + 1 }, (_, i) => lettre + String(de + i).padStart(4, '0'));
const pour = (codes, fiche) => codes.forEach((c, i) => { F[c] = typeof fiche === 'function' ? fiche(c, i) : fiche; });
const RANGEE = "La « rangée 1 » est le côté du moteur où se trouve le cylindre n° 1 ; un 4 cylindres en ligne n'a qu'une rangée.";

// ---------- ratés d'allumage ----------
const RATES_CONSEIL = "Roule doucement et évite les fortes accélérations. Si le voyant moteur clignote, arrête-toi dès que possible : l'essence mal brûlée peut détruire le catalyseur. Fais vérifier l'allumage rapidement.";
F.P0300 = { t: 'Ratés d\'allumage sur plusieurs cylindres', g: 3,
  e: 'Le calculateur détecte que le mélange brûle mal, de façon aléatoire. Le moteur peut trembler et manquer de puissance.',
  c: ['Bougies usées ou encrassées', 'Bobines d\'allumage fatiguées', 'Prise d\'air ou mélange trop pauvre', 'Injecteurs encrassés', 'Carburant de mauvaise qualité'],
  k: RATES_CONSEIL };
pour(plage('P', 301, 312), c => {
  const n = +c.slice(3);
  return { t: `Ratés d'allumage – cylindre ${n}`, g: 3,
    e: `Le cylindre n° ${n} brûle mal son mélange. Le moteur tremble souvent au ralenti et manque de puissance.`,
    c: [`Bougie du cylindre ${n} (moteur essence)`, `Bobine du cylindre ${n} : échange-la avec celle d'un autre cylindre, si le défaut change de cylindre c'est elle`,
      `Injecteur du cylindre ${n}`, 'Compression faible (soupape, segments, joint de culasse)'],
    k: RATES_CONSEIL };
});
pour(plage('P', 351, 362), c => {
  const n = +c.slice(3) - 350;
  return { t: `Bobine d'allumage du cylindre ${n} – circuit électrique`, g: 3,
    e: `Le calculateur ne parvient pas à commander correctement la bobine du cylindre n° ${n} : ce cylindre risque de ne plus brûler son mélange.`,
    c: [`Bobine du cylindre ${n}`, 'Connecteur de la bobine débranché ou oxydé', 'Câblage abîmé'], k: RATES_CONSEIL };
});
F.P0350 = { t: 'Bobines d\'allumage – circuit électrique', g: 3, e: 'Défaut de commande d\'une ou plusieurs bobines d\'allumage.',
  c: ['Bobine défaillante', 'Connecteurs', 'Câblage ou fusible'], k: RATES_CONSEIL };

// ---------- mélange air / carburant ----------
const pauvre = r => ({ t: `Mélange trop pauvre (rangée ${r})`, g: 2,
  e: 'Le moteur reçoit trop d\'air par rapport au carburant. Le calculateur corrige au maximum mais n\'y arrive plus. ' + RANGEE,
  c: ['Prise d\'air après le débitmètre (durite fendue, joint d\'admission)', 'Débitmètre d\'air encrassé ou défaillant',
    'Pression d\'essence trop faible (pompe, filtre)', 'Injecteurs encrassés', 'Fuite à l\'échappement avant la sonde lambda'],
  k: 'Pas de danger immédiat, mais le moteur peut mal tourner et consommer plus. Cherche d\'abord une prise d\'air (sifflement moteur tournant), puis nettoie le débitmètre.' });
const riche = r => ({ t: `Mélange trop riche (rangée ${r})`, g: 2,
  e: 'Le moteur reçoit trop de carburant par rapport à l\'air. ' + RANGEE,
  c: ['Injecteur qui fuit', 'Débitmètre d\'air défaillant', 'Pression d\'essence trop forte (régulateur)', 'Capteur de température moteur', 'Filtre à air très encrassé'],
  k: 'La consommation augmente et le catalyseur peut s\'abîmer à la longue. À faire contrôler bientôt.' });
F.P0171 = pauvre(1); F.P0174 = pauvre(2); F.P0172 = riche(1); F.P0175 = riche(2);
F.P2187 = { ...pauvre(1), t: 'Mélange trop pauvre au ralenti (rangée 1)', k: 'Typique d\'une prise d\'air, plus sensible au ralenti. Contrôle les durites et le recyclage des vapeurs d\'huile.' };
F.P2189 = { ...pauvre(2), t: 'Mélange trop pauvre au ralenti (rangée 2)', k: F.P2187.k };
F.P2188 = { ...riche(1), t: 'Mélange trop riche au ralenti (rangée 1)' };
F.P2190 = { ...riche(2), t: 'Mélange trop riche au ralenti (rangée 2)' };

// ---------- catalyseur et sondes lambda ----------
const cata = r => ({ t: `Catalyseur moins efficace que prévu (rangée ${r})`, g: 1,
  e: 'La sonde lambda placée après le catalyseur montre qu\'il ne nettoie plus assez les gaz d\'échappement.',
  c: ['Catalyseur usé ou endommagé (souvent après des ratés d\'allumage)', 'Sonde lambda aval défaillante', 'Fuite à l\'échappement', 'Moteur qui consomme de l\'huile'],
  k: 'Pas dangereux pour rouler, mais la voiture pollue plus et peut être refusée au contrôle technique. Vérifie les sondes et l\'échappement avant de changer le catalyseur, qui coûte cher.' });
F.P0420 = cata(1); F.P0430 = cata(2);
const SONDE_TYPES = ['circuit défaillant', 'tension trop basse', 'tension trop haute', 'réponse trop lente', 'aucune activité', 'chauffage de la sonde défaillant'];
[[130, 1, 1], [136, 1, 2], [142, 1, 3], [150, 2, 1], [156, 2, 2], [162, 2, 3]].forEach(([de, r, s]) => {
  pour(plage('P', de, de + 5), (c, i) => ({
    t: `Sonde lambda ${s === 1 ? 'amont' : s === 2 ? 'aval' : 'n° 3'} (rangée ${r}) – ${SONDE_TYPES[i]}`, g: 1,
    e: s === 1 ? 'La sonde lambda amont, avant le catalyseur, mesure l\'oxygène des gaz d\'échappement pour régler le mélange.'
      : 'La sonde lambda aval, après le catalyseur, sert à surveiller son efficacité.',
    c: i === 5 ? ['Résistance de chauffage de la sonde coupée (sonde à remplacer)', 'Fusible du chauffage', 'Connecteur ou câblage']
      : ['Sonde lambda usée', 'Connecteur ou câblage abîmé près de l\'échappement', 'Fuite à l\'échappement près de la sonde', 'Mélange réellement trop pauvre ou trop riche'],
    k: s === 1 ? 'Pas urgent, mais une sonde amont défaillante peut faire consommer plus. À remplacer à l\'occasion.'
      : 'Pas urgent : la conduite n\'est pas affectée, mais le contrôle antipollution peut échouer.' }));
});
const sondeBloquee = (t, s) => ({ t, g: 1, e: `Le signal de la sonde lambda ${s} reste bloqué alors que le mélange devrait le faire varier.`,
  c: ['Sonde lambda usée', 'Prise d\'air ou fuite à l\'échappement', 'Câblage de la sonde'], k: 'Pas urgent. À faire contrôler à l\'occasion.' });
F.P2195 = sondeBloquee('Sonde lambda amont (rangée 1) bloquée sur « pauvre »', 'amont');
F.P2196 = sondeBloquee('Sonde lambda amont (rangée 1) bloquée sur « riche »', 'amont');
F.P2270 = sondeBloquee('Sonde lambda aval (rangée 1) bloquée sur « pauvre »', 'aval');
F.P2271 = sondeBloquee('Sonde lambda aval (rangée 1) bloquée sur « riche »', 'aval');

// ---------- distribution et calage variable ----------
const VVT = { 10: ['admission', 1, 'circuit de commande'], 11: ['admission', 1, 'trop avancé'], 12: ['admission', 1, 'trop retardé'],
  13: ['échappement', 1, 'circuit de commande'], 14: ['échappement', 1, 'trop avancé'], 15: ['échappement', 1, 'trop retardé'],
  20: ['admission', 2, 'circuit de commande'], 21: ['admission', 2, 'trop avancé'], 22: ['admission', 2, 'trop retardé'],
  23: ['échappement', 2, 'circuit de commande'], 24: ['échappement', 2, 'trop avancé'], 25: ['échappement', 2, 'trop retardé'] };
for (const [n, [cote, r, pb]] of Object.entries(VVT)) F['P' + String(n).padStart(4, '0')] = {
  t: `Calage variable de l'arbre à cames d'${cote} (rangée ${r}) – ${pb}`, g: 2,
  e: 'Le décalage variable de l\'arbre à cames (VVT) ne suit pas ce que demande le calculateur.',
  c: ['Niveau ou qualité de l\'huile moteur (vidange en retard)', 'Électrovanne de calage variable encrassée ou défaillante', 'Chaîne ou courroie de distribution détendue', 'Câblage de l\'électrovanne'],
  k: 'Vérifie tout de suite le niveau d\'huile. À faire contrôler rapidement : une distribution détendue peut finir par casser.' };
pour(plage('P', 16, 19), (c, i) => ({ t: `Vilebrequin et arbre à cames désynchronisés (rangée ${i < 2 ? 1 : 2})`, g: 3,
  e: 'Les positions du vilebrequin et de l\'arbre à cames ne correspondent plus. C\'est souvent le signe d\'une chaîne ou d\'une courroie de distribution qui a pris du jeu ou sauté une dent.',
  c: ['Chaîne de distribution allongée ou tendeur fatigué', 'Courroie de distribution qui a sauté une dent', 'Capteur de vilebrequin ou d\'arbre à cames', 'Cible du capteur abîmée'],
  k: 'Limite la conduite et fais contrôler la distribution au plus vite : une casse peut détruire le moteur.' }));

// ---------- capteurs du moteur ----------
const capteur = (nom, g, e, c, k) => (code, i) => ({ t: `${nom} – ${['circuit défaillant', 'mesure incohérente', 'signal trop bas', 'signal trop haut', 'signal intermittent'][i] || 'défaut'}`, g, e, c, k });
pour(plage('P', 100, 104), capteur('Débitmètre d\'air', 2, 'Le débitmètre mesure l\'air aspiré par le moteur pour doser le carburant.',
  ['Débitmètre encrassé (un nettoyant spécial débitmètre suffit parfois)', 'Prise d\'air entre le débitmètre et le moteur', 'Filtre à air très sale', 'Connecteur ou câblage', 'Débitmètre défaillant'],
  'Le moteur passe souvent en mode dégradé (moins de puissance). Contrôle le filtre à air et les durites, puis le débitmètre.'));
pour(plage('P', 105, 109), capteur('Capteur de pression d\'admission', 2, 'Ce capteur mesure la dépression dans le collecteur d\'admission pour calculer la charge du moteur.',
  ['Petite durite du capteur fendue ou débranchée', 'Capteur encrassé', 'Câblage', 'Capteur défaillant'], 'Le moteur peut mal tourner ou passer en mode dégradé. À faire contrôler bientôt.'));
pour(plage('P', 110, 114), capteur('Capteur de température d\'air admis', 1, 'Ce capteur indique la température de l\'air aspiré, pour affiner le dosage du carburant.',
  ['Capteur défaillant (souvent intégré au débitmètre)', 'Connecteur ou câblage'], 'Pas urgent : le calculateur utilise une valeur de secours.'));
pour(plage('P', 115, 119), capteur('Capteur de température du moteur', 2, 'Ce capteur informe le calculateur, et souvent le ventilateur, de la température du moteur.',
  ['Capteur défaillant (pièce peu chère)', 'Connecteur oxydé ou câblage', 'Niveau de liquide de refroidissement trop bas'],
  'Surveille la température : si le ventilateur ne se déclenche plus, le moteur peut chauffer. Vérifie aussi le niveau de liquide de refroidissement.'));
const PAPILLON = ['Boîtier papillon encrassé ou défaillant', 'Capteur de position', 'Connecteur ou câblage', 'Capteur de pédale d\'accélérateur'];
const PAPILLON_K = 'Le moteur passe souvent en mode dégradé (puissance limitée, régime bloqué). À faire réparer bientôt.';
pour(plage('P', 120, 124), capteur('Capteur de position du papillon', 2, 'Ce capteur indique de combien le papillon d\'admission est ouvert.', PAPILLON, PAPILLON_K));
pour(plage('P', 220, 224), capteur('Capteur de position du papillon n° 2', 2, 'Second capteur de position du papillon, qui sert de contrôle au premier.', PAPILLON, PAPILLON_K));
pour(plage('P', 2135, 2138), { t: 'Capteurs de papillon ou de pédale en désaccord', g: 2, e: 'Les deux capteurs qui se contrôlent mutuellement ne donnent pas la même position.', c: PAPILLON, k: PAPILLON_K });
F.P0128 = { t: 'Moteur trop lent à chauffer (thermostat)', g: 1,
  e: 'Le moteur n\'atteint pas sa température normale assez vite.',
  c: ['Thermostat bloqué ouvert', 'Capteur de température du moteur', 'Ventilateur qui tourne en permanence'],
  k: 'Pas grave, mais le moteur consomme plus et le chauffage chauffe mal. Le thermostat est une pièce peu chère.' };
pour(plage('P', 325, 334), { t: 'Capteur de cliquetis – défaut', g: 1, e: 'Ce capteur détecte les cognements du moteur pour ajuster l\'avance à l\'allumage.',
  c: ['Capteur desserré ou défaillant', 'Connecteur ou câblage'], k: 'Pas urgent : le calculateur réduit l\'avance par sécurité, le moteur peut perdre un peu de puissance.' });
pour(plage('P', 335, 339), { t: 'Capteur de position du vilebrequin – défaut', g: 3,
  e: 'Sans ce capteur, le calculateur ne sait plus quand injecter et allumer : le moteur peut caler ou ne plus démarrer.',
  c: ['Capteur défaillant', 'Connecteur ou câblage (souvent près de la boîte)', 'Cible du volant moteur abîmée'],
  k: 'Évite les longs trajets : la voiture risque de s\'arrêter en roulant. À faire réparer rapidement.' });
pour(plage('P', 340, 349), { t: 'Capteur d\'arbre à cames – défaut', g: 2, e: 'Ce capteur indique au calculateur la position de l\'arbre à cames.',
  c: ['Capteur défaillant', 'Connecteur ou câblage', 'Distribution décalée'], k: 'Démarrages plus longs et mode dégradé possibles. À faire contrôler bientôt.' });

// ---------- alimentation, injection, suralimentation ----------
F.P0087 = { t: 'Pression de carburant trop basse', g: 3, e: 'La pression dans la rampe d\'injection n\'atteint pas la valeur demandée.',
  c: ['Filtre à carburant colmaté', 'Pompe de gavage ou pompe haute pression', 'Régulateur de pression', 'Prise d\'air dans le circuit (diesel)', 'Réservoir presque vide'],
  k: 'Risque de calage et de perte de puissance. Vérifie d\'abord le niveau de carburant et l\'âge du filtre.' };
F.P0088 = { t: 'Pression de carburant trop haute', g: 2, e: 'La pression dans la rampe d\'injection dépasse la valeur demandée.',
  c: ['Régulateur ou limiteur de pression', 'Capteur de pression de rampe', 'Câblage'], k: 'À faire contrôler bientôt.' };
F.P0089 = { t: 'Régulateur de pression de carburant – fonctionnement anormal', g: 2, e: 'Le régulateur ne maintient pas la pression demandée.',
  c: ['Régulateur de pression', 'Pompe haute pression', 'Filtre à carburant'], k: 'À faire contrôler bientôt.' };
pour(plage('P', 190, 194), capteur('Capteur de pression de rampe', 2, 'Ce capteur mesure la pression du carburant dans la rampe d\'injection.',
  ['Capteur défaillant', 'Connecteur ou câblage'], 'Mode dégradé possible. À faire contrôler bientôt.'));
F.P0200 = { t: 'Injecteurs – circuit de commande', g: 3, e: 'Défaut électrique dans la commande des injecteurs.', c: ['Injecteur défaillant', 'Connecteurs', 'Câblage ou fusible'],
  k: 'Le moteur peut tourner sur moins de cylindres. Fais vérifier rapidement.' };
pour(plage('P', 201, 212), c => {
  const n = +c.slice(3) - 200;
  return { t: `Injecteur du cylindre ${n} – circuit électrique`, g: 3, e: `Le calculateur ne parvient pas à commander correctement l'injecteur du cylindre n° ${n}.`,
    c: [`Connecteur de l'injecteur ${n}`, 'Câblage', 'Injecteur défaillant'], k: 'Ce cylindre peut ne plus être alimenté et le moteur trembler. Fais vérifier rapidement.' };
});
F.P0234 = { t: 'Turbo : pression de suralimentation trop forte', g: 2, e: 'Le turbo souffle plus que ce que demande le calculateur.',
  c: ['Actionneur ou électrovanne de turbo', 'Géométrie variable grippée (diesel)', 'Capteur de pression de suralimentation'],
  k: 'Le moteur passe souvent en mode dégradé pour se protéger. À faire contrôler bientôt.' };
F.P0299 = { t: 'Turbo : pression de suralimentation insuffisante', g: 2, e: 'Le turbo ne souffle pas autant que demandé.',
  c: ['Durite de turbo fendue ou déboîtée', 'Échangeur (intercooler) percé', 'Électrovanne ou actionneur de turbo', 'Vanne EGR bloquée ouverte', 'Turbo usé'],
  k: 'Le moteur passe en mode dégradé. Écoute s\'il y a un sifflement anormal et vérifie les durites de turbo.' };

// ---------- préchauffage (diesel) ----------
const PRECHAUF = { g: 1, e: 'Les bougies de préchauffage aident un moteur diesel à démarrer à froid.',
  c: ['Bougie de préchauffage grillée', 'Boîtier de préchauffage', 'Connecteur ou câblage'], k: 'Démarrages difficiles par temps froid. À réparer avant l\'hiver.' };
pour(plage('P', 380, 384), { t: 'Préchauffage (diesel) – défaut', ...PRECHAUF });
pour(plage('P', 670, 684), { t: 'Préchauffage (diesel) – circuit d\'une bougie ou du boîtier', ...PRECHAUF });

// ---------- antipollution ----------
const EGR_C = ['Vanne EGR encrassée par la calamine (fréquent en diesel)', 'Conduits EGR bouchés', 'Électrovanne ou connecteur', 'Vanne bloquée'];
const EGR_K = 'Souvent dû à l\'encrassement. Des trajets réguliers sur voie rapide aident ; sinon, nettoyage ou remplacement de la vanne.';
const EGR = { 400: 'débit anormal', 401: 'débit insuffisant', 402: 'débit trop fort', 403: 'circuit de commande', 404: 'fonctionnement anormal',
  405: 'capteur de position, signal trop bas', 406: 'capteur de position, signal trop haut', 407: 'capteur, signal trop bas', 408: 'capteur, signal trop haut', 409: 'capteur' };
for (const [n, pb] of Object.entries(EGR)) F['P0' + n] = { t: `Vanne EGR (recirculation des gaz) – ${pb}`, g: 2,
  e: 'La vanne EGR renvoie une partie des gaz d\'échappement dans l\'admission pour réduire la pollution.', c: EGR_C, k: EGR_K };
const EVAP = { g: 1, e: 'Ce circuit récupère les vapeurs d\'essence du réservoir pour les brûler dans le moteur au lieu de les rejeter.',
  c: ['Bouchon de réservoir mal serré ou joint abîmé', 'Électrovanne de purge du canister', 'Tuyau de vapeurs fendu', 'Canister (filtre à charbon)'],
  k: 'Pas urgent : aucun effet sur la conduite. Vérifie d\'abord le bouchon du réservoir.' };
pour(plage('P', 440, 457), { t: 'Récupération des vapeurs d\'essence – défaut', ...EVAP });
F.P0442 = { ...EVAP, t: 'Petite fuite de vapeurs d\'essence' };
F.P0455 = { ...EVAP, t: 'Grosse fuite de vapeurs d\'essence (bouchon de réservoir ?)' };
F.P0456 = { ...EVAP, t: 'Très petite fuite de vapeurs d\'essence' };
F.P0457 = { ...EVAP, t: 'Fuite de vapeurs : bouchon de réservoir mal fermé ou absent' };
const FAP_K = 'Roule 20 à 30 minutes sur voie rapide en gardant un régime soutenu (environ 2 500 à 3 000 tr/min) pour déclencher un nettoyage automatique du filtre. Si le défaut revient, fais nettoyer le filtre à particules.';
const FAP = { g: 2, e: 'Le filtre à particules retient la suie du diesel et la brûle de temps en temps (« régénération »).',
  c: ['Trajets trop courts : le filtre n\'a pas le temps de se nettoyer', 'Filtre colmaté ou plein de cendres', 'Capteur de pression différentielle ou ses petites durites', 'Additif du filtre épuisé (certains modèles)'], k: FAP_K };
F.P2002 = { ...FAP, t: 'Filtre à particules : efficacité insuffisante' };
F.P2003 = { ...FAP, t: 'Filtre à particules (rangée 2) : efficacité insuffisante' };
F.P2463 = { ...FAP, t: 'Filtre à particules : trop de suie' };
F.P2458 = { ...FAP, t: 'Filtre à particules : régénération trop longue' };
F.P2459 = { ...FAP, t: 'Filtre à particules : régénérations trop fréquentes' };
pour(plage('P', 2452, 2455), { ...FAP, t: 'Capteur de pression du filtre à particules – défaut', c: ['Petites durites du capteur fendues ou bouchées', 'Capteur défaillant', 'Câblage'] });

// ---------- refroidissement, vitesse, ralenti, électricité, calculateur ----------
pour(plage('P', 480, 485), { t: 'Ventilateur de refroidissement – défaut de commande', g: 3, e: 'Le calculateur ne parvient pas à commander le ventilateur du radiateur.',
  c: ['Relais ou fusible du ventilateur', 'Moteur du ventilateur', 'Connecteur ou câblage'],
  k: 'Surveille la température moteur de près, surtout dans les bouchons : sans ventilateur, le moteur peut surchauffer.' });
pour(plage('P', 500, 503), { t: 'Capteur de vitesse du véhicule – défaut', g: 2, e: 'Le calculateur ne reçoit pas une vitesse cohérente.',
  c: ['Capteur de vitesse', 'Capteur de roue (ABS)', 'Câblage'], k: 'Le compteur, le régulateur ou les changements de rapport peuvent être perturbés. À faire contrôler bientôt.' });
const RALENTI = { g: 1, c: ['Boîtier papillon encrassé', 'Prise d\'air', 'Moteur ou vanne de ralenti'], k: 'Pas urgent. Un nettoyage du boîtier papillon règle souvent le problème.' };
F.P0505 = { ...RALENTI, t: 'Régulation du ralenti – défaut', e: 'Le moteur ne tient pas le régime de ralenti demandé.' };
F.P0506 = { ...RALENTI, t: 'Ralenti plus bas que prévu', e: 'Le régime de ralenti reste sous la consigne.' };
F.P0507 = { ...RALENTI, t: 'Ralenti plus haut que prévu', e: 'Le régime de ralenti reste au-dessus de la consigne, souvent à cause d\'une prise d\'air.' };
const TENSION_BAS = ['Batterie faible ou en fin de vie', 'Alternateur qui charge mal', 'Cosse de batterie desserrée ou oxydée', 'Courroie d\'accessoires'];
F.P0560 = { t: 'Tension du circuit électrique anormale', g: 2, e: 'La tension de la batterie vue par le calculateur sort de la plage normale.', c: TENSION_BAS, k: 'Fais tester la batterie et la charge : une panne électrique peut immobiliser la voiture.' };
F.P0562 = { ...F.P0560, t: 'Tension du circuit électrique trop basse' };
F.P0563 = { ...F.P0560, t: 'Tension du circuit électrique trop haute', c: ['Régulateur de l\'alternateur', 'Batterie défaillante'], k: 'Une surtension peut abîmer l\'électronique : fais contrôler l\'alternateur rapidement.' };
const CALC = { g: 3, e: 'Le calculateur moteur signale une erreur interne ou d\'alimentation.',
  c: ['Batterie faible ou tension instable', 'Masse moteur ou connecteur du calculateur', 'Calculateur défaillant'],
  k: 'Vérifie d\'abord la batterie et les masses. Si le défaut revient, le calculateur doit être contrôlé par un spécialiste.' };
pour(plage('P', 600, 606), c => ({ ...CALC, t: { P0600: 'Calculateur moteur – liaison de communication', P0601: 'Calculateur moteur – erreur de mémoire', P0602: 'Calculateur moteur – programmation',
  P0603: 'Calculateur moteur – mémoire de maintien', P0604: 'Calculateur moteur – mémoire vive', P0605: 'Calculateur moteur – mémoire morte', P0606: 'Calculateur moteur – processeur' }[c] }));
F.P0700 = { t: 'Défaut signalé par la boîte de vitesses automatique', g: 2,
  e: 'Le calculateur de boîte a enregistré son propre défaut : le détail se lit directement dans le calculateur de boîte.',
  c: ['Niveau ou état de l\'huile de boîte', 'Capteur ou électrovanne de boîte', 'Câblage'],
  k: 'Évite de forcer la boîte : un mode dégradé (rapports bloqués) est possible. Fais lire le calculateur de boîte.' };

// ---------- réseau ----------
const RESEAU = { g: 2, e: 'Un calculateur n\'a plus reçu de messages d\'un autre calculateur sur le réseau de la voiture.',
  c: ['Batterie faible (fréquent après un démarrage difficile)', 'Connecteur oxydé ou débranché', 'Câble du réseau coupé', 'Calculateur concerné en panne'],
  k: 'Si tout fonctionne, efface et observe si le code revient. Sinon, fais contrôler le câblage et la batterie.' };
Object.entries({ U0001: 'Réseau CAN rapide – défaut de communication', U0073: 'Réseau de communication coupé', U0100: 'Plus de communication avec le calculateur moteur',
  U0101: 'Plus de communication avec la boîte de vitesses', U0121: 'Plus de communication avec l\'ABS', U0140: 'Plus de communication avec le boîtier habitacle',
  U0151: 'Plus de communication avec le calculateur d\'airbag', U0155: 'Plus de communication avec le combiné d\'instruments' })
  .forEach(([c, t]) => { F[c] = { ...RESEAU, t, g: c === 'U0100' ? 3 : 2 }; });

// ---------- hybride et électrique ----------
const HT = 'Ne touche jamais aux câbles orange : c\'est de la haute tension, dangereuse même voiture arrêtée. Seul un garage équipé pour les hybrides et électriques peut intervenir.';
F.P0A80 = { t: 'Batterie hybride / électrique à remplacer', g: 2,
  e: 'Le calculateur a mesuré des écarts trop grands entre les éléments de la grande batterie de traction : elle s\'use.',
  c: ['Batterie de traction usée (âge, kilométrage)', 'Un ou plusieurs modules de la batterie faibles', 'Ventilateur de refroidissement de la batterie encrassé'],
  k: 'La voiture roule encore, souvent avec moins de puissance et une consommation plus élevée. Fais tester la batterie par un garage spécialisé : un module seul peut parfois être remplacé. ' + HT };
F.P0A7F = { t: 'Batterie hybride / électrique dégradée', g: 2,
  e: 'La grande batterie de traction a perdu une partie de sa capacité.',
  c: ['Usure normale avec l\'âge', 'Batterie souvent trop chaude (refroidissement encrassé)', 'Modules déséquilibrés'],
  k: 'Fais contrôler l\'état de santé de la batterie par un garage spécialisé. ' + HT };
F.P0AA6 = { t: 'Défaut d\'isolement de la haute tension', g: 3,
  e: 'Le calculateur détecte une fuite de courant entre le circuit haute tension et la carrosserie. C\'est un défaut de sécurité.',
  c: ['Câble haute tension abîmé', 'Humidité dans un connecteur ou dans la batterie', 'Compresseur de climatisation électrique', 'Chauffage électrique de l\'habitacle'],
  k: 'Ne touche à rien sous le capot ni sous la voiture, et fais vérifier la voiture rapidement par un garage habilité. ' + HT };
F.P0A94 = { t: 'Convertisseur 12 V (DC/DC) – mauvais fonctionnement', g: 3,
  e: 'Le convertisseur qui recharge la petite batterie 12 V à partir de la haute tension fonctionne mal : la batterie 12 V risque de se vider en roulant.',
  c: ['Convertisseur DC/DC défaillant', 'Refroidissement du convertisseur (pompe, liquide)', 'Connecteurs ou fusible'],
  k: 'La voiture peut s\'arrêter si la batterie 12 V se vide. Fais-la vérifier rapidement. ' + HT };
F.P0AFA = { t: 'Tension de la batterie hybride / électrique trop basse', g: 2,
  e: 'La tension de la grande batterie de traction est trop basse.',
  c: ['Batterie de traction très déchargée', 'Batterie usée', 'Capteur ou câblage de mesure'],
  k: 'Recharge la voiture si elle est rechargeable. Si le défaut revient, fais tester la batterie. ' + HT };
F.P0A0F = { t: 'Le moteur n\'a pas pu démarrer', g: 2,
  e: 'Sur une hybride, le système a demandé au moteur thermique de démarrer et il n\'a pas démarré.',
  c: ['Panne d\'essence ou pompe à essence', 'Allumage ou injection', 'Capteur de position du vilebrequin ou de l\'arbre à cames'],
  k: 'Vérifie le niveau d\'essence. Si le réservoir n\'est pas vide, fais vérifier l\'alimentation et l\'allumage.' };
F.P0D27 = { t: 'Chargeur : tension d\'entrée trop basse', g: 1,
  e: 'Pendant la recharge, la tension reçue par le chargeur de la voiture était trop basse.',
  c: ['Prise ou rallonge de mauvaise qualité', 'Borne de recharge défaillante', 'Câble de recharge abîmé'],
  k: 'Essaie une autre prise ou une autre borne, sans rallonge. Si le défaut revient partout, fais vérifier le chargeur de la voiture.' };

// ---------- diesel : AdBlue (SCR), capteurs NOx, filtre à particules ----------
const ADBLUE_K = 'Ne laisse pas traîner : quand le système AdBlue est en défaut, la voiture affiche un compte à rebours puis peut refuser de redémarrer. Vérifie d\'abord le niveau d\'AdBlue.';
F.P20EE = { t: 'Catalyseur SCR (AdBlue) pas assez efficace', g: 2,
  e: 'Le système à l\'AdBlue ne réduit plus assez les oxydes d\'azote (NOx) à l\'échappement.',
  c: ['AdBlue de mauvaise qualité ou trop dilué', 'Injecteur d\'AdBlue bouché par des cristaux', 'Capteur NOx défaillant', 'Catalyseur SCR encrassé ou usé'],
  k: ADBLUE_K };
F.P20E8 = { t: 'Pression d\'AdBlue trop basse', g: 2,
  e: 'La pompe n\'arrive pas à mettre l\'AdBlue sous pression.',
  c: ['Réservoir d\'AdBlue presque vide', 'Pompe ou filtre d\'AdBlue', 'Tuyau gelé, cristallisé ou percé'], k: ADBLUE_K };
F.P204F = { t: 'Système AdBlue – mauvais fonctionnement', g: 2,
  e: 'Le calculateur constate que le système d\'injection d\'AdBlue ne fonctionne pas comme prévu.',
  c: ['Niveau d\'AdBlue bas ou AdBlue de mauvaise qualité', 'Injecteur d\'AdBlue bouché', 'Pompe d\'AdBlue', 'Capteur NOx'], k: ADBLUE_K };
F.P2047 = { t: 'Injecteur d\'AdBlue – circuit électrique', g: 2,
  e: 'Le calculateur ne parvient pas à commander l\'injecteur d\'AdBlue.',
  c: ['Injecteur d\'AdBlue', 'Connecteur oxydé (il est placé près de l\'échappement)', 'Câblage'], k: ADBLUE_K };
pour(['P20B9', 'P20BD'], { t: 'Réchauffeur d\'AdBlue – circuit électrique', g: 2,
  e: 'L\'AdBlue gèle vers −11 °C : un réchauffeur le garde liquide. Son circuit électrique est en défaut.',
  c: ['Réchauffeur du réservoir ou de la pompe d\'AdBlue', 'Connecteur ou câblage', 'Fusible ou relais'], k: ADBLUE_K });
F.P2BAD = { t: 'Trop d\'oxydes d\'azote (NOx) à l\'échappement', g: 2,
  e: 'Les rejets de NOx dépassent la limite sans que le calculateur trouve la cause précise.',
  c: ['AdBlue de mauvaise qualité', 'Injecteur d\'AdBlue', 'Capteur NOx', 'Vanne EGR encrassée', 'Catalyseur SCR'], k: ADBLUE_K };
pour(['P2200', 'P229F'], { t: 'Capteur NOx – défaut', g: 2,
  e: 'Le capteur qui mesure les oxydes d\'azote à l\'échappement donne une mesure absente ou incohérente.',
  c: ['Capteur NOx défaillant (fréquent)', 'Connecteur ou câblage', 'Fuite à l\'échappement près du capteur'], k: ADBLUE_K });
F.P242F = { t: 'Filtre à particules encrassé par les cendres', g: 2,
  e: 'Les cendres (résidus d\'huile) ne brûlent pas pendant le nettoyage du filtre : elles s\'accumulent avec les kilomètres.',
  c: ['Filtre à particules en fin de vie (kilométrage élevé)', 'Moteur qui consomme de l\'huile', 'Huile qui n\'est pas aux normes du constructeur'],
  k: 'Le filtre doit être nettoyé en atelier ou remplacé. Utilise une huile « low SAPS » conforme au carnet d\'entretien.' };
F.P244A = { t: 'Filtre à particules : différence de pression trop faible', g: 2,
  e: 'La pression mesurée avant et après le filtre à particules est presque la même : le filtre est peut-être percé, absent ou le capteur faussé.',
  c: ['Durite du capteur de pression débranchée ou fendue', 'Capteur de pression du filtre', 'Filtre fissuré'], k: FAP_K };

// ---------- domaines (pour tous les codes) ----------
const DOMAINES_P = { 0: 'Moteur – air et carburant', 1: 'Moteur – air et carburant', 2: 'Moteur – injection', 3: 'Moteur – allumage',
  4: 'Moteur – antipollution', 5: 'Moteur – vitesse, ralenti, électricité', 6: 'Moteur – calculateur', 7: 'Boîte de vitesses', 8: 'Boîte de vitesses',
  9: 'Boîte de vitesses', A: 'Système hybride', B: 'Système hybride', C: 'Système hybride' };
export function domaine(code){
  if (code[0] === 'B') return 'Carrosserie (airbags, confort, éclairage, climatisation…)';
  if (code[0] === 'C') return 'Châssis (freinage ABS / ESP, direction, suspension)';
  if (code[0] === 'U') return 'Réseau (communication entre calculateurs)';
  return DOMAINES_P[code[2]] || 'Moteur';
}
// code propre à une marque : 2e caractère 1 (et 3 pour P30 à P33)
export const constructeur = code => code[1] === '1' || (code[0] === 'P' && code[1] === '3' && '0123'.includes(code[2]))
  || (code[0] !== 'P' && code[1] === '2');

let base = null;
async function baseAnglaise(){
  if (!base) base = fetch('data/codes-en.json').then(r => r.json()).catch(() => ({}));
  return base;
}
// codes des constructeurs (même base, un fichier par marque ; pas de fichier Renault ni PSA)
const FICHIERS = ['acura', 'audi', 'bmw', 'buick', 'cadillac', 'chevy', 'chrysler', 'dodge', 'ford', 'geo', 'gm', 'gmc', 'honda', 'infiniti', 'jaguar', 'jeep',
  'kia', 'lexus', 'lincoln', 'mazda', 'mercedes', 'mercury', 'mitsubishi', 'nissan', 'oldsmobile', 'plymouth', 'pontiac', 'saturn', 'subaru', 'suzuki', 'toyota', 'volkswagen'];
const ALIAS = { chevrolet: 'chevy', 'mercedes-benz': 'mercedes', 'mercedes-amg': 'mercedes', seat: 'volkswagen', skoda: 'volkswagen', cupra: 'volkswagen',
  porsche: 'volkswagen', bentley: 'volkswagen', 'volkswagen utilitaires': 'volkswagen', lamborghini: 'audi', 'bmw m': 'bmw', 'bmw i': 'bmw', mini: 'bmw',
  scion: 'toyota', ram: 'dodge', genesis: 'kia', hyundai: 'kia', 'land rover': 'jaguar', datsun: 'nissan' };
const parMarque = {};
function fichierMarque(marque){
  const k = (marque || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const f = ALIAS[k] || k;
  return FICHIERS.includes(f) ? f : null;
}
async function baseMarque(marque){
  const f = fichierMarque(marque);
  if (!f) return null;
  return parMarque[f] ||= fetch('data/marques/' + f + '.json').then(r => r.json()).catch(() => ({}));
}

// fiche complète d'un code (avec la description d'origine en anglais si elle existe)
export async function fiche(code, marque){
  const db = await baseAnglaise();
  if (constructeur(code)){
    const m = await baseMarque(marque), desc = m?.[code];
    if (desc && !F[code]) return { code, titre: desc, gravite: 2, domaine: domaine(code), en: '', connu: false, marque: true,
      explication: `Code propre à ${marque} : la description ci-dessus est celle du constructeur, en anglais.`,
      causes: [], conseil: 'Fais-le vérifier bientôt par un garage, avec ce rapport.' };
  }
  const f = F[code], en = constructeur(code) ? '' : (db[code] || '');
  if (f) return { code, titre: f.t, gravite: f.g, explication: f.e, causes: f.c, conseil: f.k, domaine: domaine(code), en, connu: true };
  const g = code[0] === 'P' && code[2] === '4' ? 1 : code === 'U0100' ? 3 : 2;
  return {
    code, titre: en || (constructeur(code) ? 'Code propre à la marque de la voiture' : 'Code défaut'), gravite: g, domaine: domaine(code), en: '', connu: false,
    explication: constructeur(code)
      ? 'Ce code est défini par le constructeur : sa signification exacte dépend de la marque. Un garage équipé de l\'outil de la marque, ou une recherche « code + marque », te donnera le détail.'
      : 'Pas encore de fiche en français pour ce code : la description ci-dessus est celle de la norme, en anglais.',
    causes: [], conseil: g === 1 ? 'Pas urgent a priori. Fais-le vérifier à l\'occasion.' : 'Fais-le vérifier bientôt par un garage, avec ce rapport.',
  };
}
export const nbFiches = () => Object.keys(F).length;

// ---------- recherche d'un code, sans voiture ----------
// Ce que la personne a tapé : un code (« p0420 », « C0035-31 » avec le type de panne), un code sans sa lettre (« 0420 »),
// un code Renault interne (« DF001 »), un code maison en hexadécimal (BMW : « 4A2B10 ») ou des mots (« catalyseur »).
const sansAccents = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export function analyserRecherche(texte){
  const brut = String(texte || '').trim(), c = brut.replace(/[\s.\-_/]+/g, '').toUpperCase();
  if (!c) return { sorte: 'vide' };
  let m = c.match(/^([PCBU][0-9A-F]{4})([0-9A-F]{2})?$/);
  if (m) return { sorte: 'code', code: m[1], panne: m[2] ? parseInt(m[2], 16) : null };
  if (/^[0-3][0-9A-F]{3}$/.test(c)) return { sorte: 'code', code: 'P' + c, panne: null, sansLettre: true };
  if (/^DF\d{3,4}$/.test(c)) return { sorte: 'df', code: c };
  if (/^[0-9A-F]{6}$/.test(c) && /\d/.test(c)) return { sorte: 'hexa', code: c };
  const mots = sansAccents(brut).split(/[^a-z0-9]+/).filter(x => x.length >= 3);
  if (!mots.length) return { sorte: 'court' };
  return { sorte: 'mots', mots };
}
// fiches en français qui contiennent tous les mots (titre d'abord), 12 au plus
export function chercherFiches(mots, max = 12){
  const l = [];
  for (const [code, f] of Object.entries(F)){
    const titre = sansAccents(f.t), tout = titre + ' ' + sansAccents([f.e, ...(f.c || [])].join(' '));
    if (!mots.every(x => tout.includes(x))) continue;
    l.push({ code, titre: f.t, g: f.g, rang: mots.every(x => titre.includes(x)) ? 0 : 1 });
  }
  l.sort((a, b) => a.rang - b.rang || a.code.localeCompare(b.code));
  return { liste: l.slice(0, max), reste: Math.max(0, l.length - max) };
}
