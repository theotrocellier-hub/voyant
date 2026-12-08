// Dialogue avec un boîtier ELM327 Bluetooth LE (Vgate iCar Pro et compatibles) et lecture OBD-II :
// identification (service 09), état et tests antipollution (01 01), codes défaut mémorisés / en attente / permanents
// (03, 07, 0A), conditions au moment du défaut (02), effacement (04) et données en direct (01).

export const pause = ms => new Promise(r => setTimeout(r, ms));
const hex2 = n => n.toString(16).toUpperCase().padStart(2, '0');

// ---------- Bluetooth ----------
// Services BLE connus des boîtiers ELM327 (Vgate iCar Pro en premier)
const SERVICES_BLE = [
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Vgate iCar Pro BLE 4.0
  '0000fff0-0000-1000-8000-00805f9b34fb',
  '0000ffe0-0000-1000-8000-00805f9b34fb',
  '000018f0-0000-1000-8000-00805f9b34fb',
  '0000ae30-0000-1000-8000-00805f9b34fb',
  '6e400001-b5a3-f393-e0a9-e50e24dcca9e', // Nordic UART (nombreux clones)
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // Microchip (OBDLink CX / MX+)
  '0000beef-0000-1000-8000-00805f9b34fb',
  'e47c8027-cca1-4e3b-981f-bdc47abeb5b5',
  '1cce1ea8-bd34-4813-a00a-c76e028fadcb',
  '00010203-0405-0607-0809-0a0b0c0d1910',
];
// Bluefy (iPhone) respecte la casse des noms : on couvre les variantes courantes
const NOMS = ['IOS', 'iOS', 'Ios', 'ios', 'Android', 'android', 'ANDROID', 'V-LINK', 'V-Link', 'Vlink', 'VLINK', 'vLink',
  'vLinker', 'OBD', 'Obd', 'obd', 'iCar', 'ICAR', 'Vgate', 'VGATE', 'ELM', 'elm', 'OBDLink', 'OBDLINK', 'Veepeak', 'VEEPEAK',
  'KONNWEI', 'Konnwei', 'Viecar', 'VIECAR', 'LELink', 'LELINK'];

export class TransportBle {
  constructor(device = null){
    this.onData = () => {}; this.onClose = () => {}; this.dec = new TextDecoder(); this.device = device; this.ferme = false;
    this.surDonnees = e => { const v = e.target.value; this.onData(this.dec.decode(new Uint8Array(v.buffer, v.byteOffset, v.byteLength))); };
  }
  get nom(){ return this.device?.name || 'Boîtier'; }
  // boîtiers déjà autorisés dans ce navigateur (Chrome, quand il le permet) : reconnexion sans la liste de choix
  static async connus(){
    try { return navigator.bluetooth?.getDevices ? await navigator.bluetooth.getDevices() : []; } catch { return []; }
  }
  async ouvrir(tous = false){
    if (!navigator.bluetooth) throw Object.assign(new Error('Bluetooth indisponible dans ce navigateur'), { code: 'SANS_BLUETOOTH' });
    if (!this.device){
      const opts = tous ? { acceptAllDevices: true, optionalServices: SERVICES_BLE }
        : { filters: [...NOMS.map(namePrefix => ({ namePrefix })), ...SERVICES_BLE.map(s => ({ services: [s] }))], optionalServices: SERVICES_BLE };
      this.device = await navigator.bluetooth.requestDevice(opts);
    } else await this.attendreAnnonce();
    this.device.addEventListener('gattserverdisconnected', () => { if (!this.ferme) this.onClose(); });
    await this.brancher();
  }
  // boîtier mémorisé : attend qu'il se signale (sinon la connexion échoue s'il n'a pas encore été vu)
  async attendreAnnonce(){
    if (!this.device.watchAdvertisements) return;
    const stop = new AbortController();
    try {
      await Promise.race([
        new Promise(ok => { this.device.addEventListener('advertisementreceived', ok, { once: true }); this.device.watchAdvertisements({ signal: stop.signal }).catch(ok); }),
        pause(6000),
      ]);
    } finally { stop.abort(); }
  }
  async brancher(){
    let serveur;
    for (let k = 0; ; k++){
      try { serveur = await this.device.gatt.connect(); break; }
      catch (e){ if (k >= 2) throw e; await pause(800); }
    }
    let rx = null, tx = null;
    for (const uuid of SERVICES_BLE){
      let svc;
      try { svc = await serveur.getPrimaryService(uuid); } catch { continue; }
      let n = null, w = null;
      for (const c of await svc.getCharacteristics()){
        const p = c.properties;
        if (!n && (p.notify || p.indicate)) n = c;
        if (!w && (p.write || p.writeWithoutResponse)) w = c;
      }
      if (n && w){ rx = n; tx = w; break; }
    }
    if (!rx) throw new Error("Cet appareil n'est pas un boîtier OBD reconnu");
    this.tx = tx;
    rx.addEventListener('characteristicvaluechanged', this.surDonnees); // même fonction : jamais branchée deux fois
    await rx.startNotifications();
  }
  // après une coupure : 3 essais espacés
  async reconnecter(){
    for (let k = 0; k < 3 && !this.ferme; k++){
      try { await this.brancher(); return true; } catch { await pause(1500); }
    }
    return false;
  }
  async ecrire(txt){
    const data = new TextEncoder().encode(txt);
    const sansReponse = this.tx.properties.writeWithoutResponse && this.tx.writeValueWithoutResponse;
    for (let i = 0; i < data.length; i += 20){
      const morceau = data.slice(i, i + 20);
      if (sansReponse) await this.tx.writeValueWithoutResponse(morceau);
      else if (this.tx.writeValueWithResponse) await this.tx.writeValueWithResponse(morceau);
      else await this.tx.writeValue(morceau);
    }
  }
  fermer(){ this.ferme = true; try { if (this.device?.gatt.connected) this.device.gatt.disconnect(); } catch {} setTimeout(() => this.onClose(), 0); }
}

// ---------- ELM327 : une commande à la fois, réponse complète quand le boîtier affiche « > » ----------
export class Elm {
  constructor(transport, journal = () => {}){
    this.t = transport; this.journal = journal; this.tampon = ''; this.attente = null; this.file = Promise.resolve();
    transport.onData = d => this.recevoir(d);
  }
  recevoir(d){
    this.tampon += d;
    const i = this.tampon.indexOf('>');
    if (i >= 0 && this.attente){
      const rep = this.tampon.slice(0, i);
      this.tampon = this.tampon.slice(i + 1);
      const a = this.attente; this.attente = null; clearTimeout(a.minuterie); a.resolve(rep);
    }
  }
  envoyer(cmd, delai = 5000){
    const lancer = () => new Promise(resolve => {
      this.tampon = '';
      this.attente = { resolve, minuterie: setTimeout(() => { this.attente = null; resolve('TIMEOUT'); }, delai) };
      this.journal('> ' + cmd);
      this.t.ecrire(cmd + '\r').catch(e => {
        if (this.attente){ clearTimeout(this.attente.minuterie); this.attente = null; }
        resolve('ERROR ' + e.message);
      });
    });
    const p = this.file.then(lancer);
    this.file = p.catch(() => {});
    return p.then(r => { this.journal('< ' + r.replace(/[\r\n]+/g, ' | ').trim()); return r; });
  }
}

const ERREURS = /^(NODATA|\?|UNABLETOCONNECT|CANERROR|BUSERROR|BUSBUSY|STOPPED|BUFFERFULL|ERROR|TIMEOUT|DATAERROR|FBERROR|LVRESET|ACTALERT|<RXERROR)/;

// Réponse brute → liste de messages (tableaux d'octets). Gère les trames multiples CAN (« 014 », « 0: », « 1: »…)
// et les réponses de plusieurs calculateurs ou sur plusieurs lignes.
export function decouper(brut){
  const lignes = brut.replace(/\0/g, '').split(/[\r\n]+/)
    .map(l => l.replace(/\s+/g, '').toUpperCase())
    .filter(l => l && !l.startsWith('SEARCHING') && !l.startsWith('BUSINIT'));
  const sortie = []; let cur = null;
  for (const l of lignes){
    if (ERREURS.test(l)){ cur = null; continue; }
    if (/^[0-9A-F]{3}$/.test(l)){ cur = { n: parseInt(l, 16), hex: '' }; sortie.push(cur); continue; }
    const m = l.match(/^([0-9A-F]):([0-9A-F]*)$/);
    if (m){ if (!cur){ cur = { n: null, hex: '' }; sortie.push(cur); } cur.hex += m[2]; continue; }
    cur = null;
    if (/^([0-9A-F]{2})+$/.test(l)) sortie.push({ n: null, hex: l });
  }
  return sortie.map(m => {
    const h = m.n ? m.hex.slice(0, m.n * 2) : m.hex, o = [];
    for (let i = 0; i + 1 < h.length; i += 2) o.push(parseInt(h.slice(i, i + 2), 16));
    return o;
  }).filter(o => o.length);
}

export function codeDtc(a, b){
  if (!a && !b) return null;
  return 'PCBU'[a >> 6] + ((a >> 4) & 3) + (a & 0xF).toString(16).toUpperCase() + hex2(b);
}

// ---------- valeurs (service 01 et 02) ----------
const AB = b => b[0] * 256 + b[1];
const pct = b => b[0] * 100 / 255;
const temp = b => b[0] - 40;
const corr = b => b[0] / 1.28 - 100;
// nom, unité, décimales, conversion ; `repere` : plage normale indicative (moteur chaud) pour signaler une valeur étrange
export const PIDS = {
  0x04: { nom: 'Charge du moteur', u: '%', d: 0, f: pct },
  0x05: { nom: 'Température du moteur', u: '°C', d: 0, f: temp, repere: [-40, 108] },
  0x06: { nom: 'Correction de mélange immédiate (rangée 1)', u: '%', d: 1, f: corr, repere: [-12, 12] },
  0x07: { nom: 'Correction de mélange apprise (rangée 1)', u: '%', d: 1, f: corr, repere: [-10, 10] },
  0x08: { nom: 'Correction de mélange immédiate (rangée 2)', u: '%', d: 1, f: corr, repere: [-12, 12] },
  0x09: { nom: 'Correction de mélange apprise (rangée 2)', u: '%', d: 1, f: corr, repere: [-10, 10] },
  0x0A: { nom: 'Pression d\'essence', u: 'kPa', d: 0, f: b => b[0] * 3 },
  0x0B: { nom: 'Pression d\'admission', u: 'kPa', d: 0, f: b => b[0] },
  0x0C: { nom: 'Régime moteur', u: 'tr/min', d: 0, f: b => AB(b) / 4 },
  0x0D: { nom: 'Vitesse', u: 'km/h', d: 0, f: b => b[0] },
  0x0E: { nom: 'Avance à l\'allumage', u: '°', d: 1, f: b => b[0] / 2 - 64 },
  0x0F: { nom: 'Température de l\'air admis', u: '°C', d: 0, f: temp },
  0x10: { nom: 'Débit d\'air (débitmètre)', u: 'g/s', d: 1, f: b => AB(b) / 100 },
  0x11: { nom: 'Ouverture du papillon', u: '%', d: 0, f: pct },
  0x1F: { nom: 'Temps depuis le démarrage', u: 's', d: 0, f: AB },
  0x21: { nom: 'Distance parcourue voyant allumé', u: 'km', d: 0, f: AB },
  0x23: { nom: 'Pression de la rampe d\'injection', u: 'bar', d: 0, f: b => AB(b) / 10 },
  0x2C: { nom: 'Vanne EGR commandée', u: '%', d: 0, f: pct },
  0x2F: { nom: 'Niveau de carburant', u: '%', d: 0, f: pct },
  0x30: { nom: 'Mises en température depuis l\'effacement', u: '', d: 0, f: b => b[0] },
  0x31: { nom: 'Distance depuis l\'effacement des codes', u: 'km', d: 0, f: AB },
  0x33: { nom: 'Pression atmosphérique', u: 'kPa', d: 0, f: b => b[0] },
  0x3C: { nom: 'Température du catalyseur', u: '°C', d: 0, f: b => AB(b) / 10 - 40 },
  0x42: { nom: 'Tension du calculateur', u: 'V', d: 1, f: b => AB(b) / 1000, repere: [11.8, 15] },
  0x45: { nom: 'Position relative du papillon', u: '%', d: 0, f: pct },
  0x46: { nom: 'Température extérieure', u: '°C', d: 0, f: temp },
  0x49: { nom: 'Pédale d\'accélérateur', u: '%', d: 0, f: pct },
  0x4D: { nom: 'Temps de marche voyant allumé', u: 'min', d: 0, f: AB },
  0x4E: { nom: 'Temps depuis l\'effacement des codes', u: 'min', d: 0, f: AB },
  0x5C: { nom: 'Température de l\'huile', u: '°C', d: 0, f: b => b[0] - 40, repere: [-40, 130] },
  0x5E: { nom: 'Consommation instantanée', u: 'L/h', d: 1, f: b => AB(b) / 20 },
};
export function valeurPid(pid, octets){
  const p = PIDS[pid];
  if (!p || !octets.length) return null;
  const v = p.f(octets);
  if (!Number.isFinite(v)) return null;
  const hors = p.repere && (v < p.repere[0] || v > p.repere[1]);
  return { pid, nom: p.nom, valeur: v, unite: p.u, d: p.d, hors };
}

// tests antipollution (« moniteurs ») de 01 01, octets C et D selon le type d'allumage
const MONITEURS_ESSENCE = ['Catalyseur', 'Catalyseur chauffé', 'Récupération des vapeurs d\'essence', 'Air secondaire',
  'Climatisation', 'Sondes lambda', 'Chauffage des sondes lambda', 'Recirculation des gaz (EGR / VVT)'];
const MONITEURS_DIESEL = ['Catalyseur NMHC', 'Traitement des NOx (SCR)', null, 'Pression de suralimentation', null,
  'Capteurs de gaz d\'échappement', 'Filtre à particules', 'Recirculation des gaz (EGR / VVT)'];

const PROTOCOLES = { 1: 'SAE J1850 PWM', 2: 'SAE J1850 VPW', 3: 'ISO 9141-2', 4: 'ISO 14230 KWP (lent)', 5: 'ISO 14230 KWP (rapide)',
  6: 'CAN 11 bits 500 kbit/s', 7: 'CAN 29 bits 500 kbit/s', 8: 'CAN 11 bits 250 kbit/s', 9: 'CAN 29 bits 250 kbit/s', A: 'SAE J1939' };

export class ErreurVoiture extends Error {}

// ---------- la voiture ----------
export class Voiture {
  constructor(elm){ this.elm = elm; this.can = true; this.pids = new Set(); this.protocole = ''; }

  // prépare le boîtier puis établit le dialogue avec la voiture
  async connecter(etape = () => {}){
    etape('Préparation du boîtier');
    let r = await this.elm.envoyer('ATZ', 4000);
    if (/TIMEOUT/.test(r)) r = await this.elm.envoyer('ATZ', 5000); // certains boîtiers ratent le premier
    this.version = (r.match(/ELM327\s*v?[\d.]+/i) || [''])[0];
    for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1', 'ATSP0']) await this.elm.envoyer(c, 2000);
    etape('Connexion à la voiture');
    let rep = '', msgs = [];
    for (let k = 0; k < 2 && !msgs.length; k++){
      rep = await this.elm.envoyer('0100', 15000); // la recherche automatique du protocole peut être longue
      msgs = decouper(rep).filter(m => m[0] === 0x41 && m[1] === 0x00);
    }
    if (!msgs.length){
      const brut = rep.replace(/\s+/g, '').toUpperCase();
      throw new ErreurVoiture(/UNABLETOCONNECT|NODATA|BUSINIT|TIMEOUT|ERROR/.test(brut)
        ? 'La voiture ne répond pas. Mets le contact (ou démarre le moteur), vérifie que le boîtier est bien enfoncé dans la prise, puis réessaie.'
        : 'Réponse inattendue de la voiture : ' + rep.trim().slice(0, 60));
    }
    const dpn = (await this.elm.envoyer('ATDPN', 2000)).replace(/[^0-9A-F]/gi, '').toUpperCase();
    this.protocole = dpn.length === 2 && dpn[0] === 'A' ? dpn[1] : dpn.slice(-1);
    this.can = /^[6-9A-C]$/.test(this.protocole);
    this.nomProtocole = PROTOCOLES[this.protocole] || 'inconnu';
    await this.lirePidsSupportes(msgs);
  }

  async lirePidsSupportes(premiers){
    const ajouter = (base, m) => { for (let i = 0; i < 32; i++) if (m[2 + (i >> 3)] & (0x80 >> (i & 7))) this.pids.add(base + i + 1); };
    premiers.forEach(m => ajouter(0, m));
    for (let base = 0x20; base <= 0xC0 && this.pids.has(base); base += 0x20){
      const ms = decouper(await this.elm.envoyer('01' + hex2(base), 4000)).filter(m => m[0] === 0x41 && m[1] === base && m.length >= 6);
      if (!ms.length) break;
      ms.forEach(m => ajouter(base, m));
    }
  }

  async tension(){
    const v = parseFloat((await this.elm.envoyer('ATRV', 2000)).replace(',', '.').replace(/[^0-9.]/g, ''));
    return Number.isFinite(v) && v > 3 && v < 40 ? v : null;
  }

  async vin(){
    const ms = decouper(await this.elm.envoyer('0902', 5000)).filter(m => m[0] === 0x49 && m[1] === 0x02);
    if (!ms.length) return '';
    let octets;
    if (ms.length === 1) octets = ms[0].slice(3);               // CAN : un seul message réassemblé
    else octets = ms.sort((a, b) => a[2] - b[2]).flatMap(m => m.slice(3)); // anciens protocoles : 5 lignes numérotées
    const txt = String.fromCharCode(...octets.filter(o => o >= 0x30 && o <= 0x5A));
    return txt.length >= 17 ? txt.slice(-17) : '';
  }

  // valeur d'un capteur en direct (service 01)
  async valeur(pid){
    if (!PIDS[pid]) return null;
    const ms = decouper(await this.elm.envoyer('01' + hex2(pid), 2500)).filter(m => m[0] === 0x41 && m[1] === pid);
    return ms.length ? valeurPid(pid, ms[0].slice(2)) : null;
  }

  // voyant, nombre de codes et tests antipollution (01 01)
  async etat(){
    const ms = decouper(await this.elm.envoyer('0101', 4000)).filter(m => m[0] === 0x41 && m[1] === 0x01 && m.length >= 6);
    if (!ms.length) return null;
    const m = ms[0], B = m[3], C = m[4], D = m[5], diesel = !!(B & 0x08);
    const moniteurs = [];
    [['Ratés d\'allumage', 0], ['Système d\'alimentation', 1], ['Composants', 2]].forEach(([nom, bit]) => {
      if (B & (1 << bit)) moniteurs.push({ nom, pret: !(B & (1 << (bit + 4))), continu: true });
    });
    (diesel ? MONITEURS_DIESEL : MONITEURS_ESSENCE).forEach((nom, bit) => {
      if (nom && (C & (1 << bit))) moniteurs.push({ nom, pret: !(D & (1 << bit)) });
    });
    return { voyant: ms.some(x => x[2] & 0x80), nb: ms.reduce((n, x) => n + (x[2] & 0x7F), 0), diesel, moniteurs };
  }

  // codes défaut : '03' mémorisés, '07' en attente, '0A' permanents
  async codes(service){
    const id = parseInt(service, 16) + 0x40, liste = new Set();
    for (const m of decouper(await this.elm.envoyer(service, 6000))){
      if (m[0] !== id) continue;
      const octets = this.can ? m.slice(2, 2 + 2 * m[1]) : m.slice(1); // en CAN, le 2e octet donne le nombre de codes
      for (let i = 0; i + 1 < octets.length; i += 2){ const c = codeDtc(octets[i], octets[i + 1]); if (c) liste.add(c); }
    }
    return [...liste];
  }

  // conditions enregistrées au moment du défaut (service 02, image n°0)
  async conditions(){
    const lire = async pid => decouper(await this.elm.envoyer('02' + hex2(pid) + '00', 3000)).find(m => m[0] === 0x42 && m[1] === pid) || null;
    const d = await lire(0x02);
    const code = d && codeDtc(d[3], d[4]);
    if (!code) return null;
    const valeurs = [];
    for (const pid of [0x05, 0x0C, 0x0D, 0x04, 0x11, 0x0B, 0x0F, 0x10, 0x06, 0x07]){
      if (!this.pids.has(pid)) continue;
      const m = await lire(pid);
      const v = m && valeurPid(pid, m.slice(3));
      if (v) valeurs.push(v);
    }
    return { code, valeurs };
  }

  // efface les codes et remet à zéro les tests antipollution (service 04)
  async effacer(){
    const r = (await this.elm.envoyer('04', 8000)).replace(/\s+/g, '').toUpperCase();
    return r.includes('44');
  }

  // ----- dialogue direct avec un calculateur (CAN 11 bits) -----
  async adresser(tx, rx){
    if (this.adresse === tx + rx) return;
    for (const c of ['ATSH' + tx, 'ATCRA' + rx, 'ATFCSH' + tx, 'ATFCSD300000', 'ATFCSM1']) await this.elm.envoyer(c, 1500);
    this.adresse = tx + rx;
  }
  // remet le boîtier en mode OBD standard (diagnostic, valeurs en direct)
  async retablir(){
    this.adresse = null;
    await this.elm.envoyer('ATD', 2000);
    for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1', 'ATSP' + (this.protocole || '0')]) await this.elm.envoyer(c, 1500);
  }
  // requête au calculateur adressé → { ok: octets } | { refus: code } | null (aucune réponse)
  async demander(req, delai = 2500){
    const svc = parseInt(req.slice(0, 2), 16);
    const ms = decouper(await this.elm.envoyer(req, delai));
    const pos = ms.find(m => m[0] === svc + 0x40);
    if (pos) return { ok: pos };
    const neg = ms.find(m => m[0] === 0x7F && m[1] === svc && m[2] !== 0x78);
    if (neg) return { refus: neg[2] };
    return ms.length ? { refus: -1 } : null;
  }
}
