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

// Boîtiers de carrosserie par famille de marques (reprise d'OBD iCar Pro : OBDb, ddt4all, arduino-psa-diag, usages des outils de diagnostic).
// [tx, rx, ext, nom, options] ; tx sur 4 caractères = CAN 29 bits.
const FAMILLES = {
  renault: ['Renault', 'Dacia', 'Alpine'], bmw: ['BMW', 'MINI'], nissan: ['Nissan', 'Infiniti', 'Datsun'], smart: ['Smart'], psa: ['Peugeot', 'Citroen', 'DS', 'Opel'],
  fca: ['Fiat', 'Jeep', 'Alfa Romeo', 'Chrysler', 'Dodge', 'Ram', 'Maserati', 'Lancia', 'Abarth'],
  vw: ['Volkswagen', 'Audi', 'Seat', 'Skoda', 'Cupra', 'Porsche', 'Bentley', 'Lamborghini'], toyota: ['Toyota', 'Lexus', 'Scion', 'Daihatsu', 'Suzuki'],
  ford: ['Ford', 'Lincoln', 'Mazda'], gm: ['Chevrolet', 'GMC', 'Cadillac', 'Buick', 'Holden'], mitsu: ['Mitsubishi'], honda: ['Honda', 'Acura'],
  volvo: ['Volvo', 'Polestar', 'Lotus'], subaru: ['Subaru'], mg: ['MG'], jlr: ['Land Rover', 'Jaguar'], mb: ['Mercedes', 'Mercedes-Benz'], kia: ['Kia', 'Hyundai', 'Genesis'] };
export const famille = marque => Object.keys(FAMILLES).find(f => FAMILLES[f].some(m => norm(m) === norm(marque) || norm(marque).startsWith(norm(m) + ' '))) || null;
const CARROSSERIE = {
  renault: [['745', '765', '', 'Boîtier habitacle (UCH)'], ['74D', '76D', '', 'Boîtier de servitude (UPC / USM)'], ['743', '763', '', 'Combiné d\'instruments'],
    ['DA42', '', '', 'Boîtier de servitude (USM, CAN 29 bits)', { tst: 'F2' }], ['DAEF', '', '', 'Boîtier habitacle (PIU, CAN 29 bits)']],
  nissan: [['745', '765', '', 'Boîtier habitacle (BCM)'], ['743', '763', '', 'Combiné d\'instruments'], ['74D', '76D', '', 'Boîtier de servitude (IPDM)']],
  smart: [['745', '765', '', 'Boîtier habitacle'], ['743', '763', '', 'Combiné d\'instruments']],
  psa: [['752', '652', '', 'BSI (boîtier de servitude intelligent)'], ['75F', '65F', '', 'Combiné d\'instruments'], ['742', '642', '', 'Commodo sous volant'],
    ['75C', '65C', '', 'Alarme'], ['74A', '64A', '', 'Capteur de pluie / luminosité'], ['DA40', '40', '', 'Boîtier de servitude (CAN 29 bits)'],
    ['620', '504', '', 'Boîtier carrosserie'], ['7A0', '7A1', '', 'BSI (modèles faits par Mitsubishi)'], ['7B0', '7C0', '', 'BSI (modèles faits par Fiat)']],
  fca: [['DA40', '40', '', 'Body Computer (CAN 29 bits)'], ['752', '652', '', 'Boîtier habitacle (752)'], ['7B0', '7C0', '', 'Boîtier habitacle (7B0)']],
  vw: [['70E', '778', '', 'Boîtier de réseau de bord (BCM)'], ['710', '77A', '', 'Passerelle'], ['714', '77E', '', 'Combiné d\'instruments']],
  toyota: [['750', '758', '40', 'Boîtier carrosserie principal'], ['7C0', '', '', 'Combiné d\'instruments'], ['780', '', '', 'Airbag / ceintures'], ['745', '', '', 'Boîtier carrosserie']],
  ford: [['726', '72E', '', 'Boîtier habitacle (BCM)'], ['720', '728', '', 'Combiné d\'instruments']],
  gm: [['241', '641', '', 'Boîtier habitacle (BCM)'], ['DA40', '40', '', 'Boîtier habitacle (CAN 29 bits)']],
  mitsu: [['743', '763', '', 'Boîtier habitacle (ETACS)'], ['6A0', '514', '', 'Boîtier habitacle']],
  honda: [['DA40', '40', '', 'Boîtier habitacle (CAN 29 bits)'], ['DA60', '60', '', 'Combiné d\'instruments (CAN 29 bits)']],
  volvo: [['726', '72E', '', 'Boîtier habitacle'], ['745', '765', '', 'Boîtier habitacle (745)'], ['740', '', '', 'Boîtier habitacle (740)']],
  subaru: [['745', '', '', 'Boîtier habitacle'], ['7C0', '', '', 'Combiné d\'instruments']],
  mg: [['740', '', '', 'Boîtier habitacle (740)'], ['745', '', '', 'Boîtier habitacle (745)']],
  jlr: [['726', '72E', '', 'Boîtier habitacle (BCM)']],
  // Kia / Hyundai : le boîtier habitacle n'est pas au même endroit selon le modèle et l'année
  kia: [['770', '778', '', 'Boîtier habitacle (IPM)'], ['7A0', '7A8', '', 'Boîtier habitacle / pression des pneus'], ['7A5', '7AD', '', 'Clé mains libres'],
    ['7B3', '7BB', '', 'Climatisation'], ['7C6', '7CE', '', 'Tableau de bord'], ['7D1', '7D9', '', 'ABS / ESP'], ['7D2', '7DA', '', 'Airbags'],
    ['7D4', '7DC', '', 'Direction assistée'], ['7C4', '7CC', '', 'Caméra avant'], ['7D0', '7D8', '', 'Radar avant'], ['771', '779', '', 'Calculateur 771'],
    ['7A1', '7A9', '', 'Calculateur 7A1'], ['7B0', '7B8', '', 'Calculateur 7B0'], ['7B1', '7B9', '', 'Calculateur 7B1'], ['7C0', '7C8', '', 'Calculateur 7C0']],
  // Mercedes ne publie aucune adresse du boîtier habitacle (SAM) : les adresses les plus courantes, sans garantie
  mb: [['745', '765', '', 'Calculateur 745'], ['752', '652', '', 'Calculateur 752'], ['726', '', '', 'Calculateur 726'], ['7C0', '', '', 'Calculateur 7C0'],
    ['DA40', '40', '', 'Calculateur 29 bits 40']],
};
// ce que la prise OBD ne permet pas de joindre, selon la marque (câblage des boîtiers OBD Bluetooth)
export const NOTES = {
  psa: 'Sur la plupart des Peugeot / Citroën / DS d\'avant 2019 environ, la BSI parle sur un bus de diagnostic séparé (broches 3 et 8 de la prise) que les boîtiers OBD Bluetooth ne câblent pas : seul le moteur répond alors. Les modèles récents sont joignables.',
  fca: 'Sur beaucoup de Fiat / Alfa Romeo / Lancia d\'avant 2015 environ, le Body Computer est sur un bus séparé (broches 1 et 9) que ce boîtier OBD ne câble pas.',
  vw: 'Avant 2009 environ (jusqu\'en 2012 sur certains modèles), VW / Audi / Seat / Skoda utilisent des protocoles (TP2.0, KW1281) que les boîtiers ELM327 ne gèrent pas.',
  ford: 'Sur beaucoup de Ford, le boîtier habitacle est sur le réseau CAN « moyenne vitesse » (broches 3 et 11) que ce boîtier OBD ne câble pas.',
  gm: 'Sur beaucoup de GM / Opel d\'avant 2017, le boîtier habitacle est sur le réseau « mono-fil » (broche 1) que ce boîtier OBD ne câble pas.',
  mb: 'Mercedes ne publie pas les adresses de ses calculateurs de carrosserie : l\'appli essaie les plus courantes, sans garantie.' };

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

// calculateurs trouvés par la recherche complète sur la voiture connectée (gardés par voiture, voir l'appli)
let trouvesVoiture = [];
export const definirTrouves = l => { trouvesVoiture = Array.isArray(l) ? l.filter(c => c && typeof c.tx === 'string') : []; };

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
  const ajouter = (tx, rx, type, nom, ext = '', o = {}) => {
    const x = tx.length === 4;
    if ((tx.length !== 3 && !x) || (!x && rx && rx.length !== 3)) return;
    if (!x && !rx) rx = hex3(parseInt(tx, 16) + 8);
    const id = tx + (ext ? '.' + ext : '') + (x && rx ? '/' + rx : '');
    if (vus.has(tx + '|' + ext) || vus.has(id)){
      // même adresse déjà connue sous un nom générique : on garde le nom précis
      const d = nom && sortie.find(c => c.tx === tx && (c.ext || '') === ext && /^Calculateur /.test(c.nom)); if (d) d.nom = nom;
      return;
    }
    vus.add(tx + '|' + ext); vus.add(id);
    sortie.push({ tx, rx: rx || '', ext, id, nom: nom || nomCalc(marque, tx, type), ...(o.tst ? { tst: o.tst } : {}), ...(o.pri ? { pri: o.pri } : {}) });
  };
  for (const tx of ['7E1', '7E2', '7E3', '7E4']){ const e = liste.find(x => x[0] === tx && !x[2]); ajouter(tx, e?.[1], e?.[3]); }
  for (const e of liste) if (!e[2]) ajouter(e[0], e[1], e[3]);
  for (const [tx, rx, ext, nom, o] of CARROSSERIE[famille(marque)] || []) ajouter(tx, rx, '', nom, ext, o);
  for (const c of trouvesVoiture) ajouter(c.tx, c.rx, '', c.nom || '');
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

// un défaut n'est gardé que s'il revient à une 2e lecture, adresse remise à neuf : une réponse égarée
// (boîtier lent, liaison perturbée) ne peut plus devenir un faux défaut
export async function confirmer(v, c, q, type, codes){
  try {
    v.adresse = null; await v.adresser(c.tx, c.rx, c.ext, c);
    const r = await v.demander(q, 2500);
    if (!r?.ok) return codes;
    const vus = new Set(decoder(r.ok, type).map(d => d.code));
    return codes.filter(d => vus.has(d.code));
  } catch { return codes; }
}

// interroge chaque calculateur ; renvoie ceux qui ont répondu, avec leurs défauts
// Lecture des défauts UDS : 19 02 AF (comme DDT4all avec un boîtier ELM327) plutôt que 19 02 FF. Le masque AF ne demande
// que les défauts présents, en attente, confirmés, apparus depuis l'effacement ou allumant le voyant : sans les défauts
// « test pas encore fait » (bits 0x10 et 0x40), que beaucoup de calculateurs (Renault notamment) renvoient pour TOUS leurs
// codes possibles. La réponse est bien plus courte : moins de trames, moins de risque de réponse tronquée ou mélangée.
// Si le calculateur refuse ce masque, on revient à FF.
export const MASQUE_UDS = '1902AF';
export async function demanderDefautsUds(v, delai = 2500){
  let r = await v.demander(MASQUE_UDS, delai);
  if (r && !r.ok && [0x12, 0x13, 0x31].includes(r.refus)){ const r2 = await v.demander('1902FF', delai); if (r2) return { r: r2, q: '1902FF' }; }
  return { r, q: MASQUE_UDS };
}

// VIN enregistré dans le calculateur adressé (contrôle avant achat) : 22 F190 (UDS), sinon 21 81 (calculateurs Renault en KWP :
// 17 caractères suivis d'un CRC sur 2 octets, celui que calcule l'outil « vin_crc » de DDT4all). Lecture seule.
// Renvoie le VIN, 'vierge' (pièce jamais programmée : que des 0, des espaces ou FF) ou null (illisible).
export function vinOctets(o){
  if (!o || o.length < 17) return null;
  const b = o.slice(0, 17);
  if (b.every(x => x === 0x00 || x === 0xFF || x === 0x20 || x === 0x30)) return 'vierge';
  const t = String.fromCharCode(...b).toUpperCase();
  return /^[A-HJ-NPR-Z0-9]{17}$/.test(t) ? t : null;
}
export async function lireVinCalculateur(v, type){
  const r = await v.demander('22F190', 1500);
  if (r?.ok && r.ok[1] === 0xF1 && r.ok[2] === 0x90) return vinOctets(r.ok.slice(3));
  if (type === 'kwp'){ const k = await v.demander('2181', 1500); if (k?.ok && k.ok[1] === 0x81) return vinOctets(k.ok.slice(2)); }
  return null;
}

// o.vin : lire aussi le VIN de chaque calculateur qui répond (contrôle avant achat)
export async function lireCalculateurs(v, marque, progres = () => {}, o = {}){
  const liste = await cibles(marque), trouves = [];
  try {
    for (const [i, c] of liste.entries()){
      progres(c.nom, i / liste.length);
      try { await v.adresser(c.tx, c.rx, c.ext, c); } catch { continue; }
      let { r, q } = await demanderDefautsUds(v, 1500), type = c.maison ? 'bmw' : 'uds';
      if (!r) continue; // personne à cette adresse
      if (!r.ok && !c.maison){
        for (const [qk, t] of [['1802FF00', 'kwp'], ['17FF00', 'kwp']]){
          const k = await v.demander(qk, 1500);
          if (k?.ok){ r = k; type = t; q = qk; break; }
        }
      }
      let codes = r.ok ? decoder(r.ok, type) : [];
      if (codes.length) codes = await confirmer(v, c, q, type, codes);
      const k = { ...c, lisible: !!r.ok, type: r.ok ? type : null, codes };
      if (o.vin) try { k.vin = await lireVinCalculateur(v, k.type || (c.maison ? 'bmw' : 'uds')); } catch { k.vin = null; }
      trouves.push(k);
    }
  } finally { await v.retablir(); }
  return trouves;
}

// défauts du calculateur moteur en UDS (voitures « OBD sur UDS » ou électriques) : 19 02 FF sur 7E0 → 7E8
export async function lireMoteurUds(v){
  try {
    await v.adresser('7E0', '7E8');
    const { r } = await demanderDefautsUds(v, 4000);
    return r?.ok ? decoder(r.ok, 'uds') : null;
  } finally { await v.retablir(); }
}

// efface les défauts des calculateurs qui en ont ; renvoie le nombre de calculateurs qui ont accepté
export async function effacerCalculateurs(v, liste){
  let n = 0;
  try {
    for (const c of liste.filter(x => x.lisible && x.codes.length)){
      await v.adresser(c.tx, c.rx, c.ext, c);
      const r = await v.demander(c.type === 'kwp' ? '14FF00' : '14FFFFFF', 4000);
      if (r?.ok) n++;
    }
  } finally { await v.retablir(); }
  return n;
}

// ---------- recherche de tous les calculateurs (toutes marques) ----------
// Une question de présence (« tester present », 3E 00 : ne change rien, ne démarre aucune session) à chaque adresse de
// diagnostic : CAN 11 bits de 700 à 7F7 (sauf 7DF, adresse de tous, et 7E8 à 7EF, réponses du moteur et de la boîte),
// puis CAN 29 bits 18 DA xx F1 (adresses 00 à EF, sauf 33). Le boîtier écoute toutes les réponses (filtre large, en-têtes
// affichés) : on note qui répond et à quelle adresse. Lecture seule, environ 1 à 2 minutes. o.arret() : arrêter.
const h2 = n => n.toString(16).toUpperCase().padStart(2, '0');
const PRESENT = '(7E00|7F3E[0-9A-F]{2})';
export function reponsesPresence(brut, bits29){
  const re = bits29 ? new RegExp('^18DAF1([0-9A-F]{2})0[1-7]' + PRESENT) : new RegExp('^([0-7][0-9A-F]{2})0[1-7]' + PRESENT);
  return brut.split(/[\r\n]+/).map(l => l.replace(/\s+/g, '').toUpperCase().match(re)?.[1]).filter(Boolean);
}
export async function balayer(v, marque, progres = () => {}, o = {}){
  const E = v.elm, trouves = [], lent = /^[89]$/.test(v.protocole || '');
  const ids11 = []; for (let id = 0x700; id <= 0x7F7; id++) if (id !== 0x7DF && !(id >= 0x7E8 && id <= 0x7EF)) ids11.push(id);
  const ids29 = o.bits29 === false ? [] : [...Array(0xF0).keys()].filter(a => a !== 0x33);
  const total = ids11.length + ids29.length;
  const reg = async c => { if (!/OK/.test(await E.envoyer(c, 1500)) && !/OK/.test(await E.envoyer(c, 2500))) throw new Error('Le boîtier n\'accepte pas la recherche (' + c + ').'); };
  try {
    v.adresse = null; v.protoAdr = null; v.etendu = false;
    for (const c of ['ATSP' + (lent ? '8' : '6'), 'ATH1', 'ATAT0', 'ATST19', 'ATCRA', 'ATCF700', 'ATCM700']) await reg(c);
    for (const [i, id] of ids11.entries()){
      if (E.mort || o.arret?.()) return null;
      progres(i / total, 'CAN 11 bits : adresse ' + hex3(id), trouves.length);
      await reg('ATSH' + hex3(id));
      for (const rx of reponsesPresence(await E.envoyer('3E00', 1200), false)){
        if (rx !== hex3(id) && !trouves.some(x => x.rx === rx)) trouves.push({ tx: hex3(id), rx });
      }
    }
    if (ids29.length){
      for (const c of ['ATSP' + (lent ? '9' : '7'), 'ATCP18', 'ATCRA', 'ATCF18DAF100', 'ATCM1FFFFF00']) await reg(c);
      for (const [i, a] of ids29.entries()){
        if (E.mort || o.arret?.()) return null;
        progres((ids11.length + i) / total, 'CAN 29 bits : adresse ' + h2(a), trouves.length);
        await reg('ATSHDA' + h2(a) + 'F1');
        for (const rx of reponsesPresence(await E.envoyer('3E00', 1200), true)){
          if (!trouves.some(x => x.rx === rx && x.tx.length === 4)) trouves.push({ tx: 'DA' + rx, rx });
        }
      }
    }
  } finally { if (!E.mort) await v.retablir(); }
  // nom de chaque calculateur trouvé : celui qu'il donne lui-même (22 F197, norme UDS), sinon celui de la base
  try {
    for (const [i, c] of trouves.entries()){
      if (E.mort || o.arret?.()) break;
      progres(1, 'Nom des calculateurs : ' + (i + 1) + ' sur ' + trouves.length, trouves.length);
      let nom = '';
      try {
        await v.adresser(c.tx, c.rx);
        const r = await v.demander('22F197', 1500);
        if (r?.ok && r.ok[1] === 0xF1 && r.ok[2] === 0x97) nom = String.fromCharCode(...r.ok.slice(3).filter(x => x >= 0x20 && x < 0x7F)).trim();
      } catch {}
      // le nom de la base (en français) d'abord ; sinon celui que donne le calculateur ; sinon son adresse
      const base = c.tx.length === 4 ? '' : nomCalc(marque, c.tx, '');
      c.nom = base && !/^Calculateur /.test(base) ? base : nom && nom.length >= 2 ? nom : c.tx.length === 4 ? 'Calculateur 29 bits ' + c.rx : base;
    }
  } finally { if (!E.mort) await v.retablir(); }
  return trouves;
}
