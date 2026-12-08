// Défauts de tous les calculateurs (ABS, airbag, boîte, habitacle…), en lecture seule. Voitures en CAN 11 bits.
// Adresses par marque : base OBDb (data/calculateurs.json, licence CC BY-SA 4.0), reprise d'OBD iCar Pro.
// UDS : 19 02 FF → 59 02 masque + enregistrements de 4 octets (code sur 3 octets + état).
// KWP2000 sur CAN : 18 02 FF 00 → 58, ou 17 FF 00 → 57 (Renault, PSA) : n + enregistrements de 3 octets.

import { codeDtc } from './obd.js';

const hex3 = n => n.toString(16).toUpperCase().padStart(3, '0');
const norm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const RENAULT = { '740': 'ABS / ESP', '742': 'Direction assistée', '743': 'Combiné d\'instruments', '744': 'Climatisation', '745': 'Boîtier habitacle',
  '752': 'Airbag', '74D': 'Boîtier de servitude', '79B': 'Batterie de traction', '74B': 'Télématique', '74C': 'Clé mains libres',
  '74E': 'Aide au stationnement', '755': 'Frein de parking électrique', '758': 'Pression des pneus', '75D': 'Régulateur adaptatif', '712': 'Audio',
  '710': 'Passerelle', '747': 'Navigation / multimédia', '714': 'Multimédia', '7DC': 'Caméra avant', '7C3': 'Aides à la conduite' };
const PSA = { '752': 'Boîtier de servitude (BSI)', '75F': 'Combiné d\'instruments', '742': 'Commodo sous volant', '765': 'Afficheur multifonction',
  '744': 'Airbag', '75C': 'Alarme', '760': 'Autoradio', '76D': 'Climatisation', '74A': 'Capteur pluie / luminosité', '6B5': 'Direction assistée',
  '6AF': 'Pression des pneus', '6B6': 'Radar', '6B4': 'Batterie', '6A8': 'Moteur', '6A9': 'Boîte de vitesses', '6AD': 'ABS / ESP',
  '764': 'Télématique', '75D': 'Aide au stationnement', '74D': 'Sélecteur de boîte' };
const PAR_MARQUE = { renault: RENAULT, dacia: RENAULT, alpine: RENAULT, peugeot: PSA, citroen: PSA, ds: PSA, opel: PSA };
const PAR_TYPE = { engine: 'Moteur', transmission: 'Boîte de vitesses', abs: 'ABS / ESP', bodyControl: 'Boîtier habitacle', tpms: 'Pression des pneus',
  steering: 'Direction', cluster: 'Combiné d\'instruments', airbag: 'Airbag', hvac: 'Climatisation', charger: 'Chargeur', battery: 'Batterie',
  gateway: 'Passerelle', telematics: 'Télématique', hybridControl: 'Gestion hybride' };
// BMW et MINI (séries F et G) : adressage étendu. Le testeur parle en 6F1, 1er octet = adresse du calculateur ; réponse en 6xx.
// Leurs codes défaut sont des codes maison sur 3 octets (affichés en hexadécimal), pas des codes P/C/B/U.
const BMW = { '01': 'Airbag (ACSM)', '10': 'Passerelle (ZGW)', '12': 'Moteur (codes BMW détaillés)', '13': 'Moteur, 2e calculateur (DME2)',
  '18': 'Boîte de vitesses (EGS / DKG)', '29': 'ABS / ESP (DSC)', '30': 'Direction assistée (EPS)', '40': 'Boîtier habitacle (FEM / BDC)',
  '56': 'Plafonnier et toit (FZD)', '60': 'Combiné d\'instruments (KOMBI)', '63': 'Multimédia (Head Unit)', '78': 'Climatisation (IHKA)' };
const estBmw = m => /^(bmw(?! motorrad)|mini)/.test(norm(m));
const STANDARD = { '7E1': 'Boîte de vitesses', '7E2': 'Hybride / électrique', '7E3': 'Batterie', '7E4': 'Batterie / gestion hybride' };

// type de panne (3e octet des codes UDS, norme SAE J2012)
const TYPES = { 0x01: 'défaut électrique', 0x02: 'défaut du signal', 0x04: 'défaut interne', 0x08: 'défaut de communication',
  0x11: 'court-circuit à la masse', 0x12: 'court-circuit au plus', 0x13: 'circuit ouvert', 0x14: 'court-circuit à la masse ou circuit ouvert',
  0x15: 'court-circuit au plus ou circuit ouvert', 0x16: 'tension trop basse', 0x17: 'tension trop haute', 0x18: 'courant trop faible',
  0x19: 'courant trop fort', 0x1C: 'tension hors plage', 0x1F: 'contact intermittent', 0x21: 'signal trop bas', 0x22: 'signal trop haut',
  0x24: 'signal figé', 0x29: 'signal invalide', 0x2F: 'signal instable', 0x31: 'pas de signal', 0x41: 'erreur de mémoire', 0x44: 'erreur de mémoire',
  0x45: 'erreur de mémoire', 0x46: 'erreur de calibration', 0x47: 'erreur interne', 0x49: 'défaut électronique interne', 0x4B: 'surchauffe',
  0x51: 'non programmé', 0x54: 'calibration manquante', 0x55: 'non configuré', 0x62: 'signaux incohérents', 0x64: 'signal non plausible',
  0x71: 'actionneur bloqué', 0x72: 'actionneur bloqué ouvert', 0x73: 'actionneur bloqué fermé', 0x77: 'position non atteinte', 0x81: 'message invalide',
  0x82: 'compteur de message incorrect', 0x83: 'erreur de contrôle de message', 0x86: 'signal invalide reçu', 0x87: 'message manquant', 0x88: 'réseau coupé',
  0x92: 'performance insuffisante', 0x94: 'fonctionnement inattendu', 0x96: 'défaut interne du composant', 0x97: 'composant bloqué', 0x98: 'surchauffe du composant' };
export const typePanne = t => t ? TYPES[t] || '' : '';

// gravité et conseil selon le calculateur
export function profil(nom){
  if (/airbag/i.test(nom)) return { g: 3, k: 'Un défaut airbag peut empêcher son déclenchement en cas de choc. Fais vérifier rapidement. Ne débranche pas les connecteurs jaunes sous les sièges.' };
  if (/ABS|ESP|frein/i.test(nom)) return { g: 2, k: 'Le freinage normal fonctionne, mais l\'ABS ou l\'ESP peut être coupé : freine plus tôt sur route mouillée et fais vérifier bientôt. Cause fréquente : un capteur de roue sale ou abîmé.' };
  if (/direction/i.test(nom)) return { g: 2, k: 'La direction peut devenir dure. Fais vérifier bientôt.' };
  if (/boîte|sélecteur/i.test(nom)) return { g: 2, k: 'Évite de forcer la boîte (mode dégradé possible) et fais-la vérifier bientôt.' };
  if (/batterie|hybride|chargeur/i.test(nom)) return { g: 2, k: 'À faire vérifier bientôt par un garage habitué à cette motorisation.' };
  return { g: 1, k: 'Souvent sans gravité, par exemple après une batterie faible ou un calculateur débranché. Efface et regarde si le défaut revient.' };
}

let base = null;
const chargerBase = () => base || (base = fetch('data/calculateurs.json').then(r => r.json()).catch(() => ({})));

function nomCalc(marque, tx, type){
  return PAR_MARQUE[norm(marque)]?.[tx] || PAR_TYPE[type] || STANDARD[tx] || 'Calculateur ' + tx;
}

// calculateurs à interroger pour cette marque (le moteur 7E0 est déjà lu par le diagnostic OBD)
export async function cibles(marque){
  const b = await chargerBase();
  if (estBmw(marque)){
    const adr = new Set([...(b.BMW || []).filter(e => e[2]).map(e => e[2].toUpperCase()), ...Object.keys(BMW)]);
    return [...adr].sort().map(a => ({ tx: '6F1', rx: hex3(0x600 + parseInt(a, 16)), ext: a, id: '6F1.' + a, nom: BMW[a] || 'Calculateur BMW ' + a, maison: true }));
  }
  const cle = Object.keys(b).find(k => norm(k) === norm(marque)) || Object.keys(b).find(k => norm(k).startsWith(norm(marque) + ' '));
  let liste = cle && marque ? b[cle] : [];
  if (!liste.length){ // marque inconnue : adresses utilisées par au moins 3 constructeurs
    const n = {};
    for (const l of Object.values(b)) for (const e of l) if (e[0].length === 3 && !e[2]){ const k = e[0] + '|' + (e[1] || ''); n[k] = (n[k] || 0) + 1; }
    liste = Object.entries(n).filter(([, c]) => c >= 3).map(([k]) => { const [tx, rx] = k.split('|'); return [tx, rx || null, null, '', '']; });
  }
  const sortie = [], vus = new Set(['7E0']);
  const ajouter = (tx, rx, type) => {
    if (tx.length !== 3 || vus.has(tx) || (rx && rx.length !== 3)) return;
    vus.add(tx);
    sortie.push({ tx, rx: rx || hex3(parseInt(tx, 16) + 8), id: tx, nom: nomCalc(marque, tx, type) });
  };
  for (const tx of ['7E1', '7E2', '7E3', '7E4']){ const e = liste.find(x => x[0] === tx && !x[2]); ajouter(tx, e?.[1], e?.[3]); }
  for (const e of liste) if (!e[2]) ajouter(e[0], e[1], e[3]);
  return sortie;
}

export function decoder(ok, type){
  const codes = new Map();
  if (type === 'uds' || type === 'bmw'){
    const h2 = o => o.toString(16).toUpperCase().padStart(2, '0');
    for (let j = 3; j + 3 < ok.length; j += 4){
      const st = ok[j + 3], code = type === 'bmw' ? h2(ok[j]) + h2(ok[j + 1]) + h2(ok[j + 2]) : codeDtc(ok[j], ok[j + 1]);
      if (!code || (!(st & 0x0D) && !(st & 0x80))) continue; // ni présent, ni en attente, ni confirmé
      const statuts = [];
      if (st & 0x01) statuts.push('present');
      if (st & 0x08 || (st & 0x80 && !(st & 0x05))) statuts.push('memorise');
      if (st & 0x04 && !(st & 0x08)) statuts.push('attente');
      codes.set(code + ok[j + 2], { code, type: type === 'bmw' ? '' : typePanne(ok[j + 2]), statuts, voyant: !!(st & 0x80), ...(type === 'bmw' ? { maison: true } : {}) });
    }
  } else {
    for (let j = 2; j + 2 < ok.length; j += 3){
      const code = codeDtc(ok[j], ok[j + 1]);
      if (code) codes.set(code, { code, type: '', statuts: [ok[j + 2] & 0x60 ? 'present' : 'memorise'] });
    }
  }
  return [...codes.values()];
}

// interroge chaque calculateur ; renvoie ceux qui ont répondu, avec leurs défauts
export async function lireCalculateurs(v, marque, progres = () => {}){
  const liste = await cibles(marque), trouves = [];
  try {
    for (const [i, c] of liste.entries()){
      progres(c.nom, i / liste.length);
      await v.adresser(c.tx, c.rx, c.ext);
      let r = await v.demander('1902FF', 1500), type = c.maison ? 'bmw' : 'uds';
      if (!r) continue; // personne à cette adresse
      if (!r.ok && !c.maison){
        for (const [q, t] of [['1802FF00', 'kwp'], ['17FF00', 'kwp']]){
          const k = await v.demander(q, 1500);
          if (k?.ok){ r = k; type = t; break; }
        }
      }
      trouves.push({ ...c, lisible: !!r.ok, type: r.ok ? type : null, codes: r.ok ? decoder(r.ok, type) : [] });
    }
  } finally { await v.retablir(); }
  return trouves;
}

// défauts du calculateur moteur en UDS (voitures « OBD sur UDS » ou électriques) : 19 02 FF sur 7E0 → 7E8
export async function lireMoteurUds(v){
  try {
    await v.adresser('7E0', '7E8');
    const r = await v.demander('1902FF', 4000);
    return r?.ok ? decoder(r.ok, 'uds') : null;
  } finally { await v.retablir(); }
}

// efface les défauts des calculateurs qui en ont ; renvoie le nombre de calculateurs qui ont accepté
export async function effacerCalculateurs(v, liste){
  let n = 0;
  try {
    for (const c of liste.filter(x => x.lisible && x.codes.length)){
      await v.adresser(c.tx, c.rx, c.ext);
      const r = await v.demander(c.type === 'kwp' ? '14FF00' : '14FFFFFF', 4000);
      if (r?.ok) n++;
    }
  } finally { await v.retablir(); }
  return n;
}
