// Valise de diagnostic : chaque calculateur un par un, comme un outil de garage.
//  - identification (références, versions) : lecture seule ;
//  - défauts : lecture et effacement (après confirmation) ;
//  - valeurs constructeur : base OBDb (github.com/OBDb, licence CC BY-SA 4.0), reprise d'OBD iCar Pro, lecture seule ;
//  - tests d'actionneurs : boîtier habitacle Renault / Dacia « T4 » (Clio 4, Captur 1…) et « C1A » (Clio 5, Sandero 3…),
//    recettes d'OBD iCar Pro (définitions DDT). Le boîtier est identifié avant toute commande ; arrêt automatique ;
//    les tests risqués (démarreur, super-condamnation, alimentations forcées, chauffage électrique) ne sont pas proposés.

import { decouper, pause } from './obd.js';
import { cibles, decoder, confirmer, famille, NOTES, demanderDefautsUds } from './calculateurs.js';
import { identRenault, T4_FOURNISSEURS, estT4, estBcm95, NRC } from './options.js';
import { LigneK, ligneKPossible } from './kline.js';

const hex2 = n => n.toString(16).toUpperCase().padStart(2, '0');
const hexs = a => Array.from(a, hex2).join('');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => (s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const refus = c => c == null ? 'pas de réponse' : c === -1 ? 'réponse illisible' : NRC[c] || 'refus (code ' + hex2(c) + ')';

// ---------- base OBDb ----------
const cache = {};
const json = u => cache[u] || (cache[u] = fetch(u).then(r => { if (!r.ok) throw new Error('base constructeur introuvable'); return r.json(); })
  .catch(e => { delete cache[u]; throw e; }));
export const indexModeles = () => json('data/obdb/index.json');
const fichier = nom => json('data/obdb/' + encodeURIComponent(nom) + '.json');

// modèle deviné d'après le VIN (mêmes règles qu'OBD iCar Pro)
const VIN_MODELE = [[/^VF1[BCLS]R/, 'Clio III'], [/^VF1(5R|BH|RH|R[0-9]{2}H)/, 'Clio'], [/^VF1(RJA|BJA)/, 'Clio V'], [/^VF1[BCLK][MZ]/, 'Megane'],
  [/^VF1(CN|JN|CE)/, 'Twingo'], [/^VF1(J[0-9]R|R8)/, 'Captur'], [/^UU1(DJ|5S|BS|4S)/, 'Sandero'], [/^UU1HS/, 'Duster'], [/^KNAB/, 'Picanto'], [/^KNAD/, 'Rio']];
const VW_MODELE = { '1J': 'Golf', '1K': 'Golf', '5K': 'Golf', AU: 'Golf', CD: 'Golf', '9N': 'Polo', AW: 'Polo', '6R': 'Polo V', '3C': 'Passat', '5N': 'Tiguan',
  '1T': 'Touran', '7L': 'Touareg', '7P': 'Touareg', AA: 'Up', '13': 'Scirocco', '7M': 'Sharan', '3H': 'Arteon', A1: 'T Roc', C1: 'T Cross', '2H': 'Amarok',
  '7H': 'T5', '7J': 'T6 Transporter', SY: 'Crafter', '9C': 'New Beetle', '1C': 'New Beetle' };
export function modeleDuVin(vin, marque){
  const v = String(vin || '').toUpperCase();
  if (norm(marque) === 'volkswagen') return v.slice(3, 6) === 'ZZZ' && VW_MODELE[v.slice(6, 8)] || null;
  return VIN_MODELE.find(([re]) => re.test(v))?.[1] || null;
}
export function anneeDuVin(vin){
  const c = String(vin || '').toUpperCase()[9]; if (!c) return null;
  const L = 'ABCDEFGHJKLMNPRSTVWXY', i = L.indexOf(c), max = new Date().getFullYear() + 1;
  const cands = i >= 0 ? [1980 + i, 2010 + i] : /[1-9]/.test(c) ? [2000 + +c, 2030 + +c] : [];
  return cands.filter(y => y <= max).pop() || null;
}
const applicable = (c, annee) => {
  const f = c.filter; if (!f || !annee) return true;
  if (f.from != null && f.to != null){ if (f.from < f.to ? annee >= f.from && annee <= f.to : annee >= f.from || annee <= f.to) return true; }
  else if (f.to != null){ if (annee <= f.to) return true; }
  else if (f.from != null){ if (annee >= f.from) return true; }
  return !!f.years?.includes(annee);
};
export async function marqueBase(marque){
  const idx = await indexModeles(), n = norm(marque);
  return Object.keys(idx).find(k => norm(k) === n) || Object.keys(idx).find(k => n && (norm(k).startsWith(n) || n.startsWith(norm(k)))) || null;
}

// ---------- décodage d'une mesure (règles du décodeur de référence OBDb) ----------
const UNITES = { celsius: ['°C'], fahrenheit: ['°C', v => (v - 32) * 5 / 9], volts: ['V'], percent: ['%'], degrees: ['°'], rpm: ['tr/min'],
  kilometersPerHour: ['km/h'], kilometers: ['km'], newtonMeters: ['N·m'], milliseconds: ['ms'], bars: ['bar'], kilopascal: ['kPa'], amps: ['A'],
  millivolts: ['mV'], psi: ['bar', v => v * 0.0689476], milliamps: ['mA'], millimeters: ['mm'], seconds: ['s'], liters: ['L'], ampereHours: ['Ah'],
  metersPerSecondSquared: ['m/s²'], kilowattHours: ['kWh'], minutes: ['min'], kilowatts: ['kW'], hours: ['h'], watts: ['W'], gramsPerSecond: ['g/s'],
  gravity: ['g'], ohms: ['Ω'], meters: ['m'], milliohms: ['mΩ'], miles: ['km', v => v * 1.609344], megaohms: ['MΩ'], centimeters: ['cm'],
  hertz: ['Hz'], kiloohms: ['kΩ'], milligramsPerStroke: ['mg/cp'], gallons: ['L', v => v * 3.78541], gramsPerLiter: ['g/L'], kilogramsPerHour: ['kg/h'],
  kilowattHoursPer100Kilometers: ['kWh/100 km'], radians: ['rad'], milesPerHour: ['km/h', v => v * 1.609344], litersPerHour: ['L/h'],
  kilowattHoursPer100Miles: ['kWh/100 km', v => v / 1.609344], metersPerSecond: ['m/s'] };
const BOOLEENS = { offon: ['Arrêt', 'Marche'], onoff: ['Arrêt', 'Marche'], noyes: ['Non', 'Oui'], yesno: ['Non', 'Oui'] };
const nombre = v => Number.isInteger(v) ? v.toLocaleString('fr-FR') : v.toLocaleString('fr-FR', { maximumFractionDigits: Math.abs(v) >= 100 ? 1 : 2 });
function brut(d, f){
  const bix = f.bix || 0, len = f.len || 8;
  if (bix + len > d.length * 8) return undefined;
  if (f.blsb && len > 8){ const s = bix >> 3, n = (len + 7) >> 3; d = d.slice(); d.splice(s, n, ...d.slice(s, s + n).reverse()); }
  let r = 0;
  for (let i = bix; i < bix + len; i++) r = r * 2 + ((d[i >> 3] >> (7 - (i & 7))) & 1);
  return r;
}
export function mesure(d, f){
  let r = brut(d, f);
  if (r === undefined) return undefined;
  if (f.map) return f.map[String(r)] != null ? { v: String(f.map[String(r)]) } : null;
  if (f.unit === 'hex') return { v: r.toString(16).toUpperCase() };
  const len = f.len || 8;
  if (f.sign && r >= 2 ** (len - 1)) r -= 2 ** len;
  let v = r * (f.mul ?? 1) / (f.div ?? 1) + (f.add ?? 0);
  const mn = f.min ?? 0;
  if (f.max != null && f.max > mn) v = Math.max(mn, Math.min(v, f.max));
  if (f.nullmin != null && v <= f.nullmin + 1e-9) return null;
  if (f.nullmax != null && v >= f.nullmax - 1e-9) return null;
  if (BOOLEENS[f.unit]) return { v: BOOLEENS[f.unit][v ? 1 : 0] };
  const u = UNITES[f.unit];
  if (u){ if (u[1]) v = u[1](v); return { v: nombre(v), u: u[0] }; }
  return { v: nombre(v) };
}
export const GROUPES = { Engine: 'Moteur', Battery: 'Batterie', Transmission: 'Boîte de vitesses', Movement: 'Mouvement', Tires: 'Pneus', Fuel: 'Carburant',
  Trips: 'Trajets et compteurs', Control: 'Aides à la conduite', Climate: 'Climatisation', ECU: 'Calculateur', DTCs: 'Défauts', Doors: 'Portes et ouvrants',
  Lights: 'Éclairage', Orientation: 'Orientation', Drivetrain: 'Transmission', Seatbelts: 'Ceintures', 'Cruise control': 'Régulateur', Electrical: 'Électricité',
  Stats: 'Statistiques', Emissions: 'Émissions', Fluids: 'Liquides', Clocks: 'Horloges', GPS: 'GPS', Brakes: 'Freins', Details: 'Détails',
  Suspension: 'Suspension', Windows: 'Vitres', Monitors: 'Moniteurs', Keys: 'Clés', '': 'Divers' };

// ---------- calculateurs de la voiture ----------
const rxDe = c => c.r || (c.h.length > 3 ? '' : (parseInt(c.h, 16) + 8).toString(16).toUpperCase().padStart(3, '0'));
const cleCalc = (tx, rx, ext, c = {}) => `${tx}|${rx}|${ext || ''}|${c.tst || ''}|${c.pri || ''}`;
// états de carrosserie par marque (portes, feux, ceintures…), base OBDb triée par OBD iCar Pro ; noms traduits en français
const carrosserie = () => json('data/obdb/body.json').catch(() => null);
// liste des calculateurs (adresses connues de la marque + celles de la base du modèle), avec leurs mesures constructeur
export async function calculateursValise(marque, fichierModele, annee){
  const liste = [{ tx: '7E0', rx: '7E8', ext: '', id: '7E0', nom: 'Moteur' }, ...await cibles(marque)].map(c => ({ ...c, mesures: [] }));
  const index = new Map(liste.map(c => [cleCalc(c.tx, c.rx, c.ext, c), c]));
  const body = await carrosserie();
  const fr = s => !body ? s : { ...s, n: body.fr[s.p + '|' + s.n] || body.fr[s.n] || s.n,
    f: s.f.map ? { ...s.f, map: Object.fromEntries(Object.entries(s.f.map).map(([k, v]) => [k, body.map[v] || v])) } : s.f };
  const vus = new Set();
  const ajouter = c => {
    if (c.proto || c.h.length < 3 || c.h.length > 4 || c.h === '7DF' || !/^2[12]/.test(c.q) || !applicable(c, annee)) return;
    const rx = rxDe(c), k = cleCalc(c.h, rx, c.eax, c);
    if (vus.has(k + c.q)) return;
    vus.add(k + c.q);
    // même calculateur avec une autre adresse de réponse dans la base : on garde celle de la marque
    let calc = index.get(k) || (c.h.length === 3 && liste.find(x => x.tx === c.h && (x.ext || '') === (c.eax || '')));
    if (!calc){
      calc = { tx: c.h, rx, ext: c.eax || '', id: c.h + (c.eax ? '.' + c.eax : '') + (c.h.length > 3 && rx ? '/' + rx : ''), nom: 'Calculateur ' + (c.eax || c.h),
        ...(c.tst ? { tst: c.tst } : {}), ...(c.pri ? { pri: c.pri } : {}), mesures: [] };
      liste.push(calc); index.set(k, calc);
    }
    calc.mesures.push({ ...c, s: c.s.map(fr) });
  };
  if (fichierModele) for (const c of (await fichier(fichierModele)).c) ajouter(c);
  if (body && marque){
    let l = body.makes[Object.keys(body.makes).find(k => norm(k) === norm(marque) || norm(marque).startsWith(norm(k) + ' ')) || ''];
    for (let i = 0; typeof l === 'string' && i < 4; i++) l = body.makes[l];
    if (Array.isArray(l)) for (const c of l) ajouter(c);
  }
  return liste;
}

// valeurs les plus utiles, lues en quelques secondes au lieu de toutes (148 demandes pour la boîte EDC d'une Clio) :
// températures d'embrayage et d'huile, points de léchage, launch control, usure, suralimentation, batterie, entretien
export const ESSENTIEL = new RegExp('^(Température (embrayage|d\'embrayage|d\'huile|huile de boîte|liquide de refroidissement|d\'eau$|du calculateur$|de l\'onduleur$|moyenne de la batterie)'
  + '|Point de léchage|Usure embrayage|Nombre de launch control|Compteur d\'usure|Pression de suralimentation( réelle)?$|Pression d\'huile( moteur)?$'
  + '|État de santé(?! de la cellule)|État de charge|Kilomètres restants|Jours restants|Distance avant (vidange|révision)|Charge en suie|Masse de suie|Suies dans|Tension batterie)', 'i');
export const essentiels = c => c.mesures.filter(m => m.s.some(s => ESSENTIEL.test(s.n)));

// ---------- dialogue avec un calculateur ----------
const IDENT_UDS = [['F187', 'Référence pièce'], ['F18A', 'Fournisseur'], ['F191', 'Référence matériel'], ['F189', 'Version logiciel'],
  ['F194', 'Logiciel fournisseur'], ['F195', 'Version logiciel fournisseur'], ['F197', 'Nom du système'], ['F18C', 'Numéro de série'], ['F18B', 'Date de fabrication']];
const lisible = a => a.length && a.filter(c => c >= 0x20 && c < 0x7F).length >= a.length * 0.8;
const texte = a => lisible(a) ? Array.from(a, c => c >= 0x20 && c < 0x7F ? String.fromCharCode(c) : '').join('').trim() : hexs(a);

export class Calculateur {
  constructor(v, c, journal = () => {}){ this.v = v; this.c = c; this.journal = journal; this.session = null; }
  async ici(c = this.c){ await this.v.adresser(c.tx || c.h, c.rx ?? rxDe(c), c.ext ?? c.eax ?? '', c); }
  async demander(req, delai = 2500){ await this.ici(); return this.v.demander(req, delai); }
  // répond-il ? (présence du calculateur)
  async present(marque = ''){
    let r = await this.demander('3E00', 1200) || await this.demander('1003', 1500);
    // anciens calculateurs KWP (Renault, Nissan, PSA) : ne répondent qu'après ouverture de leur session
    if (!r && /^(renault|nissan|smart|psa)$/.test(famille(marque))){ r = await this.demander('10C0', 1500); if (r?.ok) await this.demander('1081', 1500); }
    return !!r;
  }
  async identifier(){
    const lignes = [];
    for (const [did, nom] of IDENT_UDS){
      const r = await this.demander('22' + did, 1500);
      if (r?.ok && r.ok.length > 3){ const t = texte(r.ok.slice(3)); if (t) lignes.push([nom, t]); }
      else if (r === null && !lignes.length) break; // personne à cette adresse
    }
    if (lignes.length) return lignes;
    // certains calculateurs ne s'identifient qu'en session de diagnostic (Renault : 10 C0)
    for (const [s, fin] of [['10C0', '1081'], ['1003', '1001']]){
      const x = await this.demander(s, 2000);
      if (x?.ok){ this.session = s.slice(2); this.fin = fin; break; }
    }
    // calculateurs Renault plus anciens (KWP2000 sur CAN) : identification 21 80
    const r = await this.demander('2180', 2500);
    const id = r?.ok ? identRenault(r.ok) : null;
    if (id) return [['Référence Renault', id.ref], ['Fournisseur', id.fournisseur], ['Version diag', String(id.diag)], ['Matériel', id.materiel], ['Logiciel', id.logiciel]];
    const k = await this.demander('1A80', 2500);
    if (k?.ok && k.ok.length > 2) return [['Identification', texte(k.ok.slice(2))]];
    if (!r && !k) throw new Error('Ce calculateur ne répond pas (absent de cette voiture, ou contact coupé).');
    return [];
  }
  async defauts(){
    await this.ici();
    let { r, q: qUds } = await demanderDefautsUds(this.v, 2500), type = this.c.maison ? 'bmw' : 'uds';
    if (!r) throw new Error('Ce calculateur ne répond pas (absent de cette voiture, ou contact coupé).');
    if (!r.ok && !this.c.maison){
      for (const [q, t] of [['1802FF00', 'kwp'], ['17FF00', 'kwp']]){ const k = await this.demander(q, 2500); if (k?.ok){ r = k; type = t; break; } }
    }
    if (!r.ok) throw new Error('Lecture des défauts refusée : ' + refus(r.refus) + '.');
    this.type = type;
    const codes = decoder(r.ok, type);
    return codes.length ? confirmer(this.v, this.c, type === 'kwp' ? (r.ok[0] === 0x58 ? '1802FF00' : '17FF00') : qUds, type, codes) : codes;
  }
  async effacer(){
    const r = await this.demander(this.type === 'kwp' ? '14FF00' : '14FFFFFF', 5000);
    if (!r?.ok) throw new Error('Effacement refusé : ' + refus(r?.refus) + '.');
  }
  // lit une commande OBDb → [{ n, g, v, u }] ou null
  async lire(cmd){
    if (cmd.din && this.session !== cmd.din){ await this.demander('10' + cmd.din, 2000); this.session = cmd.din; this.fin = cmd.dout ? '10' + cmd.dout : '1001'; }
    const r = await this.demander(cmd.q, cmd.tmo ? Math.min(4000, parseInt(cmd.tmo, 16) * 4 + 1000) : 1500);
    if (!r?.ok) return r ? [] : null;
    const d = r.ok.slice(1 + (cmd.q.length - 2) / 2), sortie = [];
    for (const s of cmd.s){ const m = mesure(d, s.f); if (m != null) sortie.push({ n: s.n, g: s.p || '', ...m }); }
    return sortie;
  }
  async terminer(){
    if (this.session){ await this.demander(this.fin || '1001', 1500).catch(() => {}); this.session = null; this.fin = null; }
    await this.v.retablir();
  }
}

// ---------- tests d'actionneurs : boîtier habitacle Renault / Dacia ----------
// T4 : 30 <id> <cmd> [param] ; 00 = impulsion, 20 = maintenu, 11 = arrêt. C1A : 2F <DID> 03 <état>, arrêt 2F <DID> 00.
const T4 = [
  { id: 0x08, p: '02', n: 'Feux de détresse', g: 'Éclairage', hold: true, cle: 'FL' },
  { id: 0x08, p: '00', n: 'Clignotant gauche', g: 'Éclairage', hold: true, cle: 'FL' },
  { id: 0x08, p: '01', n: 'Clignotant droit', g: 'Éclairage', hold: true, cle: 'FL' },
  { id: 0x25, n: 'Feux stop', g: 'Éclairage', hold: true },
  { id: 0x21, n: 'Plafonnier', g: 'Éclairage', hold: true },
  { id: 0x01, p: '00', n: 'Verrouiller les portes', g: 'Portes et vitres', confirm: 'Garde les clés sur toi.' },
  { id: 0x01, p: '01', n: 'Déverrouiller les portes', g: 'Portes et vitres' },
  { id: 0x18, n: 'Déverrouiller la porte conducteur', g: 'Portes et vitres' },
  { id: 0x05, n: 'Ouvrir le coffre', g: 'Portes et vitres' },
  { id: 0x15, n: 'Fermer toutes les vitres', g: 'Portes et vitres', hold: true, max: 8000, confirm: 'Vérifie que rien ni personne n\'est dans l\'encadrement des vitres. « Tout arrêter » coupe immédiatement.' },
  { id: 0x16, n: 'Bloquer les vitres arrière (sécurité enfants)', g: 'Portes et vitres', hold: true, max: 30000 },
  { id: 0x09, n: 'Essuie-glace avant', g: 'Essuie-glaces et dégivrage', hold: true, max: 6000, confirm: 'Mouille d\'abord le pare-brise pour ne pas le rayer.' },
  { id: 0x06, n: 'Lunette arrière dégivrante', g: 'Essuie-glaces et dégivrage', hold: true, max: 30000 },
  { id: 0x12, n: 'Pare-brise chauffant côté conducteur', g: 'Essuie-glaces et dégivrage', hold: true, max: 20000 },
  { id: 0x13, n: 'Pare-brise chauffant côté passager', g: 'Essuie-glaces et dégivrage', hold: true, max: 20000 },
  { id: 0x38, n: 'Pare-brise chauffant (tout)', g: 'Essuie-glaces et dégivrage', hold: true, max: 20000 },
  { id: 0x17, p: '01', n: 'Autoriser les lève-vitres sans contact', g: 'Portes et vitres', hold: true, max: 60000 },
  { id: 0x04, n: 'Témoin de verrouillage', g: 'Témoins', hold: true },
  { id: 0x07, n: 'Témoin de lunette arrière', g: 'Témoins', hold: true },
];
const C1A = [
  { did: '6290', s: '03', n: 'Feux de détresse', g: 'Éclairage', hold: true, cle: 'FL' },
  { did: '6290', s: '02', n: 'Clignotant gauche', g: 'Éclairage', hold: true, cle: 'FL' },
  { did: '6290', s: '01', n: 'Clignotant droit', g: 'Éclairage', hold: true, cle: 'FL' },
  { did: '6177', s: '80', n: 'Feux stop', g: 'Éclairage', hold: true },
  { did: '6178', s: '80', n: 'Troisième feu stop', g: 'Éclairage', hold: true },
  { did: '6179', s: '80', n: 'Antibrouillard arrière', g: 'Éclairage', hold: true },
  { did: '6163', s: '80', n: 'Plafonnier', g: 'Éclairage', hold: true },
  { did: '6166', s: '80', n: 'Éclairage du coffre', g: 'Éclairage', hold: true },
  { did: '6164', s: '80', n: 'Plafonnier avant', g: 'Éclairage', hold: true },
  { did: '6165', s: '80', n: 'Plafonnier arrière', g: 'Éclairage', hold: true },
  { did: '6162', s: '06', n: 'Éclairage d\'ambiance', g: 'Éclairage', hold: true },
  { did: '6063', s: '80', n: 'Lave-projecteurs', g: 'Essuie-glaces et dégivrage', hold: true, max: 1500 },
  { did: '4027', s: '80', n: 'Verrouiller les portes', g: 'Portes et vitres', confirm: 'Garde les clés sur toi.' },
  { did: '4027', s: '00', n: 'Déverrouiller les portes', g: 'Portes et vitres' },
  { did: '402A', s: '00', n: 'Déverrouiller la porte conducteur', g: 'Portes et vitres' },
  { did: '6291', s: '80', n: 'Ouvrir le coffre', g: 'Portes et vitres' },
  { did: '6175', s: '01', n: 'Fermer toutes les vitres', g: 'Portes et vitres', hold: true, max: 8000, confirm: 'Vérifie que rien ni personne n\'est dans l\'encadrement des vitres. « Tout arrêter » coupe immédiatement.' },
  { did: '6169', s: '80', n: 'Rabattre les rétroviseurs', g: 'Portes et vitres', hold: true, max: 8000 },
  { did: '625A', s: '06', n: 'Essuie-glace avant', g: 'Essuie-glaces et dégivrage', hold: true, max: 6000, confirm: 'Mouille d\'abord le pare-brise pour ne pas le rayer.' },
  { did: '61C1', s: '80', n: 'Essuie-glace arrière', g: 'Essuie-glaces et dégivrage', hold: true, max: 6000 },
  { did: '6343', s: '80', n: 'Lave-glace avant', g: 'Essuie-glaces et dégivrage', hold: true, max: 1500 },
  { did: '6344', s: '80', n: 'Lave-glace arrière', g: 'Essuie-glaces et dégivrage', hold: true, max: 1500 },
  { did: '6161', s: '80', n: 'Lunette arrière dégivrante', g: 'Essuie-glaces et dégivrage', hold: true, max: 30000 },
  { did: '6160', s: '80', n: 'Pare-brise chauffant côté conducteur', g: 'Essuie-glaces et dégivrage', hold: true, max: 20000 },
  { did: '615F', s: '80', n: 'Pare-brise chauffant côté passager', g: 'Essuie-glaces et dégivrage', hold: true, max: 20000 },
  { did: '6259', s: '02', n: 'Témoin de verrouillage', g: 'Témoins', hold: true },
  { did: '6024', s: '02', n: 'Témoin de sécurité enfants', g: 'Témoins', hold: true },
  { did: '60D1', s: '80', n: 'Témoin Stop & Start', g: 'Témoins', hold: true },
];
T4.forEach((c, i) => { c.k = 't' + i; c.cle ||= c.k; });
C1A.forEach((c, i) => { c.k = 'c' + i; c.cle ||= c.k; });
const C1A_DIAGS = [90, 91, 144, 145, 148, 152];

// États en direct du boîtier T4 (lecture seule). Positions des bits : base DDT « T4_VS_BCM SW13 diag 5 », reprise d'iCar Pro.
// [requête, octet (1 = premier), décalage depuis le bit de poids fort, nom]
const T4_ETATS = [
  ['Portes', [['2121', 3, 0, 'Porte conducteur ouverte'], ['2121', 3, 1, 'Porte passager ouverte'], ['2121', 3, 2, 'Porte arrière gauche ouverte'],
    ['2121', 3, 3, 'Porte arrière droite ouverte'], ['2121', 3, 4, 'Coffre ouvert'], ['212B', 5, 0, 'Capot ouvert'],
    ['2125', 3, 0, 'Conducteur verrouillé'], ['2125', 3, 1, 'Passager verrouillé'], ['2125', 3, 2, 'Arrière gauche verrouillé'],
    ['2125', 3, 3, 'Arrière droit verrouillé'], ['2125', 3, 4, 'Coffre verrouillé'], ['2125', 4, 0, 'Super-condamnation'],
    ['2125', 5, 0, 'Sécurité enfants arrière gauche'], ['2125', 5, 1, 'Sécurité enfants arrière droite'],
    ['2121', 5, 2, 'Bouton de verrouillage'], ['2121', 5, 0, 'Bouton du coffre'], ['2121', 11, 0, 'Témoin de verrouillage']]],
  ['Éclairage', [['211D', 3, 0, 'Commodo : position'], ['211D', 3, 1, 'Commodo : croisement'], ['211D', 3, 2, 'Commodo : route'],
    ['211D', 3, 3, 'Commodo : antibrouillard avant'], ['211D', 3, 4, 'Commodo : antibrouillard arrière'],
    ['215A', 3, 2, 'Commodo : clignotant gauche'], ['215A', 3, 1, 'Commodo : clignotant droit'], ['215A', 3, 3, 'Bouton des warnings'],
    ['215A', 3, 5, 'Clignotant gauche allumé'], ['215A', 3, 6, 'Clignotant droit allumé'], ['212C', 3, 2, 'Feux stop allumés'], ['2111', 3, 0, 'Plafonnier allumé']]],
  ['Essuyage et dégivrage', [['214A', 3, 0, 'Lave-glace avant'], ['214A', 3, 2, 'Commodo : essuie-glace arrière'], ['214A', 3, 4, 'Lave-glace arrière'],
    ['214A', 3, 1, 'Essuie-glace avant au repos'], ['214A', 3, 3, 'Essuie-glace arrière au repos'],
    ['214A', 6, 0, 'Essuie-glace avant en marche'], ['214A', 6, 1, 'Essuie-glace arrière en marche'],
    ['2114', 3, 0, 'Bouton de lunette arrière'], ['2114', 3, 4, 'Lunette arrière en chauffe']]],
  ['Conduite', [['212C', 3, 0, 'Pédale de frein (contact 1)'], ['212C', 3, 1, 'Pédale de frein (contact 2)'],
    ['212A', 3, 0, 'Embrayage enfoncé à fond'], ['212A', 3, 1, 'Embrayage enfoncé (début)'], ['214B', 3, 1, 'Marche arrière']]],
];
const T4_ETATS_REQ = ['2121', '2125', '211D', '215A', '214A', '2114', '212C', '212A', '214B', '212B', '2111', '210C', '2174'];

// États en direct du boîtier BCM95 (Mégane 3, Scénic 3), lecture seule. Positions DDT (octet, décalage depuis le poids fort),
// identiques dans les 17 définitions Renault BCM95_SW6 à BCM95_SW25 et BCMX95 (comparées le 2026-12-23).
const BCM95_ETATS = [
  ['Portes', [['2161', 3, 0, 'Porte conducteur ouverte'], ['2161', 3, 1, 'Porte passager ouverte'], ['2161', 3, 2, 'Porte arrière gauche ouverte'],
    ['2161', 3, 3, 'Porte arrière droite ouverte'], ['2161', 3, 5, 'Hayon ouvert'], ['2161', 4, 2, 'Bouton de verrouillage'],
    ['2161', 4, 5, 'Sécurité enfants arrière gauche'], ['2161', 4, 6, 'Sécurité enfants arrière droite'], ['2161', 6, 3, 'Témoin de verrouillage']]],
  ['Éclairage', [['215F', 3, 1, 'Commodo : position'], ['215F', 3, 2, 'Commodo : croisement'], ['215F', 3, 3, 'Commodo : feux automatiques'],
    ['215F', 3, 4, 'Commodo : route'], ['215F', 3, 5, 'Commodo : appel de phares'], ['215F', 3, 6, 'Commodo : antibrouillard avant'],
    ['215F', 3, 7, 'Commodo : antibrouillard arrière'], ['215F', 5, 0, 'Commodo : clignotant gauche'], ['215F', 4, 7, 'Commodo : clignotant droit'],
    ['2162', 3, 1, 'Bouton des warnings'], ['2162', 3, 2, 'Clignotant gauche allumé'], ['2162', 3, 3, 'Clignotant droit allumé'], ['216B', 3, 0, 'Plafonnier allumé']]],
  ['Essuyage', [['215F', 4, 1, 'Commodo : essuie-glace intermittent'], ['215F', 4, 2, 'Commodo : essuie-glace lent'], ['215F', 4, 3, 'Commodo : essuie-glace rapide'],
    ['215F', 4, 6, 'Commodo : essuie-glace arrière'], ['2163', 3, 0, 'Lave-glace avant'], ['2164', 3, 0, 'Lave-glace arrière'],
    ['2164', 3, 1, 'Essuie-glace arrière en marche'], ['2164', 3, 4, 'Pluie détectée']]],
  ['Conduite', [['2167', 3, 5, 'Pédale de frein (feux stop)'], ['2167', 3, 4, 'Pédale de frein (contact 2)'], ['2167', 3, 1, 'Embrayage enfoncé à fond'],
    ['2167', 3, 2, 'Embrayage enfoncé (début)'], ['2167', 3, 0, 'Bouton de démarrage']]],
];
// 22 80 00 : tension × 0,078 V ; 22 80 02 : température extérieure − 40 °C ; 21 65 : vitesse sur 2 octets ÷ 100 (km/h)
const BCM95_ETATS_REQ = ['2161', '215F', '2162', '216B', '2163', '2164', '2167', '228000', '228002', '2165'];
const bit = (b, octet, dec) => b && b.length >= octet ? (b[octet - 1] & (0x80 >> dec) ? 1 : 0) : null;

// Animations lumineuses sur le boîtier T4 (reprises d'iCar Pro) : clignotants, feux stop, plafonnier, témoins, verrouillage.
const K4 = { G: 'G', D: 'D', B: 'B', STOP: 0x25, PLAF: 0x21, TV: 0x04, TL: 0x07, LOCK: 'LOCK', UNLOCK: 'UNLOCK' };
const pas = (ids, s) => ({ ids, s });
export const ANIMATIONS = [
  { n: 'Discothèque', d: 'Clignotants, feux stop, plafonnier et témoins en folie', repeat: 6, steps: [
    pas([K4.G, K4.PLAF], 0.35), pas([K4.D, K4.STOP], 0.35), pas([K4.B, K4.TV], 0.35), pas([K4.PLAF, K4.STOP, K4.TL], 0.35), pas([], 0.25)] },
  { n: 'Clin d\'œil', d: 'La voiture fait un clin d\'œil', repeat: 2, steps: [pas([K4.G], 0.5), pas([], 0.3), pas([K4.G], 0.5), pas([], 0.8)] },
  { n: 'Alerte', d: 'Warnings et feux stop en rafale', repeat: 10, steps: [pas([K4.B, K4.STOP], 0.3), pas([], 0.3)] },
  { n: 'Ping-pong', d: 'Les clignotants se renvoient la balle', repeat: 8, steps: [pas([K4.G], 0.45), pas([K4.D], 0.45)] },
  { n: 'Chenillard', d: 'Chaque lumière à tour de rôle', repeat: 4, steps: [K4.G, K4.PLAF, K4.D, K4.STOP, K4.TV].map(k => pas([k], 0.35)).concat([pas([], 0.2)]) },
  { n: 'Freinage d\'urgence', d: 'Feux stop qui flashent puis warnings', repeat: 1, steps: [
    ...Array.from({ length: 6 }, () => [pas([K4.STOP], 0.15), pas([], 0.15)]).flat(), pas([K4.STOP, K4.B], 2.5), pas([], 0.3)] },
  { n: 'Plafonnier fou', d: 'L\'habitacle s\'allume et s\'éteint', repeat: 6, steps: [pas([K4.PLAF], 0.3), pas([], 0.3), pas([K4.PLAF, K4.TV], 0.5), pas([], 0.3)] },
  { n: 'Clac clac', d: 'Verrouille et déverrouille en rythme', repeat: 2, confirm: 'Les portes vont se verrouiller puis se déverrouiller : garde les clés sur toi.',
    steps: [pas([K4.LOCK, K4.TV, K4.B], 1.0), pas([K4.UNLOCK], 1.0)] },
  { n: 'Bienvenue', d: 'Déverrouille, plafonnier et warnings qui saluent', repeat: 1, steps: [
    pas([K4.UNLOCK, K4.PLAF], 0.6), pas([K4.B, K4.PLAF], 0.5), pas([K4.PLAF], 0.4), pas([K4.B, K4.PLAF], 0.5), pas([K4.PLAF], 2), pas([], 0.3)] },
  { n: 'Bonne nuit', d: 'Les lumières s\'éteignent une à une, puis ça verrouille', repeat: 1, confirm: 'À la fin, les portes se verrouillent : garde les clés sur toi.', steps: [
    pas([K4.PLAF, K4.STOP, K4.B, K4.TL], 1.2), pas([K4.PLAF, K4.STOP, K4.TL], 0.8), pas([K4.PLAF, K4.TL], 0.8), pas([K4.PLAF], 0.8), pas([], 0.4), pas([K4.LOCK, K4.TV], 1.2)] },
];
export const actionneursPossibles = (marque, c) => c.tx === '745' && !c.ext && /^(renault|dacia)/.test(norm(marque));

export class Actionneurs {
  constructor(v, journal = () => {}){ this.v = v; this.journal = journal; this.on = new Map(); this.famille = null; this.timer = null; }
  async demander(req, delai = 3000){ await this.v.adresser('745', '765'); return this.v.demander(req, delai); }
  // ouvre la session, identifie le boîtier ; renvoie { famille, verifie, lignes, commandes }
  async entrer(){
    let r = await this.demander('10C0', 2000);
    if (!r) throw new Error('Le boîtier habitacle ne répond pas (adresse 745). Contact mis ?');
    if (!r.ok){
      r = await this.demander('1003', 2000);
      if (!r?.ok) throw new Error('Le boîtier habitacle refuse la session de diagnostic : ' + refus(r?.refus) + (r?.refus === 0x33 ? ' (sans doute la passerelle de sécurité des Renault récentes)' : '') + '. Rien n\'a été envoyé.');
    }
    const id = (await this.demander('2180', 3000))?.ok, t4 = id ? identRenault(id) : null;
    let info;
    if (t4){
      // version exacte exigée : un boîtier d'un autre modèle (Mégane 3, Laguna 3, Kadjar…) a parfois le même fournisseur et la même
      // version diag qu'un T4, mais ses numéros de commande désignent d'autres sorties
      if (estT4(t4)) info = { famille: 'T4', verifie: true, commandes: T4,
        lignes: [['Boîtier', 'T4 ' + T4_FOURNISSEURS[t4.fournisseur]], ['Référence Renault', t4.ref], ['Version diag', String(t4.diag)], ['Logiciel', t4.logiciel]] };
      // Mégane 3 / Scénic 3 : états en direct seulement, aucune commande (recettes d'actionneurs non vérifiées pour ce boîtier)
      else if (estBcm95(t4)) info = { famille: 'BCM95', verifie: true, commandes: [],
        lignes: [['Boîtier', 'BCM95 (Mégane 3, Scénic 3)'], ['Référence Renault', t4.ref], ['Version diag', String(t4.diag)], ['Logiciel', t4.logiciel + ' version ' + t4.version]] };
      else throw new Error(`Boîtier habitacle inconnu (diag ${t4.diag}, fournisseur ${t4.fournisseur}, logiciel ${t4.logiciel}) : par sécurité, aucune commande ne sera envoyée.`);
    } else {
      const rd = async did => { const x = await this.demander('22' + did, 3000); return x?.ok && x.ok.length > 3 ? x.ok.slice(3) : null; };
      const dv = await rd('F1A0');
      if (!dv) throw new Error('Identification du boîtier habitacle illisible : par sécurité, aucune commande ne sera envoyée.');
      const txt = async did => { const a = await rd(did); return a ? texte(a) : '?'; };
      info = { famille: 'C1A', verifie: C1A_DIAGS.includes(dv[0]), commandes: C1A,
        lignes: [['Boîtier', 'C1A (Clio 5, Captur 2, Sandero 3…)'], ['Référence Renault', await txt('F187')], ['Fournisseur', await txt('F18A')], ['Version diag', String(dv[0])], ['Logiciel', await txt('F194')]] };
    }
    this.famille = info.famille;
    this.journal(`# Actionneurs : boîtier ${info.famille}${info.verifie ? '' : ' (version non vérifiée)'}`);
    // maintien de la session et arrêt automatique des commandes maintenues
    let tick = 0;
    this.timer = setInterval(async () => {
      if (this.occupe) return;
      for (const [k, o] of this.on) if (Date.now() - o.t0 > (o.c.max || 15000)){ await this.arreter(k); this.surArret?.(o.c); }
      if (++tick % 2 === 0 && !this.occupe){ this.occupe = true; await this.v.elm.envoyer(this.famille === 'C1A' ? '3E00' : '3E01', 1500).catch(() => {}); this.occupe = false; }
    }, 1000);
    return info;
  }
  // lance une commande ; renvoie 'marche' (maintenue), 'fait' (impulsion) ; lève une erreur si refusée
  async lancer(c){
    if (this.famille !== 'T4' && this.famille !== 'C1A') throw new Error('Pas de commande pour ce boîtier : rien n\'a été envoyé.');
    this.occupe = true;
    try {
      if (this.on.has(c.cle)) await this.arreter(c.cle);
      let r, maintenu = !!c.hold;
      if (this.famille === 'T4'){
        r = await this.demander('30' + hex2(c.id) + (c.hold ? '20' : '00') + (c.p || ''), 4000);
        if (c.hold && r && !r.ok && r.refus !== 0x22){
          const r2 = await this.demander('30' + hex2(c.id) + '00' + (c.p || ''), 4000);
          if (r2?.ok){ r = r2; maintenu = false; }
        }
      } else {
        r = await this.demander('2F' + c.did + '03' + c.s, 4000);
        if (r?.ok && !c.hold){ await pause(700); await this.demander('2F' + c.did + '00', 3000); }
      }
      if (!r?.ok){
        const aide = r?.refus === 0x22 ? ' Essaie contact mis, moteur coupé, portes fermées.' : r?.refus === 0x12 || r?.refus === 0x31 ? ' Ta voiture n\'a sans doute pas cet équipement.'
          : this.famille === 'C1A' && (!r || r.refus === 0x33) ? ' Les Renault récentes bloquent souvent ces commandes (passerelle de sécurité).' : '';
        throw new Error(`${c.n} : ${refus(r?.refus)}.${aide}`);
      }
      if (maintenu){ this.on.set(c.cle, { c, t0: Date.now() }); return 'marche'; }
      return 'fait';
    } finally { this.occupe = false; }
  }
  async arreter(cle){
    const o = this.on.get(cle); this.on.delete(cle);
    if (!o) return;
    const c = o.c;
    await this.demander(this.famille === 'T4' ? '30' + hex2(c.id) + '11' : '2F' + c.did + '00', 3000).catch(() => {});
  }
  async toutArreter(){ for (const k of [...this.on.keys()]) await this.arreter(k); }

  // états en direct (T4) → { groupes: [[nom, [[libellé, 0|1]]]], valeurs: [[libellé, texte]] } ou null
  async etats(){
    const def = { T4: [T4_ETATS, T4_ETATS_REQ], BCM95: [BCM95_ETATS, BCM95_ETATS_REQ] }[this.famille];
    if (!def) return null;
    const [ETATS, REQ] = def, r = {};
    for (const q of REQ){
      if (!this.famille) return null;
      const x = await this.demander(q, 1500).catch(() => null);
      const id = q.slice(2); // la réponse doit porter le même numéro (1 octet en 21 xx, 2 en 22 xxxx)
      if (x?.ok && Array.from(x.ok.slice(1, 1 + id.length / 2), hex2).join('') === id) r[q] = x.ok;
    }
    const groupes = ETATS.map(([g, l]) => [g, l.filter(([q]) => r[q]).map(([q, o, d, n]) => [n, bit(r[q], o, d)]).filter(([, v]) => v != null)]).filter(([, l]) => l.length);
    const u16 = (b, i) => b && b.length >= i + 1 ? b[i - 1] * 256 + b[i] : null, valeurs = [];
    const nb = (x, d = 1) => x.toLocaleString('fr-FR', { maximumFractionDigits: d });
    if (this.famille === 'BCM95'){
      const bt = r['228000'], te = r['228002'], vi = u16(r['2165'], 3);
      if (bt?.length >= 4 && bt[3] < 0xFF) valeurs.push(['Tension batterie (vue par le boîtier)', nb(bt[3] * 0.078) + ' V']);
      if (te?.length >= 4 && te[3] < 0xFF) valeurs.push(['Température extérieure', (te[3] - 40) + ' °C']);
      if (vi != null && vi < 0xFFFF) valeurs.push(['Vitesse (vue par le boîtier)', nb(vi / 100, 0) + ' km/h']);
      return Object.keys(r).length ? { groupes, valeurs } : null;
    }
    const bat = u16(r['210C'], 3);
    if (bat != null) valeurs.push(['Tension batterie (vue par le boîtier)', (bat / 100).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' V']);
    const p = r['2174'];
    if (p) for (let w = 0; w < 4; w++){
      const pr = u16(p, 11 + 2 * w), tr = p.length >= 19 + w ? p[18 + w] : null;
      if (pr && pr < 0xFFFF) valeurs.push(['Pneu ' + (w + 1) + ' (capteur)', (pr * 7.5 / 1000).toLocaleString('fr-FR', { maximumFractionDigits: 2 }) + ' bar' + (tr != null && tr < 0xFF ? ' · ' + (tr - 30) + ' °C' : '')]);
    }
    return Object.keys(r).length ? { groupes, valeurs } : null;
  }

  // animation lumineuse (T4) ; continuer() → faux pour arrêter. Renvoie le nombre de lumières refusées.
  async animer(a, continuer = () => true){
    if (this.famille !== 'T4') return 0;
    await this.toutArreter();
    const S = { on: new Set(), fl: null, mortes: new Set() };
    const envoi = async q => !!(await this.demander(q, 3000).catch(() => null))?.ok;
    const eteindre = async k => { if (k === 'FL'){ S.fl = null; return envoi('300811'); } S.on.delete(k); return envoi('30' + hex2(k) + '11'); };
    const etape = async ids => {
      const fl = ids.includes(K4.B) || (ids.includes(K4.G) && ids.includes(K4.D)) ? '02' : ids.includes(K4.G) ? '00' : ids.includes(K4.D) ? '01' : null;
      const sorties = new Set(ids.filter(k => typeof k === 'number' && !S.mortes.has(k)));
      for (const k of [...S.on]) if (!sorties.has(k)) await eteindre(k); // seulement les changements
      if (fl !== S.fl && !S.mortes.has('FL')){
        if (!fl) await eteindre('FL');
        else if (await envoi('300820' + fl) || await envoi('300800' + fl)) S.fl = fl;
        else S.mortes.add('FL');
      }
      for (const k of sorties) if (!S.on.has(k)){
        if (await envoi('30' + hex2(k) + '20') || await envoi('30' + hex2(k) + '00')) S.on.add(k); else S.mortes.add(k);
      }
      if (ids.includes(K4.LOCK)) await envoi('30010000');
      if (ids.includes(K4.UNLOCK)) await envoi('30010001');
    };
    try {
      for (let r = 0; r < (a.repeat || 1) && continuer(); r++)
        for (const st of a.steps){
          if (!continuer()) break;
          const t0 = Date.now();
          await etape(st.ids);
          while (continuer() && Date.now() - t0 < st.s * 1000) await pause(40);
        }
    } finally {
      if (S.fl) await eteindre('FL');
      for (const k of [...S.on]) await eteindre(k);
    }
    return S.mortes.size;
  }
  async sortir(){
    clearInterval(this.timer); this.timer = null;
    try {
      await this.toutArreter();
      if (this.famille) await this.demander(this.famille === 'C1A' ? '1001' : '1081', 1500).catch(() => {});
    } finally { this.famille = null; await this.v.retablir(); }
  }
}

// ---------- tableau de bord Renault (compteur X98 / X87 / X82 : Clio 4, Captur, Twingo 3, Dacia ; CAN 743 → 763) ----------
// Bases DDT v2.4 et v8.05, reprises d'iCar Pro. Identifié avant chaque test (fournisseur GK5 ou ANC, logiciel 0062), sinon rien n'est envoyé.
// Test : 30 <id> 20 <valeur> (marche), 30 <id> 11 (arrêt), arrêt automatique.
const CLU_VDIAG = [4, 8, 12, 16, 20, 24, 28, 32, 34];
export const TESTS_COMPTEUR = [
  { id: 1, n: 'Tous les témoins', p: [1], ms: 8000 }, { id: 4, n: 'Aiguilles', p: [1], ms: 10000 }, { id: 3, n: 'Écran', p: [1, 2, 3, 4], ms: 3000 },
  { id: 2, n: 'Sons', p: [1], ms: 10000 }, { id: 5, n: 'Éclairage 25 %', p: [1], ms: 6000 }, { id: 5, n: 'Éclairage 50 %', p: [2], ms: 6000 },
  { id: 5, n: 'Éclairage 100 %', p: [4], ms: 6000 }];
export const compteurPossible = (marque, c) => c.tx === '743' && !c.ext && /^(renault|dacia)/.test(norm(marque));
export class Compteur {
  constructor(v, journal = () => {}){ this.v = v; this.journal = journal; this.ouvert = false; }
  async demander(q, d = 2500){ await this.v.adresser('743', '763'); return this.v.demander(q, d); }
  // session et identification ; renvoie { verifie, diag }
  async ouvrir(){
    const r = await this.demander('10C0', 2000);
    if (!r) throw new Error('Le tableau de bord ne répond pas (adresse 743). Contact mis ?');
    if (!r.ok) throw new Error('Le tableau de bord refuse la session de diagnostic : ' + refus(r.refus) + '. Rien n\'a été envoyé.');
    this.ouvert = true;
    const x = (await this.demander('2180', 3000))?.ok, id = x ? identRenault(x) : null;
    this.journal('# Compteur : ' + JSON.stringify(id));
    if (!id || !/^(GK5|ANC)$/.test(id.fournisseur) || id.logiciel !== '0062')
      throw new Error('Ce tableau de bord n\'est pas celui des Clio 4 / Captur / Twingo 3' + (id ? '' : ' (identification illisible)') + ' : par sécurité, rien n\'a été envoyé.');
    return { verifie: CLU_VDIAG.includes(id.diag), diag: id.diag };
  }
  // lance un test ; continuer() → faux pour arrêter avant la fin. Renvoie le nombre d'étapes acceptées.
  async tester(t, continuer = () => true){
    let faits = 0, err = null;
    for (const p of t.p){
      if (!continuer()) break;
      const r = await this.demander('30' + hex2(t.id) + '20' + hex2(p));
      if (!r?.ok){ err = r; if (t.p.length > 1 && r) continue; break; }
      faits++;
      const fin = Date.now() + t.ms; let tp = Date.now();
      while (continuer() && Date.now() < fin){ await pause(200); if (Date.now() - tp > 2000){ tp = Date.now(); await this.demander('3E01', 1500); } }
    }
    await this.demander('30' + hex2(t.id) + '11', 2000).catch(() => {});
    if (!faits) throw new Error('Le tableau de bord refuse ce test : ' + refus(err?.refus) + '. Contact mis ?');
    return faits;
  }
  async fermer(){
    try { if (this.ouvert) await this.demander('1081', 1500).catch(() => {}); }
    finally { this.ouvert = false; await this.v.retablir(); }
  }
}

// modèle choisi pour les valeurs constructeur (celui de l'onglet Valise, sinon deviné d'après le VIN)
export async function modeleValise(infos, voitureId){
  const marque = infos?.marque || '';
  const idx = await indexModeles().catch(() => null), mb = idx && await marqueBase(marque);
  let r = {}; try { r = (JSON.parse(localStorage.getItem('voyant:valise')) || {})[voitureId] || {}; } catch {}
  const modeles = mb ? idx[mb].m.filter(m => m[1]) : [];
  const devine = modeleDuVin(infos?.vin, marque);
  const choix = r.modele !== undefined ? r.modele : modeles.some(m => m[0] === devine) ? devine : '';
  const annee = r.annee || anneeDuVin(infos?.vin) || null;
  const fichier = choix ? modeles.find(m => m[0] === choix)?.[1] : mb ? idx[mb].f : null;
  return { marque: mb, modeles, choix, annee, devine: !r.modele && choix && choix === devine, fichier };
}

// ---------- interface de l'onglet ----------
export function monterValise({ etat, occuper, feuille, toast, fiche, journal }){
  const zone = document.getElementById('valiseContenu');
  const ui = { liste: null, presence: {}, choisi: null, ident: null, codes: null, valeurs: null, direct: false, act: null, actInfo: null, actOn: new Set(), msg: '', modele: null };
  const cleModele = () => 'voyant:valise';
  const reglages = () => { try { return JSON.parse(localStorage.getItem(cleModele())) || {}; } catch { return {}; } };

  async function preparer(){
    const S = etat();
    ui.modele = await modeleValise(S.infos, S.voitureId);
    ui.liste = await calculateursValise(S.infos?.marque || '', ui.modele.fichier, ui.modele.annee);
  }

  const nbMesures = c => c.mesures.reduce((a, m) => a + m.s.length, 0);
  function afficher(){
    const S = etat();
    if (!S.v){
      zone.innerHTML = `<div class="carte"><p>Connecte d'abord le boîtier pour ouvrir la valise : liste des calculateurs, identification, défauts, valeurs constructeur et tests.</p>
        <button class="bouton principal large" type="button" data-aller="diag">Aller au diagnostic</button></div>`;
      return;
    }
    if (S.v.j1939){
      zone.innerHTML = `<div class="carte"><p>Poids lourd (norme J1939) : la valise est faite pour les voitures. Les défauts de chaque calculateur du véhicule sont lus par le diagnostic, en lecture seule.</p>
        <button class="bouton principal large" type="button" data-aller="diag">Aller au diagnostic</button></div>`;
      return;
    }
    if (!ui.liste){ zone.innerHTML = '<div class="carte"><p class="note">Chargement de la base constructeur…</p></div>'; preparer().then(afficher).catch(e => { zone.innerHTML = `<div class="carte"><p class="message erreur">${esc(e.message)}</p></div>`; }); return; }
    if (ui.choisi) return afficherCalc();
    const m = ui.modele;
    const modeleHtml = m.marque ? `<div class="carte"><h2>Modèle</h2>
      <label class="champ"><span>${esc(m.marque)} : modèle pour les valeurs constructeur</span><select id="vModele">
        <option value="">Tous modèles (données générales de la marque)</option>${m.modeles.map(x => `<option value="${esc(x[0])}"${x[0] === m.choix ? ' selected' : ''}>${esc(x[0])} · ${x[2]} mesures</option>`).join('')}</select></label>
      <label class="champ"><span>Année</span><input id="vAnnee" type="number" inputmode="numeric" min="1990" max="2035" value="${esc(m.annee ?? '')}"></label>
      <p class="note">${m.devine ? 'Modèle trouvé d\'après le VIN : vérifie-le. ' : ''}L'année écarte les mesures d'autres générations.</p></div>`
      : `<div class="carte"><p class="note">Pas de valeurs constructeur pour cette marque dans la base : identification, défauts et tests restent possibles.</p></div>`;
    const lignes = ui.liste.map(c => {
      const p = ui.presence[c.id], n = nbMesures(c);
      return `<li><button type="button" data-v="ouvrir" data-id="${esc(c.id)}"${p === false ? ' class="absent"' : ''}>
        <span class="calc-nom"><b>${esc(c.nom)}</b><span class="note">${esc(c.tx)}${c.ext ? ' · ' + esc(c.ext) : ''}${n ? ` · ${n} valeur${n > 1 ? 's' : ''}` : ''}</span></span>
        ${p === true ? '<span class="pastille c0">Répond</span>' : p === false ? '<span class="pastille">Absent</span>' : ''}
        <svg><use href="#i-chevron"/></svg></button></li>`;
    }).join('');
    zone.innerHTML = modeleHtml + `<section class="bloc"><div class="titre-ligne"><h2 class="titre-bloc">Calculateurs (${ui.liste.length})</h2></div>
      <button class="bouton large" type="button" data-v="scanner"${S.occupe ? ' disabled' : ''}>Chercher ceux qui répondent</button>
      <p class="note" id="vMsg" role="status" aria-live="polite">${esc(ui.msg)}</p>
      <ul class="calcs">${lignes}</ul>
      ${NOTES[famille(S.infos?.marque)] ? `<p class="note">${esc(NOTES[famille(S.infos?.marque)])}</p>` : ''}
      ${ligneKPossible(S.infos?.marque) ? ligneKHtml(S.occupe) : ''}
      <p class="note">Valeurs constructeur : base <a href="https://github.com/OBDb" target="_blank" rel="noopener">OBDb</a> (licence CC BY-SA 4.0).</p></section>`;
  }

  const STATUT = { present: 'Présent', memorise: 'Mémorisé', attente: 'En attente' };
  function ligneKHtml(occ){
    const r = ui.ligneK;
    return `<section class="carte"><h2>Ligne K (voitures anciennes)</h2>
      <p class="note">Calculateurs qui parlent sur la broche 7 de la prise : moteur des BMW d'avant 2001, boîtier habitacle des Clio II et de certaines petites Kia / Hyundai. Lecture seule, jusqu'à 1 minute.</p>
      <button class="bouton large" type="button" data-v="lignek"${occ ? ' disabled' : ''}>Chercher sur la ligne K</button>
      <p class="note" id="vMsgK" role="status" aria-live="polite">${esc(ui.msgK || '')}</p>
      ${r ? (r.length ? r.map(x => `<h3 class="sous-titre">${esc(x.nom)} · adresse ${esc(x.a)}</h3>
        ${x.ident.length ? `<dl class="dl-voiture">${x.ident.map(([k, v]) => `<dt>${esc(k)}</dt><dd class="mono">${esc(v)}</dd>`).join('')}</dl>` : ''}
        ${x.codes == null ? '<p class="note">Codes défaut non lisibles sur ce calculateur.</p>' : x.codes.length
          ? `<ul class="liste">${x.codes.map(d => `<li><span><b class="mono">${esc(d.code)}</b> ${esc(d.titre || (d.maison ? 'Code propre à la marque' : 'Défaut'))}</span><span class="v">${STATUT[d.statut]}</span></li>`).join('')}</ul>`
          : '<p class="pret">Aucun défaut.</p>'}`).join('')
        : '<p class="note">Aucun calculateur ne répond sur la ligne K (voiture récente, ou boîtier OBD qui ne câble pas la broche 7).</p>') : ''}</section>`;
  }

  function afficherCalc(){
    const S = etat(), c = ui.choisi, marque = S.infos?.marque || '', occ = S.occupe;
    const parts = [`<button class="lien retour" type="button" data-v="retour">← Calculateurs</button>
      <div class="carte"><h2>${esc(c.nom)}</h2><p class="note">Adresse ${esc(c.tx)} → ${esc(c.rx)}${c.ext ? ' · adresse étendue ' + esc(c.ext) : ''}</p></div>`];
    parts.push(`<section class="carte"><div class="titre-ligne"><h2>Identification</h2><button class="bouton petit" type="button" data-v="ident"${occ ? ' disabled' : ''}>Lire</button></div>
      ${ui.ident ? (ui.ident.length ? `<dl class="dl-voiture">${ui.ident.map(([k, v]) => `<dt>${esc(k)}</dt><dd class="mono">${esc(v)}</dd>`).join('')}</dl>` : '<p class="note">Ce calculateur ne donne pas son identification.</p>') : '<p class="note">Références et versions du calculateur.</p>'}</section>`);
    parts.push(`<section class="carte"><div class="titre-ligne"><h2>Défauts</h2><button class="bouton petit" type="button" data-v="defauts"${occ ? ' disabled' : ''}>Lire</button></div>
      ${ui.codes ? (ui.codes.length ? `<ul class="liste">${ui.codes.map(d => {
        return `<li><span><b class="mono">${esc(d.code)}</b> ${esc(d.titre || 'Défaut')}</span><span class="v">${esc(d.statuts.map(s => ({ present: 'Présent', memorise: 'Mémorisé', attente: 'En attente' }[s])).join(', '))}</span></li>`; }).join('')}</ul>
        <button class="bouton large" type="button" data-v="effacer"${occ ? ' disabled' : ''}><svg><use href="#i-gomme"/></svg>Effacer les défauts de ce calculateur</button>` : '<p class="pret">Aucun défaut.</p>') : ''}</section>`);
    const n = nbMesures(c), ne = essentiels(c).length;
    if (n){
      const groupes = {};
      for (const x of ui.valeurs || []) (groupes[x.g] ||= []).push(x);
      parts.push(`<section class="carte"><div class="titre-ligne"><h2>Valeurs constructeur</h2>
        ${ui.valeurs?.length ? `<button class="bouton petit" type="button" data-v="direct" aria-pressed="${ui.direct}">${ui.direct ? 'Arrêter' : 'En direct'}</button>` : ''}</div>
        <p class="note">${n} valeur${n > 1 ? 's' : ''} connue${n > 1 ? 's' : ''} pour ce calculateur. Lecture seule.${ui.valeurs && ui.essentiel ? ' Affichage : l\'essentiel.' : ''}</p>
        ${ui.valeurs ? (ui.valeurs.length ? Object.entries(groupes).map(([g, l]) => `<h3 class="sous-titre">${esc(GROUPES[g] || g)}</h3>
          <dl class="valeurs">${l.map(x => `<dt>${esc(x.n)}</dt><dd>${esc(x.v)}${x.u ? ' ' + esc(x.u) : ''}</dd>`).join('')}</dl>`).join('')
          : '<p class="note">Aucune valeur lue : ce calculateur ne répond pas à ces demandes (autre modèle ou autre année ?).</p>') : ''}
        ${ui.direct ? '' : (ne ? `<div class="boutons"><button class="bouton principal" type="button" data-v="valeurs" data-ess="1"${occ ? ' disabled' : ''}>L'essentiel (${ne})</button>
          <button class="bouton" type="button" data-v="valeurs"${occ ? ' disabled' : ''}>Tout lire</button></div>`
          : `<button class="bouton large" type="button" data-v="valeurs"${occ ? ' disabled' : ''}>${ui.valeurs ? 'Relire les valeurs' : 'Lire les valeurs'}</button>`)}</section>`);
    }
    if (actionneursPossibles(marque, c)){
      const A = ui.actInfo;
      parts.push(`<section class="carte"><h2>Tests d'actionneurs</h2>
        ${!A ? `<p class="note">Commande les feux, les portes, les vitres et les essuie-glaces depuis le téléphone pour vérifier qu'ils marchent. Le boîtier est identifié d'abord : si ce n'est pas le bon, rien n'est envoyé. Mégane 3 et Scénic 3 : états en direct seulement.</p>
          <button class="bouton principal large" type="button" data-v="act-entrer"${occ ? ' disabled' : ''}>Se connecter au boîtier habitacle</button>`
        : `<dl class="dl-voiture">${A.lignes.map(([k, v]) => `<dt>${esc(k)}</dt><dd class="mono">${esc(v)}</dd>`).join('')}</dl>
          ${A.verifie ? '' : '<p class="avert-ligne">Version de boîtier non vérifiée : les commandes devraient marcher, sans garantie.</p>'}
          ${A.commandes.length ? `<p class="note">Commandes maintenues : appuie à nouveau pour arrêter (arrêt automatique sinon).</p>
          ${[...new Set(A.commandes.map(x => x.g))].map(g => `<h3 class="sous-titre">${esc(g)}</h3><div class="actions-test">${A.commandes.filter(x => x.g === g).map(x =>
            `<button type="button" class="bouton petit${ui.actOn.has(x.k) ? ' en-marche' : ''}" data-v="act" data-k="${x.k}" aria-pressed="${ui.actOn.has(x.k)}"${ui.anim ? ' disabled' : ''}>${esc(x.n)}</button>`).join('')}</div>`).join('')}`
          : '<p class="note">Sur ce boîtier, Voyant lit seulement ce qu\'il voit : aucune commande n\'est envoyée. Ses réglages sont dans l\'onglet Options.</p>'}
          <p class="note" role="status" aria-live="polite">${esc(ui.actMsg || '')}</p>
          <div class="boutons">${A.commandes.length ? '<button class="bouton danger" type="button" data-v="act-stop">Tout arrêter</button>' : ''}<button class="bouton" type="button" data-v="act-sortir">Terminer</button></div>
          ${A.famille === 'T4' || A.famille === 'BCM95' ? `<h3 class="sous-titre">États en direct</h3>
          <p class="note">Ce que voit le boîtier : portes, commodos, pédales… Ouvre une porte ou actionne un commodo, la pastille s'allume.</p>
          <button class="bouton petit" type="button" data-v="etats" aria-pressed="${!!ui.etatsOn}">${ui.etatsOn ? 'Arrêter le direct' : 'Suivre en direct'}</button>
          ${ui.etats ? ui.etats.groupes.map(([g, l]) => `<p class="etats-titre">${esc(g)}</p><div class="pastilles">${l.map(([n, v]) => `<span class="pastille${v ? ' on' : ''}">${esc(n)}</span>`).join('')}</div>`).join('')
            + (ui.etats.valeurs.length ? `<dl class="valeurs">${ui.etats.valeurs.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>` : '') : ''}` : ''}
          ${A.famille === 'T4' ? `<h3 class="sous-titre">Animations lumineuses</h3>
          <p class="note">Clignotants, feux stop, plafonnier et témoins en rythme. Tout s'éteint à la fin.</p>
          <div class="actions-test">${ANIMATIONS.map((x, i) => `<button type="button" class="bouton petit${ui.anim === x.n ? ' en-marche' : ''}" data-v="anim" data-i="${i}" title="${esc(x.d)}"${ui.anim && ui.anim !== x.n ? ' disabled' : ''}>${esc(x.n)}</button>`).join('')}</div>
          ${ui.anim ? '<button class="bouton danger large" type="button" data-v="anim-stop">Arrêter l\'animation</button>' : ''}` : ''}`}</section>`);
    }
    if (compteurPossible(marque, c)){
      parts.push(`<section class="carte"><h2>Tests du tableau de bord</h2>
        <p class="note">Allume tous les témoins, balaie les aiguilles, teste l'écran, les sons et l'éclairage. Le tableau de bord est identifié d'abord : si ce n'est pas celui des Clio 4 / Captur / Twingo 3, rien n'est envoyé.</p>
        <div class="actions-test">${TESTS_COMPTEUR.map((t, i) => `<button type="button" class="bouton petit${ui.cluRun === i ? ' en-marche' : ''}" data-v="clu" data-i="${i}"${occ ? ' disabled' : ''}>${esc(t.n)}</button>`).join('')}</div>
        ${ui.cluRun != null ? '<button class="bouton danger large" type="button" data-v="clu-stop">Arrêter le test</button>' : ''}
        <p class="note" role="status" aria-live="polite">${esc(ui.cluMsg || '')}</p></section>`);
    }
    zone.innerHTML = parts.join('');
  }

  // exécute une opération sur le boîtier (une à la fois)
  async function travail(fn){
    if (etat().occupe) return;
    await occuper(true);
    try { await fn(); } catch (e){ toast(e.message, true); journal('! ' + e.message); }
    finally { await occuper(false); afficher(); }
  }
  const calcDe = id => ui.liste.find(c => c.id === id);

  async function quitterCalc(){
    ui.direct = false; ui.etatsOn = false; ui.anim = null; ui.cluRun = null; ui.etats = null;
    while (ui.boucle || ui.boucleEtats || ui.animEnCours) await pause(100);
    if (ui.act){ const a = ui.act; ui.act = null; ui.actInfo = null; ui.actOn.clear(); await occuper(true); try { await a.sortir(); } finally { await occuper(false); } }
  }

  zone.addEventListener('change', e => {
    if (e.target.id !== 'vModele' && e.target.id !== 'vAnnee') return;
    const S = etat(), r = reglages();
    r[S.voitureId] = { modele: document.getElementById('vModele').value, annee: +document.getElementById('vAnnee').value || null };
    localStorage.setItem(cleModele(), JSON.stringify(r));
    ui.liste = null; ui.presence = {}; afficher();
  });

  zone.addEventListener('click', async e => {
    const b = e.target.closest('[data-v]'); if (!b) return;
    const a = b.dataset.v, S = etat(), marque = S.infos?.marque || '';
    if (a === 'ouvrir'){ ui.choisi = calcDe(b.dataset.id); ui.ident = ui.codes = ui.valeurs = null; ui.actMsg = ''; afficher(); scrollTo(0, 0); return; }
    if (a === 'retour'){ await quitterCalc(); ui.choisi = null; afficher(); return; }
    if (a === 'scanner') return travail(async () => {
      try {
        for (const [i, c] of ui.liste.entries()){
          ui.msg = `${c.nom} (${i + 1}/${ui.liste.length})…`; const m = document.getElementById('vMsg'); if (m) m.textContent = ui.msg;
          ui.presence[c.id] = await new Calculateur(S.v, c).present(marque);
        }
      } finally { await S.v.retablir(); }
      const n = Object.values(ui.presence).filter(Boolean).length;
      ui.msg = `${n} calculateur${n > 1 ? 's' : ''} répond${n > 1 ? 'ent' : ''}.`;
      ui.liste.sort((x, y) => (ui.presence[y.id] === true) - (ui.presence[x.id] === true));
    });
    if (a === 'lignek') return travail(async () => {
      const k = new LigneK(S.v, journal);
      try {
        const r = await k.chercher(marque, t => { ui.msgK = t; const m = document.getElementById('vMsgK'); if (m) m.textContent = t; });
        for (const x of r) if (x.codes) x.codes = await Promise.all(x.codes.map(async d => ({ ...d, titre: d.maison ? '' : (await fiche(d.code, marque).catch(() => null))?.titre })));
        ui.ligneK = r; ui.msgK = r.length ? `${r.length} calculateur${r.length > 1 ? 's' : ''} trouvé${r.length > 1 ? 's' : ''} sur la ligne K.` : '';
      } finally { await k.fin(); }
    });
    const c = ui.choisi; if (!c) return;
    const calc = new Calculateur(S.v, c, journal);
    if (a === 'ident') return travail(async () => { try { ui.ident = await calc.identifier(); } finally { await calc.terminer(); } });
    const avecTitres = async l => Promise.all(l.map(async d => ({ ...d, titre: d.maison ? 'Code propre à la marque' : (await fiche(d.code, marque).catch(() => null))?.titre })));
    if (a === 'defauts') return travail(async () => { try { ui.codes = await avecTitres(await calc.defauts()); ui.type = calc.type; } finally { await calc.terminer(); } });
    if (a === 'effacer'){
      const ok = await feuille({ titre: `Effacer les défauts : ${c.nom} ?`, corps: '<p>Les codes de ce calculateur seront effacés. Si la panne est toujours là, ils reviendront.</p>',
        boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Effacer', valeur: true, classe: 'danger' }] });
      if (!ok) return;
      return travail(async () => { try { calc.type = ui.type; await calc.effacer(); ui.codes = await avecTitres(await calc.defauts()); toast('Défauts effacés.'); } finally { await calc.terminer(); } });
    }
    if (a === 'valeurs') return travail(async () => {
      const res = new Map(), ess = b.dataset.ess === '1';
      ui.essentiel = ess;
      try {
        let rien = 0;
        for (const cmd of ess ? essentiels(c) : c.mesures){
          const l = await calc.lire(cmd);
          if (l === null && ++rien >= 3 && !res.size) throw new Error('Ce calculateur ne répond pas (absent de cette voiture, ou contact coupé).');
          for (const x of l || []) if (!ess || ESSENTIEL.test(x.n)) res.set(x.n + x.g, { ...x, q: cmd.q });
        }
      } finally { await calc.terminer(); }
      ui.valeurs = [...res.values()].sort((x, y) => (x.g || '').localeCompare(y.g || '') || x.n.localeCompare(y.n, 'fr'));
      ui.cmdsOk = c.mesures.filter(m => ui.valeurs.some(x => x.q === m.q));
    });
    if (a === 'direct'){
      if (ui.direct){ ui.direct = false; return; }
      if (S.occupe) return;
      ui.direct = true; await occuper(true); afficher();
      const v0 = S.v;
      ui.boucle = (async () => {
        try {
          while (ui.direct && etat().v === v0){
            for (const cmd of ui.cmdsOk || []){
              if (!ui.direct) break;
              for (const x of await calc.lire(cmd) || []){ if (ui.essentiel && !ESSENTIEL.test(x.n)) continue; const y = ui.valeurs.find(v => v.n === x.n && v.g === x.g); if (y) Object.assign(y, x); }
            }
            afficher();
            await pause(300);
          }
        } catch (e){ toast(e.message, true); }
        finally { await calc.terminer().catch(() => {}); ui.direct = false; ui.boucle = null; await occuper(false); afficher(); }
      })();
      return;
    }
    if (a === 'act-entrer') return travail(async () => {
      const act = new Actionneurs(S.v, journal);
      try { ui.actInfo = await act.entrer(); }
      catch (err){ await act.sortir().catch(() => {}); throw err; }
      if (!ui.actInfo.verifie){
        await occuper(false);
        const ok = await feuille({ titre: 'Version non vérifiée', corps: `<p>Boîtier ${esc(ui.actInfo.famille)} reconnu, mais cette version exacte n'est pas dans la base. Les commandes devraient marcher, sans garantie.</p>`,
          boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Continuer', valeur: true, classe: 'principal' }] });
        await occuper(true);
        if (!ok){ ui.actInfo = null; await act.sortir(); return; }
      }
      act.surArret = x => { ui.actOn.delete(x.k); ui.actMsg = `${x.n} : arrêt automatique.`; afficher(); };
      ui.act = act; ui.actMsg = ui.actInfo.commandes.length ? 'Prêt. Touche un équipement pour le tester.' : 'Prêt. Touche « Suivre en direct ».';
    });
    if (a === 'act' && ui.act && !ui.anim){
      const x = ui.actInfo.commandes.find(y => y.k === b.dataset.k);
      if (ui.actOn.has(x.k)){ await ui.act.arreter(x.cle); ui.actOn.delete(x.k); ui.actMsg = x.n + ' : arrêté.'; return afficher(); }
      if (x.confirm){
        const ok = await feuille({ titre: x.n + ' ?', corps: `<p>${esc(x.confirm)}</p>`, boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Lancer', valeur: true, classe: 'principal' }] });
        if (!ok) return;
      }
      try {
        for (const k of [...ui.actOn]) if (ui.actInfo.commandes.find(y => y.k === k)?.cle === x.cle) ui.actOn.delete(k);
        const r = await ui.act.lancer(x);
        if (r === 'marche') ui.actOn.add(x.k);
        ui.actMsg = r === 'marche' ? `${x.n} : en marche. Appuie à nouveau pour arrêter.` : `${x.n} : commande acceptée.`;
      } catch (err){ ui.actMsg = err.message; }
      return afficher();
    }
    if (a === 'etats' && ui.act){
      if (ui.etatsOn){ ui.etatsOn = false; return afficher(); }
      ui.etatsOn = true; afficher();
      ui.boucleEtats = (async () => {
        try {
          while (ui.etatsOn && ui.act && etat().v){
            if (ui.anim || document.hidden){ await pause(300); continue; }
            ui.etats = await ui.act.etats();
            if (!ui.etats){ ui.actMsg = 'États illisibles : mets le contact et réessaie.'; break; }
            afficher(); await pause(700);
          }
        } catch (e){ journal('! ' + e.message); }
        finally { ui.etatsOn = false; ui.boucleEtats = null; afficher(); }
      })();
      return;
    }
    if (a === 'anim' && ui.act){
      const an = ANIMATIONS[+b.dataset.i];
      if (ui.anim) return;
      if (an.confirm && !(await feuille({ titre: an.n + ' ?', corps: `<p>${esc(an.confirm)}</p>`, boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Lancer', valeur: true, classe: 'principal' }] }))) return;
      ui.anim = an.n; ui.actOn.clear(); ui.actMsg = an.n + '…'; afficher();
      ui.animEnCours = true;
      try {
        const morts = await ui.act.animer(an, () => ui.anim === an.n && !document.hidden && !!ui.act);
        ui.actMsg = an.n + ' : terminé, tout est éteint.' + (morts ? ' Certaines lumières ont été refusées (équipement absent ou contact coupé).' : '');
      } catch (e){ ui.actMsg = e.message; }
      finally { ui.anim = null; ui.animEnCours = false; afficher(); }
      return;
    }
    if (a === 'anim-stop'){ ui.anim = null; return; }
    if (a === 'clu-stop'){ ui.cluRun = null; return; }
    if (a === 'clu'){
      const i = +b.dataset.i, t = TESTS_COMPTEUR[i];
      return travail(async () => {
        const k = new Compteur(S.v, journal);
        try {
          const o = await k.ouvrir();
          if (!o.verifie && ui.cluDiagOk !== o.diag){
            await occuper(false);
            const ok = await feuille({ titre: 'Version non vérifiée', corps: `<p>Tableau de bord reconnu, mais cette version (diag ${o.diag}) n'est pas dans la base. Les tests devraient marcher, sans garantie.</p>`,
              boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Continuer', valeur: true, classe: 'principal' }] });
            await occuper(true);
            if (!ok) return;
            ui.cluDiagOk = o.diag;
          }
          ui.cluRun = i; ui.cluMsg = t.n + ' en cours… arrêt automatique.'; afficher();
          await k.tester(t, () => ui.cluRun === i && !document.hidden);
          ui.cluMsg = ui.cluRun === i ? t.n + ' : test terminé.' : t.n + ' : arrêté.';
        } catch (e){ ui.cluMsg = e.message; throw e; }
        finally { ui.cluRun = null; await k.fermer(); }
      });
    }
    if (a === 'act-stop' && ui.act){ await ui.act.toutArreter(); ui.actOn.clear(); ui.actMsg = 'Tout est arrêté.'; return afficher(); }
    if (a === 'act-sortir'){ await quitterCalc(); ui.actMsg = ''; afficher(); }
  });

  return {
    afficher,
    // quand on quitte l'onglet ou la voiture : on arrête tout et on rend le boîtier au diagnostic
    async quitter(){ await quitterCalc(); },
    enSession: () => !!ui.act || ui.direct || !!ui.boucle,
    oublier(){ ui.liste = null; ui.presence = {}; ui.choisi = null; ui.msg = ''; },
  };
}
