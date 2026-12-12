// Contrôle avant achat d'occasion, en lecture seule : ce qui trahit un problème caché.
// - Défauts effacés juste avant la visite : compteurs depuis l'effacement (PID 31 distance, 30 démarrages à froid,
//   4E temps moteur) presque à zéro, tests antipollution pas refaits.
// - Panne effacée mais pas réparée : code permanent (service 0A) sans le code mémorisé (service 03). Un code permanent
//   survit à l'effacement jusqu'à ce que la voiture constate elle-même la réparation en roulant.
// - Pièce venue d'une autre voiture ou jamais programmée : VIN de chaque calculateur (voir lireVinCalculateur).
// - Kilométrage qui ne colle pas : kilométrage du moteur (PID A6), ou distance depuis l'effacement plus grande que le compteur.
// Ce sont des indices, pas des preuves : les textes le disent et renvoient aux factures et à l'historique officiel.

const VIN_OK = /^[A-HJ-NPR-Z0-9]{17}$/;
const nf = v => Math.round(v).toLocaleString('fr-FR');
const listeFr = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' et ' + l.at(-1);
const duree = min => min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`;
const s = n => n > 1 ? 's' : '';

export const NIVEAUX = [
  { titre: 'Rien de suspect', texte: 'Aucun signe de panne cachée, d\'effacement juste avant la visite ni de pièce venue d\'une autre voiture. Fais quand même un essai sur route et regarde le carnet d\'entretien.' },
  { titre: 'À vérifier', texte: 'Quelques points à éclaircir avec le vendeur avant d\'acheter.' },
  { titre: 'Méfiance', texte: 'Au moins un signe qu\'une panne est cachée ou pas réparée : demande des explications et les factures avant d\'acheter.' },
  { titre: 'Gros doute', texte: 'Signe sérieux : kilométrage qui ne colle pas ou pièce venue d\'une autre voiture. N\'achète pas sans preuve (factures, historique HistoVec).' },
];

export const CONSEILS = [
  'Compare le VIN avec la carte grise (case E) et avec la plaque souvent visible en bas du pare-brise.',
  'Au contact, le voyant moteur et le témoin airbag doivent s\'allumer quelques secondes puis s\'éteindre : un témoin qui ne s\'allume jamais a peut-être été débranché.',
  'Demande au vendeur son rapport HistoVec (gratuit, sur le site de l\'État) : propriétaires, sinistres déclarés et kilométrages relevés aux contrôles techniques.',
];

// km affiché au tableau de bord, tel que tapé (« 87 400 », « 87.400 km »)
export function lireKm(texte){
  const c = String(texte || '').replace(/[\s.  km]/gi, '');
  return /^\d{1,7}$/.test(c) ? +c : null;
}

// d : { etat, codes (moteur, avec statuts), compteurs (par PID), calculateurs (null sans CAN, avec .vin), vin (moteur), kmAffiche }
export function analyserOccasion({ etat = null, codes = [], compteurs = {}, calculateurs = null, vin = '', kmAffiche = null }){
  const P = [], val = pid => compteurs?.[pid]?.valeur ?? null;
  const km31 = val(0x31), wu = val(0x30), min4e = val(0x4E), kmMil = val(0x21), kmMoteur = val(0xA6);
  const nonFaits = (etat?.moniteurs || []).filter(m => !m.pret && !m.continu);
  const perm = codes.filter(c => c.statuts.includes('permanent') && !c.statuts.includes('memorise'));
  const actifs = codes.filter(c => c.statuts.some(x => x !== 'permanent'));

  // panne du moteur
  if (etat?.voyant) P.push({ n: 2, titre: 'Voyant moteur allumé', texte: 'Le moteur signale une panne confirmée : fais chiffrer la réparation (défauts plus bas) et négocie le prix en conséquence.' });
  else if (actifs.length) P.push({ n: 1, titre: `${actifs.length} défaut${s(actifs.length)} moteur en mémoire`, texte: 'Voyant éteint, mais le moteur a gardé des défauts : détail plus bas, à faire expliquer par le vendeur.' });
  if (perm.length) P.push({ n: 2, titre: 'Panne effacée, réparation pas vérifiée',
    texte: `${listeFr(perm.map(c => c.code))} ${perm.length > 1 ? 'sont restés' : 'est resté'} dans la mémoire permanente : les défauts ont été effacés, mais la voiture n'a pas encore constaté de réparation en roulant. Demande la facture ; sans facture, compte que la panne est toujours là.` });

  // effacement récent (ou batterie débranchée)
  const recent = (km31 != null && km31 < 200) || (wu != null && wu < 10);
  if (recent){
    const depuis = [km31 != null && `${nf(km31)} km`, wu != null && `${nf(wu)} démarrage${s(wu)} à froid`, min4e != null && `${duree(min4e)} de moteur`].filter(Boolean);
    P.push({ n: nonFaits.length || perm.length ? 2 : 1, titre: 'Défauts effacés il y a peu',
      texte: `Effacés, ou batterie débranchée, il y a ${listeFr(depuis)}. ` + (nonFaits.length
        ? `${nonFaits.length} test${s(nonFaits.length)} antipollution pas encore refait${s(nonFaits.length)} : c'est ce qu'on voit quand on efface les défauts juste avant une visite.`
        : 'Normal si la batterie vient d\'être changée ; sinon, demande pourquoi.') });
  } else if (km31 != null){
    P.push({ n: 0, titre: 'Pas d\'effacement récent', texte: `Les défauts n'ont pas été effacés depuis ${km31 >= 65535 ? 'plus de 65 535' : nf(km31)} km${wu != null ? ` et ${wu >= 255 ? 'plus de 255' : nf(wu)} démarrages à froid` : ''}.` });
    // pas d'effacement récent : le test des vapeurs d'essence est souvent long à se faire ; les autres devraient être faits
    const lent = m => /vapeurs/i.test(m.nom), autres = nonFaits.filter(m => !lent(m));
    if (autres.length) P.push({ n: 1, titre: 'Tests antipollution pas finis', texte: `${autres.length} test${s(autres.length)} pas encore fait${s(autres.length)} (${autres.map(m => m.nom.toLowerCase()).join(', ')}) alors que les défauts n'ont pas été effacés récemment : la voiture n'arrive peut-être pas à ${autres.length > 1 ? 'les' : 'le'} faire. À faire vérifier.` });
    else if (nonFaits.length) P.push({ n: null, titre: 'Test des vapeurs d\'essence pas fini', texte: 'Souvent normal : il demande des conditions précises (réservoir entre un quart et trois quarts, moteur froid) et peut rester longtemps « pas encore fait ».' });
  } else if (nonFaits.length){
    P.push({ n: 1, titre: 'Tests antipollution pas finis', texte: `${nonFaits.length} test${s(nonFaits.length)} pas encore fait${s(nonFaits.length)} (${nonFaits.map(m => m.nom.toLowerCase()).join(', ')}) : signe d'un effacement des défauts ou d'une batterie débranchée récemment. Demande ce qui a été fait.` });
  }

  // kilométrage
  if (kmAffiche != null){
    let alerte = false;
    const ecart = kmMoteur != null ? kmMoteur - kmAffiche : null;
    if (ecart != null && Math.abs(ecart) > Math.max(500, kmAffiche * 0.02)){
      alerte = true;
      P.push(ecart > 0
        ? { n: 3, titre: 'Le compteur affiche moins que le moteur', texte: `Le calculateur moteur a compté ${nf(kmMoteur)} km, le tableau de bord n'en affiche que ${nf(kmAffiche)} : compteur trafiqué, ou changé.` }
        : { n: 1, titre: 'Kilométrage différent du moteur', texte: `Le calculateur moteur a compté ${nf(kmMoteur)} km, le tableau de bord en affiche ${nf(kmAffiche)} : le calculateur moteur a sans doute été changé (il compte depuis sa pose). Demande la facture.` });
    }
    const parcouru = Math.max(km31 ?? 0, kmMil ?? 0);
    if (parcouru > kmAffiche + 100){
      alerte = true;
      P.push({ n: 3, titre: 'Kilométrage impossible', texte: `Le moteur a roulé ${parcouru >= 65535 ? 'plus de 65 535' : nf(parcouru)} km depuis ${parcouru === km31 ? 'le dernier effacement des défauts' : 'que le voyant s\'est allumé'}, plus que les ${nf(kmAffiche)} km affichés : compteur changé ou trafiqué, ou calculateur moteur venu d'une autre voiture.` });
    }
    if (!alerte) P.push({ n: 0, titre: 'Kilométrage cohérent', texte: kmMoteur != null
      ? `Le calculateur moteur a compté ${nf(kmMoteur)} km, comme le tableau de bord.`
      : `Rien de ce que donne le moteur ne contredit les ${nf(kmAffiche)} km affichés. Il ne donne pas son propre kilométrage : compare avec les contrôles techniques (HistoVec).` });
  }

  // numéros de série (VIN) : la référence est le VIN le plus fréquent (moteur compris), le moteur l'emporte à égalité
  const vins = [];
  if (calculateurs){
    const sources = [...(VIN_OK.test(vin) ? [{ nom: 'Calculateur moteur', vin, moteur: true }] : []), ...calculateurs.filter(k => k.vin)];
    const valides = sources.filter(k => VIN_OK.test(k.vin)), compte = {};
    for (const k of valides) compte[k.vin] = (compte[k.vin] || 0) + 1 + (k.moteur ? 0.5 : 0);
    const ref = Object.keys(compte).sort((a, b) => compte[b] - compte[a])[0] || '';
    const autres = valides.filter(k => k.vin !== ref), vierges = sources.filter(k => k.vin === 'vierge');
    for (const k of autres){
      const tdb = /instruments|tableau de bord|compteur|kombi/i.test(k.nom);
      P.push({ n: tdb ? 3 : 2, titre: `${k.nom} venu d'une autre voiture`,
        texte: `Il porte le VIN ${k.vin}, pas celui de la voiture (${ref}) : pièce d'occasion posée après une panne ou un accident, ou changée sans être reprogrammée.${tdb ? ' Le kilométrage affiché est peut-être celui de l\'autre voiture.' : ''} Demande la facture.` });
    }
    for (const k of vierges) P.push({ n: 1, titre: `${k.nom} jamais programmé`, texte: 'Aucun VIN enregistré : pièce remplacée sans être programmée pour cette voiture. Demande la facture.' });
    if (valides.length >= 2 && !autres.length) P.push({ n: 0, titre: 'Même VIN partout', texte: `${valides.length} calculateurs portent le même VIN : aucun ne vient d'une autre voiture.` });
    else if (valides.length < 2 && !vierges.length) P.push({ n: null, titre: 'VIN des calculateurs non comparé', texte: 'Pas assez de calculateurs ne donnent leur VIN pour les comparer.' });
    vins.push(...sources.map(k => [k.nom, k.vin === 'vierge' ? 'vierge' : k.vin]));
  } else {
    P.push({ n: null, titre: 'VIN des calculateurs non comparé', texte: 'Voiture sans réseau CAN (en général avant 2008) : seul le moteur est lisible.' });
  }

  // défauts des autres calculateurs
  const avec = (calculateurs || []).filter(k => k.codes?.length);
  const airbag = avec.filter(k => /airbag/i.test(k.nom));
  if (airbag.length) P.push({ n: 2, titre: 'Défaut airbag', texte: 'Souvent un connecteur sous un siège, parfois une réparation après un choc mal terminée. Fais-le expliquer avant d\'acheter.' });
  const reste = avec.filter(k => !/airbag/i.test(k.nom));
  if (reste.length) P.push({ n: 1, titre: `Défauts dans ${reste.length > 1 ? `${reste.length} autres calculateurs` : reste[0].nom.toLowerCase()}`, texte: 'Détail plus bas : fais-les expliquer ou chiffrer avant d\'acheter.' });

  const ordre = p => p.n == null ? -1 : p.n;
  P.sort((a, b) => ordre(b) - ordre(a));
  const n = Math.max(0, ...P.map(p => p.n ?? 0));
  const lignes = [
    VIN_OK.test(vin) && ['VIN du moteur', vin],
    km31 != null && ['Distance depuis l\'effacement des défauts', km31 >= 65535 ? 'plus de 65 535 km' : nf(km31) + ' km'],
    wu != null && ['Démarrages à froid depuis l\'effacement', wu >= 255 ? 'plus de 255' : nf(wu)],
    min4e != null && ['Moteur tourné depuis l\'effacement', duree(min4e)],
    kmMil != null && kmMil > 0 && ['Distance voyant allumé', nf(kmMil) + ' km'],
    kmMoteur != null && ['Kilométrage compté par le moteur', nf(kmMoteur) + ' km'],
    kmAffiche != null && ['Kilométrage affiché', nf(kmAffiche) + ' km'],
  ].filter(Boolean);
  return { n, titre: NIVEAUX[n].titre, texte: NIVEAUX[n].texte, points: P, lignes, vins, conseils: CONSEILS, kmAffiche };
}
