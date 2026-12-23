// Boîtier ELM327 simulé, branché sur une Clio 4 fictive (essence, CAN 11 bits 500 kbit/s) qui a quelques pannes.
// Sert au « mode démo » et aux essais sans voiture. Répond comme un vrai boîtier réglé en ATE0 ATS0 ATH0.
// Variante { uds: true } : voiture récente « OBD sur UDS » (SAE J1979-2), qui ne répond plus à 01 00 (essais seulement).
// Calculateurs simulés : moteur (7DF / 7E0), boîtier habitacle T4 (745 → 765) et compteur (743 → 763),
// avec les mêmes enregistrements de réglages que les vrais (voir options.js).

const hex = (n, l = 2) => Math.round(n).toString(16).toUpperCase().padStart(l, '0');
const ascii = s => [...s].map(c => hex(c.charCodeAt(0))).join('');
const VIN = 'VF15RRL0H49123456';
const enc = c => { // 'P0301' → '0301'
  const s = 'PCBU'.indexOf(c[0]);
  return hex((s << 6) | (parseInt(c[1], 16) << 4) | parseInt(c[2], 16)) + c.slice(3);
};
// réponse longue en trames multiples CAN, comme un vrai boîtier : « 014 », « 0: … », « 1: … »
const multi = h => {
  const n = h.length / 2;
  if (n <= 7) return h;
  const lignes = [hex(n, 3), '0:' + h.slice(0, 12)];
  for (let i = 12, k = 1; i < h.length; i += 14, k++) lignes.push((k % 16).toString(16).toUpperCase() + ':' + h.slice(i, i + 14).padEnd(14, '0'));
  return lignes.join('\r');
};

export class TransportDemo {
  constructor({ uds = false, contactCoupe = false, kadjar = false, scenic = false } = {}){
    // scenic : Scénic 3 diesel (boîtier habitacle BCM95 en KWP, logiciel 140E version 2400 ; Stop & Start dans l'UPC 74D, diag 54 / 414 / C170 ;
    // tableau de bord J95, qui n'a pas les réglages du compteur de la Clio 4)
    this.scenic = scenic; this.vin = scenic ? 'VF1JZ1R0H45123456' : VIN;
    // kadjar : Kadjar essence (boîtier habitacle UDS sans recettes T4, moteur sans 29F5, Stop & Start dans l'USM 74D, version diag 1 / 414 / DB40)
    this.uds = uds; this.contactCoupe = contactCoupe; this.kadjar = kadjar; this.usm = 0x00; this.dtcUds = [[0x03, 0x01, 0x00, 0x8B], [0x01, 0x71, 0x00, 0x04]]; // P0301 confirmé + voyant, P0171 en attente
    this.onData = () => {}; this.onClose = () => {}; this.nom = scenic ? 'Démo (Scénic 3 simulé)' : 'Démo (Clio 4 simulée)';
    this.debut = Date.now(); this.entete = '7DF'; this.session = {};
    this.v = {
      memorises: ['P0301', 'P0420'], attente: ['P0171'], permanents: ['P0301'],
      incomplets: 0x04, // test des vapeurs d'essence pas encore fait
      kmEfface: 1240, kmVoyant: 87, figee: true,
      rates: [18, 0, 1, 0], ratesTrajet: [42, 0, 0, 0], // ratés d'allumage par cylindre (service 06) : surtout le n° 1
    };
    // enregistrements de réglages (même disposition que les vrais calculateurs)
    this.uch = { '00AD': 0x00, '1B': 0x80, '39': 0x10, '5E': 0x00, '5B': 0x80 }; // Stop & Start actif, vitres oui, bip oui, essuie non, warnings oui
    this.clu = { '0121': 0x01, '011B': 0x00, '0134': 0x00, '0140': 0x02 };
    // Scénic 3 : groupes de configuration du BCM95 (à partir de l'octet 3 de la réponse) et réglage Stop & Start de l'UPC
    // 21 0B : reverrouillage 2 min ; 21 0A : antibrouillards, feux auto, accompagnement NON ; 21 09 : warnings au freinage OUI ;
    // 21 07 : essuie-glace, balayage anti-gouttes OUI. Toute autre écriture est refusée et notée (essais : rien d'autre ne doit partir).
    this.b95 = { '0B': [0x02, 0x00, 0x04, 0x04, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x14], '0A': [0x18, 0x02, 0x80], '09': [0x81, 0xC0],
      '07': [0xB0, 0x0A, 0x05, 0x31, 0x12, 0x0A, 0x05, 0x37, 0x37, 0x1E, 0x14] };
    this.upc = 0x00; this.ecritures95 = [];
    // défauts des autres calculateurs : ABS (UDS, capteur de roue avant gauche), boîtier habitacle (KWP, mémorisé)
    this.dtcAbs = [[0x40, 0x35, 0x31, 0x09]];   // C0035, pas de signal, présent et confirmé
    this.dtcUch = [[0x92, 0x01, 0x00]];         // B1201, mémorisé
    // moteur : 'tourne' (ralenti), 'arret' (contact mis), 'demarrage' (démarreur en cours)
    this.moteur = 'tourne'; this.conso = false; this.tDemarrage = 0;
    // VIN gardé par chaque calculateur (contrôle avant achat) : le tableau de bord vient d'une autre Clio
    this.vinCompteur = 'VF15R4N0H48765432';
  }
  // imite le geste du conducteur pendant le test batterie (mode démo seulement)
  simuler(ev){
    if (ev === 'arret'){ this.moteur = 'arret'; this.conso = false; }
    if (ev === 'demarrage'){ this.moteur = 'demarrage'; this.tDemarrage = Date.now(); }
    if (ev === 'conso') this.conso = true;
  }
  etatMoteur(){
    if (this.moteur === 'demarrage' && Date.now() - this.tDemarrage > 1300) this.moteur = 'tourne';
    return this.moteur;
  }
  tension(){
    const b = (Math.random() - 0.5) * 0.06, m = this.etatMoteur();
    if (m === 'arret') return 12.46 + b;
    if (m === 'demarrage'){ const dt = Date.now() - this.tDemarrage; return (dt < 150 ? 11.2 : dt < 1100 ? 10.15 + b * 3 : 12.9) ; }
    return (this.conso ? 13.85 : 14.15) + b;
  }
  async ouvrir(){ await new Promise(r => setTimeout(r, 500)); }
  fermer(){ setTimeout(() => this.onClose(), 0); }
  async ecrire(txt){
    const cmd = txt.replace(/[\s\r]/g, '').toUpperCase();
    const rep = this.repondre(cmd);
    setTimeout(() => this.onData(rep + '\r\r>'), 30 + Math.random() * 60);
  }

  // valeurs du moteur au ralenti, moteur chaud, avec un peu de variation
  donnee(pid){
    const t = (Date.now() - this.debut) / 1000, bruit = a => (Math.random() - 0.5) * a;
    const m = this.etatMoteur();
    const rpm = m === 'arret' ? 0 : m === 'demarrage' ? 220 : 780 + bruit(40) + 25 * Math.sin(t / 2);
    const D = {
      0x04: () => hex((22 + bruit(2)) * 2.55), 0x05: () => hex(89 + 40), 0x06: () => hex((2.3 + bruit(3) + 100) * 1.28),
      0x07: () => hex((12.5 + 100) * 1.28), 0x0B: () => hex(34 + bruit(2)), 0x0C: () => hex(rpm * 4, 4), 0x0D: () => '00',
      0x0E: () => hex((8 + bruit(2) + 64) * 2), 0x0F: () => hex(24 + 40), 0x10: () => hex((3.1 + bruit(0.2)) * 100, 4),
      0x11: () => hex(14 * 2.55), 0x1C: () => '06', 0x1F: () => hex(t, 4), 0x21: () => hex(this.v.kmVoyant, 4),
      0x2F: () => hex(46 * 2.55), 0x30: () => '0C', 0x31: () => hex(this.v.kmEfface, 4), 0x33: () => hex(101),
      0x42: () => hex(this.tension() * 1000, 4), 0x46: () => hex(9 + 40), 0x4D: () => hex(95, 4), 0x4E: () => hex(2210, 4),
      0x5C: () => hex(92 + 40), 0x51: () => '01', 0xA6: () => hex(874123, 8),
    };
    return D[pid]?.();
  }
  supportes(base){
    let bits = 0;
    for (let i = 1; i <= 32; i++){
      const pid = base + i;
      const present = pid === 0x01 || pid === 0x03 || (i === 32 ? base < 0xA0 : this.donnee(pid) !== undefined);
      if (present) bits |= 1 << (32 - i);
    }
    return hex(bits >>> 0, 8);
  }
  liste(prefixe, codes){ return multi(prefixe + hex(codes.length) + codes.map(enc).join('')); }

  repondre(c){
    const r = this.router(c);
    // valise : les autres lectures constructeur (21 xx, 22 xxxx) reçoivent des valeurs de démonstration stables
    // valeurs constructeur inventées pour la Valise ; jamais pour un réglage (29F5 : absent du moteur de la Clio 4, comme en vrai)
    if (/^7F(21|22)(11|12|31)$/.test(r) && /^(21[0-9A-F]{2}|22[0-9A-F]{4})$/.test(c) && c !== '2229F5' && this.entete !== '7DF' && !this.kadjar) return this.constructeur(c);
    return r;
  }
  constructeur(c){
    // boîte EDC (7E1) : températures des embrayages (×4) et de l'huile de boîte (+40), réalistes
    const edc = this.entete === '7E1' && { '222316': '0168', '222317': '0154', '221121': '7D' }[c];
    if (edc) return '62' + c.slice(2) + edc;
    if (/^22F1/.test(c)) return multi('62' + c.slice(2) + ascii({ F187: '8201234567', F18A: 'DEMO', F191: '8200987654', F189: '1.4.2', F197: 'VOYANT DEMO' }[c.slice(2)] || 'D' + c.slice(4)));
    let h = 2166136261; for (const ch of this.entete + c){ h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
    const o = [];
    for (let i = 0; i < 12; i++){ h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0; o.push(0x20 + (h & 0x5F)); }
    o[1] = (o[1] + Math.floor(Date.now() / 700) % 4) & 0xFF; // un peu de mouvement en direct
    return multi((c.startsWith('21') ? '61' : '62') + c.slice(2) + o.map(x => hex(x)).join(''));
  }
  router(c){
    if (c === 'ATZ' || c === 'ATI') return '\r\rELM327 v1.5';
    if (c === 'ATRV') return this.tension().toFixed(1) + 'V';
    if (c === 'ATDPN') return 'A6';
    if (c.startsWith('ATSH')){ this.entete = c.slice(4); return 'OK'; }
    if (c === 'ATD'){ this.entete = '7DF'; this.h1 = false; return 'OK'; }
    if (c === 'ATH1' || c === 'ATH0'){ this.h1 = c === 'ATH1'; return 'OK'; }
    // recherche de tous les calculateurs (en-têtes affichés) : qui répond à « tester present » ?
    if (c === '3E00' && this.h1 && !this.contactCoupe){
      const rx = { '7E0': '7E8', '7E1': '7E9', '740': '760', '742': '762', '743': '763', '744': '764', '745': '765', '752': '772', '7B5': '7BD' }[this.entete];
      if (rx) return rx + '027E00';
      if (this.entete === 'DA60F1') return '18DAF160027E00';
      return 'NO DATA';
    }
    if (c === 'ATFI' || c === 'ATSI') return 'BUS INIT: ...ERROR'; // pas de ligne K dans la Clio simulée
    if (c.startsWith('AT')) return 'OK';
    // calculateur que seule la recherche complète connaît (radar avant, adresse hors base)
    if (this.entete === '7B5') return /^1902(FF|AF)$/.test(c) ? '5902FF' : c === '22F197' ? multi('62F197' + ascii('RADAR AV')) : '7F' + c.slice(0, 2) + '11';
    if (this.contactCoupe && (this.entete === '7DF' || this.entete === '7E0')) return 'NO DATA'; // réseau actif, moteur endormi
    if (this.kadjar && (this.entete === '745' || this.entete === '743')) return this.sessionUds('k' + this.entete, c) || '7F' + c.slice(0, 2) + '11';
    if (this.kadjar && this.entete === '74D') return this.servitude(c);
    if (this.scenic && this.entete === '745') return this.habitacle95(c);
    if (this.scenic && this.entete === '74D') return this.upc95(c);
    if (this.scenic && this.entete === '743') return this.compteur95(c);
    if (this.entete === '745') return this.habitacle(c);
    if (this.entete === '743') return this.compteur(c);
    if (this.entete === '7E0' && /^(10|14|19|22|2E|3E)/.test(c)) return this.moteurUds(c);
    if (this.entete === '740') return this.abs(c);
    if (this.entete === '7E1' || this.entete === '752' || this.entete === '742' || this.entete === '744')
      return /^1902(FF|AF)$/.test(c) ? '5902FF' : c.startsWith('14') ? '54' : '7F' + c.slice(0, 2) + '11'; // boîte, airbag, direction, clim : sans défaut
    if (this.entete !== '7DF' && this.entete !== '7E0') return 'NO DATA';
    return this.obd(c);
  }

  // diagnostic OBD standard (calculateur moteur)
  obd(c){
    if (/^01[0-9A-F]{2}1$/.test(c)) c = c.slice(0, 4); // mode rapide (« 01 0C 1 »)
    const v = this.v;
    if (this.uds) return this.obdUds(c);
    if (c === '0100') return (this.cherche ? '' : (this.cherche = true, 'SEARCHING...\r')) + '4100' + this.supportes(0);
    if (/^01(20|40|60|80|A0)$/.test(c)) return '41' + c.slice(2) + this.supportes(parseInt(c.slice(2), 16));
    // le moteur, puis la boîte automatique (qui ne pratique aucun test antipollution)
    if (c === '0101') return '4101' + hex((v.memorises.length ? 0x80 : 0) | v.memorises.length) + '07' + '65' + hex(v.incomplets) + '\r410100000000';
    if (c === '06A0') return '46A0F8000000'; // MID A1 à A5 : ratés général et cylindres 1 à 4
    if (/^06A[2-5]$/.test(c)){
      const mid = c.slice(2), n = parseInt(c[3], 16) - 2;
      return multi('46' + mid + '0B24' + hex(v.rates[n], 4) + '0000FFFF' + mid + '0C24' + hex(v.ratesTrajet[n], 4) + '0000FFFF');
    }
    if (/^01[0-9A-F]{2}$/.test(c)){ const d = this.donnee(parseInt(c.slice(2), 16)); return d ? '41' + c.slice(2) + d : 'NO DATA'; }
    if (c === '03') return this.liste('43', v.memorises);
    if (c === '07') return this.liste('47', v.attente);
    if (c === '0A') return this.liste('4A', v.permanents);
    if (c === '04'){
      v.memorises = []; v.attente = []; v.incomplets = 0x65; v.kmEfface = 0; v.kmVoyant = 0; v.figee = false; v.rates = [0, 0, 0, 0]; v.ratesTrajet = [0, 0, 0, 0];
      return '44';
    }
    if (c === '0902') return multi('490201' + ascii(this.vin));
    if (/^02[0-9A-F]{2}00$/.test(c)){
      if (!v.figee) return 'NO DATA';
      const pid = parseInt(c.slice(2, 4), 16);
      const F = { 0x02: enc('P0301'), 0x05: hex(92 + 40), 0x0C: hex(2450 * 4, 4), 0x0D: hex(64), 0x04: hex(38 * 2.55),
        0x11: hex(21 * 2.55), 0x0B: hex(55), 0x0F: hex(28 + 40), 0x10: hex(12.4 * 100, 4), 0x06: hex((4.7 + 100) * 1.28), 0x07: hex((12.5 + 100) * 1.28) };
      return F[pid] ? '42' + c.slice(2, 4) + '00' + F[pid] : 'NO DATA';
    }
    return 'NO DATA';
  }

  sessionUds(cle, c){
    if (c === '10C0' || c === '1003'){ this.session[cle] = c.slice(2); return '50' + c.slice(2) + (c === '1003' ? '003201F4' : ''); }
    if (c === '1081' || c === '1001'){ this.session[cle] = null; return '50' + c.slice(2); }
    if (c.startsWith('3E')) return '7E' + c.slice(2, 4);
    return null;
  }

  // ABS / ESP (UDS)
  abs(c){
    if (c === '22F190') return multi('62F190' + ascii(this.vin));
    if (/^1902(FF|AF)$/.test(c)) return multi('5902FF' + this.dtcAbs.map(d => d.map(o => hex(o)).join('')).join(''));
    if (c === '14FFFFFF'){ // le capteur est vraiment abîmé : le défaut revient quelques secondes après l'effacement
      const avant = this.dtcAbs; this.dtcAbs = [];
      if (avant.length) setTimeout(() => { this.dtcAbs = avant; }, 3000);
      return '54';
    }
    return '7F' + c.slice(0, 2) + '11';
  }

  // boîtier habitacle T4 (Visteon, diag 12, logiciel 0016)
  habitacle(c){
    if (c === '2181') return multi('6181' + ascii(this.vin) + 'A1B2'); // KWP Renault : VIN + CRC
    if (/^1902(FF|AF)$/.test(c)) return '7F1911';
    if (c === '1802FF00') return '7F1811';
    if (c === '17FF00') return multi('57' + hex(this.dtcUch.length) + this.dtcUch.map(d => d.map(o => hex(o)).join('')).join(''));
    if (c === '14FF00'){ this.dtcUch = []; return '54FF00'; }
    const s = this.sessionUds('uch', c); if (s) return s;
    if (!this.session.uch) return '7F' + c.slice(0, 2) + '7F';
    if (c === '2180') return multi('6180' + '8200FF3A12' + hex(12) + ascii('021') + '0102030405' + '0016' + '0001');
    if (c === '2200AD') return '6200AD' + hex(this.uch['00AD']);
    if (/^30[0-9A-F]{4}/.test(c)) return '70' + c.slice(2, 6); // tests d'actionneurs : acceptés
    if (/^2E00AD[0-9A-F]{2}$/.test(c)){ this.uch['00AD'] = parseInt(c.slice(6), 16); return '6E00AD'; }
    const lire = c.match(/^21(1B|39|5E|5B)$/);
    if (lire) return '61' + lire[1] + hex(this.uch[lire[1]]) + '00';
    // états en direct : porte conducteur ouverte, position allumée, batterie 12,4 V, pneus ~2,1 bar
    const ET = { '21': '80000000000000000000', '25': '78000000', '1D': '80', '5A': '00', '4A': '50000000', '14': '00', '2C': '00', '2A': '00', '4B': '00', '2B': '000000', '11': '00',
      '0C': '04D801', '74': '0000000000000000' + '0118011601150119' + '30312F2F0000' };
    const et = c.match(/^21(21|25|1D|5A|4A|14|2C|2A|4B|2B|11|0C|74)$/);
    if (et) return multi('61' + et[1] + ET[et[1]]);
    const ecr = c.match(/^3B(44|14|58|2C)(80|00)$/);
    if (ecr){
      const rec = { 44: ['1B', 0x80], 14: ['39', 0x10], 58: ['5E', 0x80], '2C': ['5B', 0x80] }[ecr[1]];
      this.uch[rec[0]] = ecr[2] === '80' ? this.uch[rec[0]] | rec[1] : this.uch[rec[0]] & ~rec[1];
      return '7B' + ecr[1];
    }
    return '7F' + c.slice(0, 2) + '12';
  }

  // boîtier habitacle BCM95 d'un Scénic 3 (Continental, diag 4, fournisseur 001, logiciel 140E, version 2400), protocole KWP
  habitacle95(c){
    if (c === '2181') return multi('6181' + ascii(this.vin) + 'A1B2');
    if (/^1902(FF|AF)$/.test(c)) return '7F1911';
    if (c === '1802FF00') return '7F1811';
    if (c === '17FF00') return multi('57' + hex(this.dtcUch.length) + this.dtcUch.map(d => d.map(o => hex(o)).join('')).join(''));
    if (c === '14FF00'){ this.dtcUch = []; return '54FF00'; }
    const s = this.sessionUds('uch', c); if (s) return s;
    if (!this.session.uch) return '7F' + c.slice(0, 2) + '7F';
    if (c === '2180') return multi('6180' + '8200FE1B22' + hex(4) + ascii('001') + '0A0B0C0D0E' + '140E' + '2400');
    const g = c.match(/^21(0B|0A|09|07)$/);
    if (g) return multi('61' + g[1] + this.b95[g[1]].map(x => hex(x)).join(''));
    const w = c.match(/^3B(15|3A|1B|50)([0-9A-F]{2})$/);
    if (w){
      const v = parseInt(w[2], 16), b = this.b95;
      if (w[1] === '15') b['0B'][0] = v;
      else { const [k, m] = { '3A': ['0A', 0x01], '1B': ['09', 0x80], '50': ['07', 0x20] }[w[1]]; b[k][0] = v & 1 ? b[k][0] | m : b[k][0] & ~m; }
      this.ecritures95.push(c); return '7B' + w[1];
    }
    if (/^(3B|30|2E|2F|31)/.test(c)){ this.ecritures95.push(c); return '7F' + c.slice(0, 2) + '12'; }
    // états en direct : porte conducteur ouverte, feux de position, clignotant gauche, 12,4 V, 8 °C, à l'arrêt
    const ET = { '2161': '80000000' + '00'.repeat(20), '215F': '400080', '2162': '20', '216B': '00', '2163': '00', '2164': '00', '2167': '00'.repeat(11),
      '228000': hex(159), '228002': hex(48), '2165': '0000010A0A00' };
    if (ET[c]) return multi((c.startsWith('22') ? '62' : '61') + c.slice(2) + ET[c]);
    return '7F' + c.slice(0, 2) + '12';
  }
  // boîtier de servitude UPC d'un Scénic 3 : Stop & Start interdit = bit 0x01 de 0752
  upc95(c){
    const s = this.sessionUds('upc', c); if (s) return s;
    if (!this.session.upc) return '7F' + c.slice(0, 2) + '7F';
    if (c === '2180') return multi('6180' + '8201234568' + hex(54) + ascii('414') + '0102030405' + 'C170' + '2420');
    if (c === '220752') return '620752' + hex(this.upc);
    const w = c.match(/^2E0752([0-9A-F]{2})$/); if (w){ this.upc = parseInt(w[1], 16); return '6E0752'; }
    return '7F' + c.slice(0, 2) + '31';
  }
  // tableau de bord J95 du Scénic 3 (fournisseur 020) : ce n'est pas celui de la Clio 4, Voyant ne doit rien y écrire
  compteur95(c){
    if (/^1902(FF|AF)$/.test(c)) return '7F1911';
    if (c === '17FF00') return '5700';
    const s = this.sessionUds('clu', c); if (s) return s;
    if (!this.session.clu) return '7F' + c.slice(0, 2) + '7F';
    if (c === '2180') return multi('6180' + '8200A41B08' + hex(36) + ascii('020') + '0A0B0C0D0E' + '0603' + '0603');
    if (/^(2E|30|3B)/.test(c)){ this.ecritures95.push('743:' + c); return '7F' + c.slice(0, 2) + '12'; }
    return '7F' + c.slice(0, 2) + '11';
  }

  // compteur (GK5, diag 16, logiciel 0062)
  compteur(c){
    if (/^1902(FF|AF)$/.test(c)) return '5902FF';
    if (c === '22F190') return multi('62F190' + ascii(this.vinCompteur));
    const s = this.sessionUds('clu', c); if (s) return s;
    if (!this.session.clu) return '7F' + c.slice(0, 2) + '7F';
    if (c === '2180') return multi('6180' + '8200A41B07' + hex(16) + ascii('GK5') + '0A0B0C0D0E' + '0062' + '0003');
    const lire = c.match(/^22(0121|011B|0134|0140)$/);
    if (lire) return '62' + lire[1] + hex(this.clu[lire[1]]);
    const ecr = c.match(/^2E(0121|011B|0134|0140)([0-9A-F]{2})$/);
    if (ecr){ this.clu[ecr[1]] = parseInt(ecr[2], 16); return '6E' + ecr[1]; }
    if (/^300[1-5](20[0-9A-F]{2}|11)$/.test(c)) return '70' + c.slice(2, 6); // tests du tableau de bord
    return '7F' + c.slice(0, 2) + '31';
  }

  // boîtier de servitude USM d'un Kadjar : Stop & Start interdit = bit 0x80 de 0153
  servitude(c){
    const s = this.sessionUds('usm', c); if (s) return s;
    if (!this.session.usm) return '7F' + c.slice(0, 2) + '7F';
    if (c === '2180') return multi('6180' + '8201234567' + hex(1) + ascii('414') + '0102030405' + 'DB40' + '0001');
    if (c === '220153') return '620153' + hex(this.usm);
    const w = c.match(/^2E0153([0-9A-F]{2})$/); if (w){ this.usm = parseInt(w[1], 16); return '6E0153'; }
    return '7F' + c.slice(0, 2) + '31';
  }

  // calculateur moteur EMS d'une Clio 4 : pas de réglage Stop & Start 29F5 (il est dans le boîtier habitacle)
  moteurUds(c){
    if (this.uds){
      if (/^1902(FF|AF)$/.test(c)) return multi('5902FF' + this.dtcUds.map(d => d.map(o => hex(o)).join('')).join(''));
      if (c === '14FFFFFF'){ this.dtcUds = []; return '54'; }
      if (c === '22F190') return multi('62F190' + ascii(this.vin));
    }
    const s = this.sessionUds('moteur', c); if (s) return s;
    return '7F' + c.slice(0, 2) + '31';
  }

  // voiture « OBD sur UDS » : plus de service 01, les mêmes valeurs par 22 F4xx ; pas de 22 F401 (état par les défauts)
  obdUds(c){
    if (/^0[1-9A]/.test(c)) return c === '0100' ? 'SEARCHING...\rUNABLE TO CONNECT' : 'NO DATA';
    if (c === '22F802') return multi('62F802' + ascii(this.vin));
    const m = c.match(/^22F4([0-9A-F]{2})$/);
    if (!m) return 'NO DATA';
    const pid = parseInt(m[1], 16);
    if (pid % 0x20 === 0 && pid <= 0xA0) return '62F4' + m[1] + this.supportes(pid);
    if (pid === 0x01) return '7F2231';
    if (pid === 0xB2) return '62F4B2FE'; // batterie de traction : 99,6 % (exemple de la norme J1979-3)
    const d = this.donnee(pid);
    return d ? '62F4' + m[1] + d : '7F2231';
  }
}

// Démo d'un camion (norme J1939, 250 kbit/s, 24 V) : ne répond qu'en protocole A, avec les en-têtes sur 4 octets.
// Moteur : 2 défauts AdBlue actifs (voyant moteur et voyant orange) et 1 défaut passé ; freins : capteur de roue avant gauche.
export class TransportDemoCamion {
  constructor(){
    this.onData = () => {}; this.onClose = () => {}; this.nom = 'Démo (camion simulé)'; this.p = '0';
    this.vin = 'YS2R4X20009123456'; this.ecritures = [];
  }
  async ouvrir(){ await new Promise(r => setTimeout(r, 400)); }
  fermer(){ setTimeout(() => this.onClose(), 0); }
  async ecrire(txt){
    const cmd = txt.replace(/[\s\r]/g, '').toUpperCase();
    this.ecritures.push(cmd);
    const rep = this.repondre(cmd);
    setTimeout(() => this.onData(rep + '\r\r>'), 30 + Math.random() * 40);
  }
  repondre(c){
    const h = n => n.toString(16).toUpperCase().padStart(2, '0');
    const L = (pgn, sa, octets) => `18 ${pgn.slice(0, 2)} ${pgn.slice(2)} ${h(sa)} ${octets}`;
    const bam = (sa, octets) => { // transfert en plusieurs trames (TP.BAM), tel que l'ELM327 l'affiche
      const o = octets.split(' '), l = [h(o.length).padStart(3, '0')];
      for (let i = 0, n = 1; i < o.length; i += 7, n++) l.push(`1C EB FF ${h(sa)} ${h(n)} ${[...o.slice(i, i + 7), 'FF', 'FF', 'FF', 'FF', 'FF', 'FF'].slice(0, 7).join(' ')}`);
      return l.join('\r');
    };
    if (c === 'ATZ' || c === 'ATI') return '\r\rELM327 v2.3';
    if (c === 'ATRV') return (27.6 + (Math.random() - 0.5) * 0.1).toFixed(1) + 'V';
    if (c.startsWith('ATSP')){ this.p = c.slice(4); return 'OK'; }
    if (c === 'ATDPN') return this.p === 'A' ? 'A' : 'A0';
    if (c.startsWith('AT')) return 'OK';
    if (this.p === '0') return 'SEARCHING...\rUNABLE TO CONNECT';
    if (this.p !== 'A') return 'CAN ERROR';
    const ascii = t => [...t].map(x => h(x.charCodeAt(0))).join(' ');
    switch (c){
      case '00FECA': return [bam(0x00, '44 FF 24 0D 02 05 E1 06 12 01'), L('FECA', 0x03, '00 FF 00 00 00 00 FF FF'),
        L('FECA', 0x0B, '04 FF 15 03 05 01 FF FF'), L('FECA', 0x17, '00 FF 00 00 00 00 FF FF')].join('\r');
      case '00FECB': return [L('FECB', 0x00, '00 FF 9D 00 12 03 FF FF'), L('FECB', 0x0B, '00 FF 00 00 00 00 FF FF')].join('\r');
      case '00FEEC': return bam(0x00, ascii(this.vin + '*'));
      case '00FEE5': return L('FEE5', 0x00, '80 C4 03 00 FF FF FF FF');
      case '00FEC1': return L('FEC1', 0x17, '88 BA 4C 07 FF FF FF FF');
      case '00FEEE': return L('FEEE', 0x00, '7C FF FF FF FF FF FF FF');
      case '00FE56': return L('FE56', 0x3D, '4E FF FF FF FF FF FF FF');
      default: return 'NO DATA';
    }
  }
}
