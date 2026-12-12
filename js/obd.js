// Dialogue avec un boîtier ELM327 Bluetooth LE (Vgate iCar Pro et compatibles) et lecture OBD-II :
// identification (service 09), état et tests antipollution (01 01), codes défaut mémorisés / en attente / permanents
// (03, 07, 0A), conditions au moment du défaut (02), ratés par cylindre (06), effacement (04) et données en direct (01).
// Tous les protocoles OBD (CAN 11/29 bits, KWP, ISO 9141, J1850) passent par la détection automatique du boîtier.
// Voitures récentes « OBD sur UDS » (SAE J1979-2) : mêmes valeurs demandées par 22 F4xx, défauts lus en UDS (19 02).

import { lireJ1939, decoderDm, COMPTEURS } from './j1939.js';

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

// la question n'a pas eu de vraie réponse (délai dépassé, erreur du boîtier ou du réseau de la voiture, liaison coupée),
// à distinguer de « NO DATA », que certaines voitures répondent quand elles n'ont aucun défaut
export function lectureRatee(brut){
  if (decouper(brut).length) return false;
  const t = brut.replace(/\s+/g, '').toUpperCase();
  return !t || !/^(SEARCHING\.*)?NODATA$/.test(t.replace(/BUSINIT:?\.*(OK)?/g, ''));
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

// Réglages de la ligne qui ont marché la dernière fois (protocole confirmé par le calculateur moteur, et réglages de
// secours trouvés par la recherche approfondie) : essayés en premier, la connexion est plus rapide et plus sûre.
const LIGNE = 'voyant:ligne';
const ligneMem = () => { try { const o = JSON.parse(localStorage.getItem(LIGNE)); return o && /^[1-9A-C]$/.test(o.p) ? o : null; } catch { return null; } };
const ligneCmds = o => o ? [...(o.kw0 ? ['ATKW0'] : []), ...(o.ib ? ['ATIB' + o.ib] : []), ...(o.st ? ['ATST' + o.st] : [])] : [];
const NORMAUX = ['ATKW1', 'ATIB10', 'ATST32'];
// Recherche approfondie (reprise d'OBD iCar Pro) : chaque protocole un par un, puis les réglages de secours de la notice
// ELM327 (mots clés non standard ATKW0, ligne K à 9 600 bauds, attente longue). Uniquement la question « 01 00 ».
const PROFOND = [{ p: '6' }, { p: '8' }, { p: '7' }, { p: '9' }, { p: '5' }, { p: '4' }, { p: '3' },
  { p: '5', kw0: 1 }, { p: '4', kw0: 1 }, { p: '3', kw0: 1 }, { p: '3', kw0: 1, ib: '96' }, { p: '4', kw0: 1, ib: '96' }, { p: '1' }, { p: '2' }];
const repond0100 = r => decouper(r).filter(m => m[0] === 0x41 && m[1] === 0x00);
const VIN_OK = /^[A-HJ-NPR-Z0-9]{17}$/;
const vinDe = octets => { const t = String.fromCharCode(...octets.filter(o => o >= 0x30 && o <= 0x5A)); return t.length >= 17 ? t.slice(-17) : ''; };

// ---------- la voiture ----------
export class Voiture {
  // uds : false (OBD classique), 'obd' (OBD sur UDS, SAE J1979-2) ou 'moteur' (seul le calculateur moteur répond, en UDS)
  constructor(elm){ this.elm = elm; this.can = true; this.pids = new Set(); this.protocole = ''; this.uds = false; }

  // prépare le boîtier puis établit le dialogue avec la voiture
  // profond : essayer aussi chaque protocole un par un (environ 1 minute) si rien ne répond
  async connecter(etape = () => {}, { profond = false } = {}){
    const E = this.elm;
    etape('Préparation du boîtier');
    let r = await E.envoyer('ATZ', 4000);
    if (/TIMEOUT/.test(r)) r = await E.envoyer('ATZ', 5000); // certains boîtiers ratent le premier
    this.version = (r.match(/ELM327\s*v?[\d.]+/i) || [''])[0];
    for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1']) await E.envoyer(c, 2000);
    this.endormie = false; this.extra = {};
    const mem = ligneMem();
    let rep = '', msgs = [];
    etape('Connexion à la voiture');
    if (mem){ // d'abord la façon de parler de la dernière fois : rapide
      for (const c of ligneCmds(mem)) await E.envoyer(c, 2000);
      await E.envoyer('ATSP' + mem.p, 2000);
      rep = await E.envoyer('0100', 10000); msgs = repond0100(rep);
      if (msgs.length) this.extra = { kw0: mem.kw0, ib: mem.ib, st: mem.st };
      else if (ligneCmds(mem).length) for (const c of NORMAUX) await E.envoyer(c, 1500);
    }
    if (!msgs.length){
      if (mem) etape('Recherche du protocole de la voiture');
      await E.envoyer('ATSP0', 2000);
      for (let k = 0; k < 2 && !msgs.length; k++){
        rep = await E.envoyer('0100', 15000); // la recherche automatique du protocole peut être longue
        msgs = repond0100(rep);
      }
    }
    let j1939Essaye = false;
    if (!msgs.length){
      if (await this.essayerUds(etape)) return;
      const volts = await this.tension() || 0;
      // circuit 24 V (camion, car, engin) : la norme poids lourds J1939 d'abord
      if (volts >= 18){ j1939Essaye = true; if (await this.essayerJ1939(etape)) return; }
      // moteur qui tourne (plus de 13 V) : la voiture doit répondre, la recherche approfondie part toute seule
      if (profond || volts >= 13) msgs = await this.rechercheProfonde(etape) || [];
    }
    if (!msgs.length){
      const bus = await this.reseauSansContact(etape);
      if (bus === true) return;
      if (bus) msgs = bus;
    }
    if (!msgs.length && !j1939Essaye && await this.essayerJ1939(etape)) return;
    if (!msgs.length){
      const brut = rep.replace(/\s+/g, '').toUpperCase();
      const e = new ErreurVoiture(/UNABLETOCONNECT|NODATA|BUSINIT|TIMEOUT|ERROR|^$/.test(brut)
        ? 'La voiture ne répond pas. Mets le contact (ou démarre le moteur), vérifie que le boîtier est bien enfoncé dans la prise, puis réessaie. '
          + 'Moto : il faut un câble adaptateur pour sa prise. Camion ou car (prise ronde à 9 broches) : pas pris en charge.'
        : 'Réponse inattendue de la voiture : ' + rep.trim().slice(0, 60));
      e.muette = !profond; // l'appli propose alors la recherche approfondie
      throw e;
    }
    await this.finir(msgs);
  }

  // la voiture répond : protocole retenu pour la prochaine fois, capteurs disponibles, mode rapide
  async finir(msgs){
    const dpn = (await this.elm.envoyer('ATDPN', 2000)).replace(/[^0-9A-F]/gi, '').toUpperCase();
    this.protocole = dpn.length === 2 && dpn[0] === 'A' ? dpn[1] : dpn.slice(-1);
    this.can = /^[6-9A-C]$/.test(this.protocole);
    this.nomProtocole = (PROTOCOLES[this.protocole] || 'inconnu') + (this.extra?.kw0 || this.extra?.ib ? ' · réglages de secours' : '');
    if (/^[1-9A-C]$/.test(this.protocole)) try { localStorage.setItem(LIGNE, JSON.stringify({ p: this.protocole, ...this.extra })); } catch {}
    await this.lirePidsSupportes(msgs);
    // « 01 00 1 » : le boîtier rend la main dès la 1re réponse au lieu d'attendre d'éventuels autres calculateurs (direct plus fluide)
    this.rapide = repond0100(await this.elm.envoyer('01001', 3000)).length > 0;
    this.elm.journal('# Réponses rapides : ' + (this.rapide ? 'oui' : 'non'));
  }

  async rechercheProfonde(etape){
    const E = this.elm;
    let noKw = false, noIb = false, trouve = null, msgs = [];
    E.journal('# Recherche approfondie : protocole par protocole');
    try {
      await E.envoyer('ATAT1', 1500); await E.envoyer('ATSTFF', 1500);
      for (const [i, t] of PROFOND.entries()){
        if (E.mort) return null;
        if (t.kw0 && noKw || t.ib && noIb) continue;
        etape(`Recherche approfondie (jusqu'à 1 minute), essai ${i + 1} sur ${PROFOND.length} : ${PROTOCOLES[t.p]}${t.kw0 ? ', mode secours' : ''}${t.ib ? ', 9 600 bauds' : ''}`);
        if (/\?/.test(await E.envoyer('ATKW' + (t.kw0 ? 0 : 1), 1500)) && t.kw0){ noKw = true; continue; }
        if (/\?/.test(await E.envoyer('ATIB' + (t.ib || '10'), 1500)) && t.ib){ noIb = true; continue; }
        await E.envoyer('ATSP' + t.p, 1500);
        msgs = repond0100(await E.envoyer('0100', /^[345]$/.test(t.p) ? 9000 : 4000));
        if (msgs.length){ trouve = t; break; }
      }
      if (!trouve){ E.journal('# Recherche approfondie : aucune réponse'); return null; }
      // l'attente longue est-elle nécessaire ? sinon retour à l'attente normale (plus rapide)
      this.extra = { ...(trouve.kw0 ? { kw0: 1 } : {}), ...(trouve.ib ? { ib: trouve.ib } : {}) };
      await E.envoyer('ATST32', 1500);
      const m2 = repond0100(await E.envoyer('0100', 5000));
      if (m2.length) msgs = m2; else { this.extra.st = 'FF'; await E.envoyer('ATSTFF', 1500); }
      E.journal('# Recherche approfondie : la voiture répond en ' + PROTOCOLES[trouve.p] + ' ' + JSON.stringify(this.extra));
      return msgs;
    } finally {
      if (!trouve && !E.mort) for (const c of NORMAUX) await E.envoyer(c, 1500);
    }
  }

  // Contact coupé : le moteur dort, mais le réseau CAN répond souvent encore (boîtier habitacle, tableau de bord…).
  // « NO DATA » = la trame a été acquittée par un calculateur (réseau actif) ; « CAN ERROR » = personne.
  // Seul le 500 kbit/s est essayé d'office (certains boîtiers disent « NO DATA » en 250 kbit/s même sans CAN).
  // Renvoie true (réseau actif, contact coupé), les messages 01 00 si le moteur répond finalement, ou null.
  async reseauSansContact(etape){
    etape('Contact coupé ? Recherche du réseau de la voiture');
    const mem = ligneMem(), liste = [...new Set([mem && /^[6-9]$/.test(mem.p) ? mem.p : '', '6'].filter(Boolean))];
    for (const p of liste){
      await this.elm.envoyer('ATSP' + p, 2000);
      const r = await this.elm.envoyer('0100', 4000), ms = repond0100(r);
      if (ms.length) return ms;
      if (/NO ?DATA/i.test(r)){
        this.endormie = true; this.can = true; this.protocole = p;
        this.nomProtocole = PROTOCOLES[p] + ' · contact coupé';
        this.elm.journal('# Réseau CAN actif sans contact : boîtier habitacle et autres calculateurs joignables');
        return true;
      }
    }
    await this.elm.envoyer('ATSP0', 2000);
    return null;
  }

  // contact coupé : la voiture répond-elle maintenant ? (appelé régulièrement par l'appli)
  async reveiller(){
    if (!this.endormie) return true;
    if (this.adresse || this.etendu) await this.retablir();
    const mem = ligneMem(), p = mem?.p || this.protocole || '6';
    for (const c of mem?.p === p ? ligneCmds(mem) : []) await this.elm.envoyer(c, 1500);
    await this.elm.envoyer('ATSP' + p, 1500);
    const ms = repond0100(await this.elm.envoyer('0100', 6000));
    if (!ms.length) return false;
    this.endormie = false;
    if (mem?.p === p) this.extra = { kw0: mem.kw0, ib: mem.ib, st: mem.st };
    await this.finir(ms);
    return true;
  }

  // pas de réponse à 01 00 : voiture récente « OBD sur UDS » (SAE J1979-2), ou calculateur moteur qui ne parle qu'UDS
  // (certaines électriques et hybrides). Lecture seule : rien n'est modifié.
  async essayerUds(etape){
    etape('Recherche des normes récentes');
    for (const p of ['6', '8', '7', '9']){ // 7 et 9 : CAN 29 bits (poids lourds Euro VI « WWH-OBD », quelques voitures)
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
    if (mode === 'moteur' || this.j1939) return [];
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
    if (this.j1939) return this.vinJ1939();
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
    if (this.rapide && !this.uds){
      const m = decouper(await this.elm.envoyer('01' + hex2(pid) + '1', 2500)).find(x => x[0] === 0x41 && x[1] === pid);
      if (m) return valeurPid(pid, m.slice(2));
    }
    const ms = await this.service01(pid);
    // le mode rapide a perdu une réponse que la lecture normale obtient : on le coupe (boîtier ou calculateur lent)
    if (ms.length && this.rapide && !this.uds){ this.rapide = false; this.elm.journal('# Réponse perdue en mode rapide : mode rapide coupé'); }
    return ms.length ? valeurPid(pid, ms[0].slice(2)) : null;
  }

  // voyant, nombre de codes et tests antipollution (01 01)
  // Plusieurs calculateurs peuvent répondre (moteur, boîte automatique, système hybride) : on fusionne.
  // Un test est « fait » seulement si tous les calculateurs qui le pratiquent l'ont fait.
  async etat(){
    let ms = (await this.service01(0x01, 4000)).filter(m => m.length >= 6);
    if (!ms.length && this.uds !== 'moteur') ms = (await this.service01(0x01, 6000)).filter(m => m.length >= 6); // 2e essai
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
  // null : pas de réponse exploitable, même au 2e essai (à ne pas confondre avec « aucun défaut »)
  async codes(service){
    if (this.j1939) return null;
    const id = parseInt(service, 16) + 0x40, liste = new Set();
    let brut = await this.elm.envoyer(service, 6000);
    if (lectureRatee(brut)) brut = await this.elm.envoyer(service, 9000);
    if (lectureRatee(brut)) return null;
    for (const m of decouper(brut)){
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
    if (this.j1939) return false; // poids lourds : lecture seule
    if (this.uds){ // UDS : effacement de tous les défauts du calculateur moteur
      try { await this.adresser('7E0', '7E8'); return !!(await this.demander('14FFFFFF', 8000))?.ok; }
      finally { await this.retablir(); }
    }
    const r = (await this.elm.envoyer('04', 8000)).replace(/\s+/g, '').toUpperCase();
    return r.includes('44');
  }

  // ----- poids lourds (SAE J1939), lecture seule -----
  async reglerJ1939(p){
    const E = this.elm;
    if (p === 'B' && /\?/.test(await E.envoyer('ATPB4201', 1500))) return false; // 500 kbit/s
    if (/\?/.test(await E.envoyer('ATSP' + p, 1500))) return false;            // boîtier sans J1939
    for (const c of ['ATH1', 'ATS1', 'ATJHF0', 'ATJE', 'ATSHEAFFF9']) await E.envoyer(c, 1500);
    return true;
  }
  // un camion répond-il ? Le DM1 (défauts actifs) est obligatoire sur tous les calculateurs J1939 : on le demande à tous
  async essayerJ1939(etape){
    etape('Poids lourd, car ou engin ? Recherche de la norme J1939');
    for (const p of ['A', 'B']){
      if (this.elm.mort) return false;
      if (!await this.reglerJ1939(p)){ if (p === 'A'){ this.elm.journal('# Boîtier sans J1939'); break; } continue; }
      const ms = lireJ1939(await this.elm.envoyer('00FECA', 4000));
      if (ms.length){
        this.j1939 = p; this.protocole = p; this.can = false; this.uds = false; this.pids = new Set(); this.rapide = false;
        this.nomProtocole = `SAE J1939 (poids lourds) ${p === 'A' ? '250' : '500'} kbit/s`;
        this.elm.journal('# J1939 : ' + [...new Set(ms.map(m => m.sa))].length + ' calculateur(s) répondent');
        return true;
      }
    }
    for (const c of ['ATH0', 'ATS0', 'ATSP0']) await this.elm.envoyer(c, 1500);
    return false;
  }
  // DM1 (actifs) ou DM2 (passés) de tous les calculateurs → [{ sa, lampes, codes }] ; null si rien n'a répondu
  async defautsJ1939(dm = 1){
    let brut = await this.elm.envoyer(dm === 1 ? '00FECA' : '00FECB', 5000);
    if (!lireJ1939(brut).length) brut = await this.elm.envoyer(dm === 1 ? '00FECA' : '00FECB', 7000);
    const ms = lireJ1939(brut);
    if (!ms.length) return null;
    const pgn = dm === 1 ? 0xFECA : 0xFECB, par = new Map();
    for (const m of ms){
      if (m.pgn !== null && m.pgn !== pgn) continue; // accusé de réception (E8) : « je ne sais pas »
      const d = decoderDm(m.octets); if (!d) continue;
      const k = par.get(m.sa);
      if (k){ for (const c of d.codes) if (!k.codes.some(x => x.spn === c.spn && x.fmi === c.fmi)) k.codes.push(c); }
      else par.set(m.sa, { sa: m.sa, ...d });
    }
    return [...par.values()].sort((a, b) => a.sa - b.sa);
  }
  async vinJ1939(){
    for (const m of lireJ1939(await this.elm.envoyer('00FEEC', 5000))){
      const t = String.fromCharCode(...m.octets).split('*')[0].replace(/[^A-Z0-9]/gi, '').toUpperCase();
      if (VIN_OK.test(t.slice(-17))) return t.slice(-17);
    }
    return '';
  }
  async compteursJ1939(){
    const o = {};
    for (const c of COMPTEURS){
      if (o[c.nom] != null) continue;
      const ms = lireJ1939(await this.elm.envoyer(c.pgn, 2500)).filter(m => m.pgn === parseInt(c.pgn, 16));
      const m = ms.find(x => x.sa === 0) || ms[0];
      const v = m ? c.f(m.octets) : null;
      if (v != null && Number.isFinite(v)) o[c.nom] = { nom: c.nom, valeur: v, unite: c.u };
    }
    return o;
  }

  // ----- dialogue direct avec un calculateur (CAN 11 bits) -----
  // ext : adresse étendue (BMW, MINI : 1er octet de chaque trame = adresse du calculateur)
  // tx sur 3 caractères : CAN 11 bits (rx par défaut tx + 8). Sur 4 caractères (« DA40 ») : CAN 29 bits normal,
  // rx = adresse du calculateur (« 40 »), 6 ou 8 caractères, ou rien ; o.pri (priorité, 18 par défaut) et o.tst (testeur, F1).
  async adresser(tx, rx = '', ext = '', o = {}){
    const x = tx.length > 3, pri = o.pri || '18', tst = o.tst || 'F1';
    if (!x && !rx) rx = (parseInt(tx, 16) + 8).toString(16).toUpperCase().padStart(3, '0');
    const ra = !x ? rx : !rx ? pri + tx.slice(0, 2) + tst + tx.slice(2) : rx.length === 2 ? pri + tx.slice(0, 2) + tst + rx : rx.length === 6 ? pri + rx : rx;
    const cle = [tx, ra, ext, pri, tst].join('|');
    if (this.adresse === cle) return;
    // CAN 29 bits : protocole 7 (500 kbit/s) ou 9 (250 kbit/s) le temps de l'échange ; retour au protocole de la voiture ensuite
    const lent = /^[89]$/.test(this.protocole), canV = /^[6-9]$/.test(this.protocole || '6');
    const proto = x ? (lent ? '9' : '7') : canV ? (lent ? '8' : '6') : null;
    const cmds = [];
    if (proto && (this.protoAdr || this.protocole || '6') !== proto) cmds.push('ATSP' + proto);
    if (x) cmds.push('ATCP' + pri);
    const cea = ext ? ['ATCEA' + ext] : this.etendu ? ['ATCEA'] : [];
    this.adresse = null;
    // chaque réglage doit être confirmé (« OK ») : sinon la question partirait vers un autre calculateur
    // que celui affiché, et ses défauts seraient attribués au mauvais (ou, pour une écriture, envoyés au mauvais)
    for (const c of [...cmds, 'ATSH' + (x ? tx + tst : tx), 'ATCRA' + ra, ...cea, 'ATFCSH' + (x ? pri + tx + tst : tx), 'ATFCSD' + ext + '300000', 'ATFCSM1']){
      if (/OK/.test(await this.elm.envoyer(c, 1500)) || /OK/.test(await this.elm.envoyer(c, 2500))) continue;
      throw new ErreurVoiture('Le boîtier n\'a pas accepté l\'adresse du calculateur : rien n\'a été envoyé. Réessaie ; si ça recommence, débranche et rebranche le boîtier.');
    }
    if (proto) this.protoAdr = proto;
    this.etendu = !!ext; this.adresse = cle;
  }
  // remet le boîtier en mode OBD standard (diagnostic, valeurs en direct)
  async retablir(){
    this.adresse = null; this.protoAdr = null;
    if (this.j1939) return this.reglerJ1939(this.j1939);
    if (this.etendu){ await this.elm.envoyer('ATCEA', 1500); this.etendu = false; }
    await this.elm.envoyer('ATD', 2000);
    const mem = ligneMem(), extra = mem && mem.p === this.protocole ? ligneCmds(mem) : [];
    for (const c of ['ATE0', 'ATL0', 'ATS0', 'ATH0', 'ATAT1', ...extra, 'ATSP' + (this.protocole || '0')]) await this.elm.envoyer(c, 1500);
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
