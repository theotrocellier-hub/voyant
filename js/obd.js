// Dialogue avec un boîtier ELM327 Bluetooth LE (Vgate iCar Pro et compatibles) et lecture OBD-II :
// identification (service 09), état et tests antipollution (01 01), codes défaut mémorisés / en attente / permanents
// (03, 07, 0A), conditions au moment du défaut (02), ratés par cylindre (06), effacement (04) et données en direct (01).
// Tous les protocoles OBD (CAN 11/29 bits, KWP, ISO 9141, J1850) passent par la détection automatique du boîtier.
// Voitures récentes « OBD sur UDS » (SAE J1979-2) : mêmes valeurs demandées par 22 F4xx, défauts lus en UDS (19 02).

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
    if (i < 0) return;
    const rep = this.tampon.slice(0, i);
    this.tampon = this.tampon.slice(i + 1);
    this.retard = false; // le boîtier a fini (même une réponse arrivée trop tard) : il est de nouveau prêt
    if (this.attente){ const a = this.attente; this.attente = null; clearTimeout(a.minuterie); a.resolve(rep); }
    else if (rep.trim()) this.journal('< (en retard, ignorée) ' + rep.replace(/[\r\n]+/g, ' | ').trim());
    const f = this.surInvite; this.surInvite = null; f?.();
  }
  // attend l'invite « > » du boîtier (au plus `ms`)
  invite(ms){
    if (!this.retard) return Promise.resolve();
    return new Promise(r => { const m = setTimeout(() => { this.surInvite = null; r(); }, ms); this.surInvite = () => { clearTimeout(m); r(); }; });
  }
  // connexion perdue : plus rien ne part de cet objet (une nouvelle connexion en crée un autre)
  tuer(){ this.mort = true; if (this.attente){ const a = this.attente; this.attente = null; clearTimeout(a.minuterie); a.resolve('ERROR connexion perdue'); } }
  envoyer(cmd, delai = 5000){
    const lancer = async () => {
      if (this.mort) return 'ERROR connexion perdue';
      // réponse précédente pas encore finie (boîtier lent) : on la laisse finir au lieu de l'interrompre,
      // sinon elle serait prise pour la réponse à cette commande-ci
      if (this.retard){
        await this.invite(1500);
        if (this.retard && !this.mort){ this.t.ecrire('\r').catch(() => {}); await this.invite(1000); this.retard = false; }
        if (this.mort) return 'ERROR connexion perdue';
      }
      return new Promise(resolve => {
        this.tampon = '';
        this.attente = { resolve, minuterie: setTimeout(() => { this.attente = null; this.retard = true; resolve('TIMEOUT'); }, delai) };
        this.journal('> ' + cmd);
        this.t.ecrire(cmd + '\r').catch(e => {
          if (this.attente){ clearTimeout(this.attente.minuterie); this.attente = null; }
          resolve('ERROR ' + (e?.message || e?.name || 'écriture impossible'));
        });
      });
    };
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
  0x52: { nom: 'Part d\'éthanol dans l\'essence', u: '%', d: 0, f: pct },
  0x5B: { nom: 'Batterie hybride : durée de vie restante', u: '%', d: 0, f: pct },
  0x5C: { nom: 'Température de l\'huile', u: '°C', d: 0, f: b => b[0] - 40, repere: [-40, 130] },
  0x5E: { nom: 'Consommation instantanée', u: 'L/h', d: 1, f: b => AB(b) / 20 },
  // octet A : capteurs présents ; puis 2 octets par capteur (on affiche le capteur 1)
  0x78: { nom: 'Température d\'échappement', u: '°C', d: 0, f: b => b[0] & 1 ? AB(b.slice(1)) / 10 - 40 : NaN },
  // octet F : niveau du réservoir d'AdBlue (réactif NOx)
  0x85: { nom: 'Niveau d\'AdBlue', u: '%', d: 0, f: b => b.length >= 6 ? b[5] * 100 / 255 : NaN },
  0xA6: { nom: 'Kilométrage', u: 'km', d: 0, f: b => (b[0] * 16777216 + b[1] * 65536 + b[2] * 256 + b[3]) / 10 },
};
// type d'énergie (PID 51)
const ENERGIES = { 1: 'Essence', 2: 'Méthanol', 3: 'Éthanol', 4: 'Diesel', 5: 'GPL', 6: 'GNV', 7: 'Propane', 8: 'Électrique',
  9: 'Bicarburation (essence)', 10: 'Bicarburation (méthanol)', 11: 'Bicarburation (éthanol)', 12: 'Bicarburation (GPL)', 13: 'Bicarburation (GNV)',
  14: 'Bicarburation (propane)', 15: 'Bicarburation (électrique)', 16: 'Bicarburation (électrique et thermique)', 17: 'Hybride essence',
  18: 'Hybride éthanol', 19: 'Hybride diesel', 20: 'Hybride électrique', 21: 'Hybride', 22: 'Hybride (récupération d\'énergie)', 23: 'Bicarburation (diesel)' };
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
  'Filtre à particules essence', 'Sondes lambda', 'Chauffage des sondes lambda', 'Recirculation des gaz (EGR / VVT)'];
const MONITEURS_DIESEL = ['Catalyseur NMHC', 'Traitement des NOx (SCR)', null, 'Pression de suralimentation', null,
  'Capteurs de gaz d\'échappement', 'Filtre à particules', 'Recirculation des gaz (EGR / VVT)'];

const PROTOCOLES = { 1: 'SAE J1850 PWM', 2: 'SAE J1850 VPW', 3: 'ISO 9141-2', 4: 'ISO 14230 KWP (lent)', 5: 'ISO 14230 KWP (rapide)',
  6: 'CAN 11 bits 500 kbit/s', 7: 'CAN 29 bits 500 kbit/s', 8: 'CAN 11 bits 250 kbit/s', 9: 'CAN 29 bits 250 kbit/s', A: 'SAE J1939' };

export class ErreurVoiture extends Error {}
const VIN_OK = /^[A-HJ-NPR-Z0-9]{17}$/;
const vinDe = octets => { const t = String.fromCharCode(...octets.filter(o => o >= 0x30 && o <= 0x5A)); return t.length >= 17 ? t.slice(-17) : ''; };

// ---------- la voiture ----------
export class Voiture {
  // uds : false (OBD classique), 'obd' (OBD sur UDS, SAE J1979-2) ou 'moteur' (seul le calculateur moteur répond, en UDS)
  constructor(elm){ this.elm = elm; this.can = true; this.pids = new Set(); this.protocole = ''; this.uds = false; }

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
      if (await this.essayerUds(etape)) return;
      const brut = rep.replace(/\s+/g, '').toUpperCase();
      throw new ErreurVoiture(/UNABLETOCONNECT|NODATA|BUSINIT|TIMEOUT|ERROR/.test(brut)
        ? 'La voiture ne répond pas. Mets le contact (ou démarre le moteur), vérifie que le boîtier est bien enfoncé dans la prise, puis réessaie. '
          + 'Moto : il faut un câble adaptateur pour sa prise. Camion ou car (prise ronde à 9 broches) : pas pris en charge.'
        : 'Réponse inattendue de la voiture : ' + rep.trim().slice(0, 60));
    }
    const dpn = (await this.elm.envoyer('ATDPN', 2000)).replace(/[^0-9A-F]/gi, '').toUpperCase();
    this.protocole = dpn.length === 2 && dpn[0] === 'A' ? dpn[1] : dpn.slice(-1);
    this.can = /^[6-9A-C]$/.test(this.protocole);
    this.nomProtocole = PROTOCOLES[this.protocole] || 'inconnu';
    await this.lirePidsSupportes(msgs);
  }

  // pas de réponse à 01 00 : voiture récente « OBD sur UDS » (SAE J1979-2), ou calculateur moteur qui ne parle qu'UDS
  // (certaines électriques et hybrides). Lecture seule : rien n'est modifié.
  async essayerUds(etape){
    etape('Recherche des normes récentes');
    for (const p of ['6', '8']){
      await this.elm.envoyer('ATSP' + p, 1500);
      this.protocole = p;
      const ms = await this.service01(0x00, 3000, 'obd');
      if (ms.length){ this.uds = 'obd'; break; }
    }
    if (!this.uds){
      this.protocole = '6';
      await this.elm.envoyer('ATSP6', 1500);
      await this.adresser('7E0', '7E8');
      const r = await this.demander('3E00', 2000) || await this.demander('1003', 2000);
      await this.retablir();
      if (!r) return false;
      this.uds = 'moteur';
    }
    this.can = true;
    this.nomProtocole = PROTOCOLES[this.protocole] + (this.uds === 'obd' ? ' · OBD sur UDS (J1979-2)' : ' · UDS');
    if (this.uds === 'obd') await this.lirePidsSupportes(await this.service01(0x00, 3000));
    return true;
  }

  // service 01 (ou son équivalent 22 F4xx en OBD sur UDS) → messages au format [0x41, pid, données…]
  async service01(pid, delai = 2500, mode = this.uds){
    if (mode === 'moteur') return [];
    if (mode === 'obd'){
      return decouper(await this.elm.envoyer('22F4' + hex2(pid), delai))
        .filter(m => m[0] === 0x62 && m[1] === 0xF4 && m[2] === pid).map(m => [0x41, pid, ...m.slice(3)]);
    }
    return decouper(await this.elm.envoyer('01' + hex2(pid), delai)).filter(m => m[0] === 0x41 && m[1] === pid);
  }

  async lirePidsSupportes(premiers){
    const ajouter = (base, m) => { for (let i = 0; i < 32; i++) if (m[2 + (i >> 3)] & (0x80 >> (i & 7))) this.pids.add(base + i + 1); };
    premiers.filter(m => m.length >= 6).forEach(m => ajouter(0, m));
    for (let base = 0x20; base <= 0xE0 && this.pids.has(base); base += 0x20){
      const ms = (await this.service01(base, 4000)).filter(m => m.length >= 6);
      if (!ms.length) break;
      ms.forEach(m => ajouter(base, m));
    }
  }

  // état de santé de la batterie de traction (électriques et hybrides rechargeables, SAE J1979-3 : 22 F4 B2, A × 100 / 255)
  async santeBatterie(){
    if (!this.can) return null;
    const m = decouper(await this.elm.envoyer('22F4B2', 2500)).find(x => x[0] === 0x62 && x[1] === 0xF4 && x[2] === 0xB2 && x.length >= 4);
    return m ? m[3] * 100 / 255 : null;
  }

  // type d'énergie (essence, diesel, hybride, électrique…), si la voiture le donne
  async energie(){
    if (!this.pids.has(0x51)) return '';
    const m = (await this.service01(0x51))[0];
    return m ? ENERGIES[m[2]] || '' : '';
  }

  async tension(){
    const v = parseFloat((await this.elm.envoyer('ATRV', 2000)).replace(',', '.').replace(/[^0-9.]/g, ''));
    return Number.isFinite(v) && v > 3 && v < 40 ? v : null;
  }

  async vin(){
    if (this.uds) return this.vinUds();
    const lire = async () => {
      const ms = decouper(await this.elm.envoyer('0902', 5000)).filter(m => m[0] === 0x49 && m[1] === 0x02);
      if (!ms.length) return '';
      if (ms.length === 1) return vinDe(ms[0].slice(3));                    // CAN : un seul message réassemblé
      const lignes = ms.filter(m => m.length <= 7);                         // anciens protocoles : 5 lignes numérotées
      if (lignes.length === ms.length) return vinDe(lignes.sort((a, b) => a[2] - b[2]).flatMap(m => m.slice(3)));
      return ms.map(m => vinDe(m.slice(3))).find(v => VIN_OK.test(v)) || '';  // plusieurs calculateurs ont répondu
    };
    let vin = await lire();
    // deux calculateurs qui répondent en même temps peuvent mélanger leurs trames : on redemande au seul moteur
    if (!VIN_OK.test(vin) && /^[68]$/.test(this.protocole)){
      try { await this.adresser('7E0', '7E8'); vin = await lire() || vin; } finally { await this.retablir(); }
    }
    return VIN_OK.test(vin) ? vin : '';
  }
  async vinUds(){
    let vin = '';
    const m = decouper(await this.elm.envoyer('22F802', 3000)).find(x => x[0] === 0x62 && x[1] === 0xF8 && x[2] === 0x02);
    if (m) vin = vinDe(m.slice(3));
    if (!VIN_OK.test(vin)){ // identifiant VIN de la norme UDS, demandé au calculateur moteur
      try {
        await this.adresser('7E0', '7E8');
        const r = await this.demander('22F190', 3000);
        if (r?.ok && r.ok[1] === 0xF1 && r.ok[2] === 0x90) vin = vinDe(r.ok.slice(3));
      } finally { await this.retablir(); }
    }
    return VIN_OK.test(vin) ? vin : '';
  }

  // valeur d'un capteur en direct (service 01)
  async valeur(pid){
    if (!PIDS[pid]) return null;
    const ms = await this.service01(pid);
    return ms.length ? valeurPid(pid, ms[0].slice(2)) : null;
  }

  // voyant, nombre de codes et tests antipollution (01 01)
  // Plusieurs calculateurs peuvent répondre (moteur, boîte automatique, système hybride) : on fusionne.
  // Un test est « fait » seulement si tous les calculateurs qui le pratiquent l'ont fait.
  async etat(){
    const ms = (await this.service01(0x01, 4000)).filter(m => m.length >= 6);
    if (!ms.length) return null;
    const diesel = ms.some(m => m[3] & 0x08), tests = new Map();
    const noter = (nom, pret, continu = false) => {
      const t = tests.get(nom);
      if (t) t.pret = t.pret && pret; else tests.set(nom, { nom, pret, ...(continu ? { continu } : {}) });
    };
    for (const m of ms){
      const B = m[3], C = m[4], D = m[5];
      [['Ratés d\'allumage', 0], ['Système d\'alimentation', 1], ['Composants', 2]].forEach(([nom, bit]) => {
        if (B & (1 << bit)) noter(nom, !(B & (1 << (bit + 4))), true);
      });
      (B & 0x08 ? MONITEURS_DIESEL : MONITEURS_ESSENCE).forEach((nom, bit) => { if (nom && (C & (1 << bit))) noter(nom, !(D & (1 << bit))); });
    }
    return { voyant: ms.some(x => x[2] & 0x80), nb: ms.reduce((n, x) => n + (x[2] & 0x7F), 0), diesel, moniteurs: [...tests.values()] };
  }

  // compteurs de ratés d'allumage par cylindre (service 06, CAN) : moyenne des 10 derniers trajets et trajet en cours
  // Réponse : 46 puis blocs de 9 octets (OBDMID, TID, unité, valeur ×2, minimum ×2, maximum ×2). MID A2 = cylindre 1.
  async ratesCylindres(){
    if (!this.can || this.uds) return null;
    const sup = decouper(await this.elm.envoyer('06A0', 3000)).find(m => m[0] === 0x46 && m[1] === 0xA0 && m.length >= 6);
    if (!sup) return null;
    const cylindres = [];
    for (let mid = 0xA2; mid <= 0xAD; mid++){
      const i = mid - 0xA1;
      if (!(sup[2 + (i >> 3)] & (0x80 >> (i & 7)))) continue;
      const m = decouper(await this.elm.envoyer('06' + hex2(mid), 3000)).find(x => x[0] === 0x46 && x[1] === mid);
      if (!m) continue;
      const d = m.slice(1), c = { n: mid - 0xA1, moyenne: null, trajet: null };
      for (let j = 0; j + 9 <= d.length; j += 9){
        if (d[j] !== mid) continue;
        if (d[j + 1] === 0x0B) c.moyenne = d[j + 3] * 256 + d[j + 4];
        if (d[j + 1] === 0x0C) c.trajet = d[j + 3] * 256 + d[j + 4];
      }
      if (c.moyenne != null || c.trajet != null) cylindres.push(c);
    }
    return cylindres.length ? cylindres : null;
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
    if (this.uds) return null;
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
    if (this.uds){ // UDS : effacement de tous les défauts du calculateur moteur
      try { await this.adresser('7E0', '7E8'); return !!(await this.demander('14FFFFFF', 8000))?.ok; }
      finally { await this.retablir(); }
    }
    const r = (await this.elm.envoyer('04', 8000)).replace(/\s+/g, '').toUpperCase();
    return r.includes('44');
  }

  // ----- dialogue direct avec un calculateur (CAN 11 bits) -----
  // ext : adresse étendue (BMW, MINI : 1er octet de chaque trame = adresse du calculateur)
  async adresser(tx, rx, ext = ''){
    if (this.adresse === tx + rx + ext) return;
    const cea = ext ? ['ATCEA' + ext] : this.etendu ? ['ATCEA'] : [];
    for (const c of ['ATSH' + tx, 'ATCRA' + rx, ...cea, 'ATFCSH' + tx, 'ATFCSD' + ext + '300000', 'ATFCSM1']) await this.elm.envoyer(c, 1500);
    this.etendu = !!ext; this.adresse = tx + rx + ext;
  }
  // remet le boîtier en mode OBD standard (diagnostic, valeurs en direct)
  async retablir(){
    this.adresse = null;
    if (this.etendu){ await this.elm.envoyer('ATCEA', 1500); this.etendu = false; }
    await this.elm.envoyer('ATD', 2000);
    for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1', 'ATSP' + (this.protocole || '0')]) await this.elm.envoyer(c, 1500);
  }
  // requête au calculateur adressé → { ok: octets } | { refus: code } | null (aucune réponse)
  async demander(req, delai = 2500){
    const svc = parseInt(req.slice(0, 2), 16);
    let ms = decouper(await this.elm.envoyer(req, delai));
    if (this.etendu) ms = ms.map(m => m[0] === 0xF1 && m.length > 1 ? m.slice(1) : m); // adresse du testeur renvoyée en tête
    const pos = ms.find(m => m[0] === svc + 0x40);
    if (pos) return { ok: pos };
    const neg = ms.find(m => m[0] === 0x7F && m[1] === svc && m[2] !== 0x78);
    if (neg) return { refus: neg[2] };
    return ms.length ? { refus: -1 } : null;
  }
}
