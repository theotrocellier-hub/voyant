// Options de la voiture (« codage ») : réglages enregistrés dans ses calculateurs, propres à chaque marque.
// Recettes reprises d'OBD iCar Pro, où elles viennent des définitions officielles Renault (bases DDT).
// Règles de sécurité :
//  - un calculateur n'est touché qu'après identification (fournisseur, version) : si ce n'est pas le bon, rien n'est envoyé ;
//  - batterie d'au moins 11,8 V et moteur coupé avant toute écriture ;
//  - on lit l'octet, on ne change que le bit du réglage, on relit ; la valeur d'origine est gardée sur le téléphone.

import { decouper, pause } from './obd.js';

const hex2 = n => n.toString(16).toUpperCase().padStart(2, '0');
const hexs = a => Array.from(a, hex2).join('');
const asc = a => Array.from(a, c => c >= 0x20 && c < 0x7F ? String.fromCharCode(c) : '?').join('');

export const NRC = { 0x10: 'refus général', 0x11: 'service non pris en charge', 0x12: 'réglage absent de ce calculateur', 0x13: 'longueur incorrecte',
  0x21: 'calculateur occupé', 0x22: 'conditions non remplies (contact, moteur, vitesse…)', 0x31: 'réglage absent de ce calculateur',
  0x33: 'accès refusé', 0x72: 'écriture impossible', 0x7E: 'pas possible dans cette session', 0x7F: 'pas possible dans cette session', 0x80: 'pas possible dans cette session' };
const refus = c => c === -1 ? 'pas de réponse' : NRC[c] || 'code ' + hex2(c);

// ---------- calculateurs Renault / Dacia (CAN 11 bits) ----------
// Boîtier habitacle « T4 » (Clio 4, Captur 1, Twingo 3, Dacia 2012-2020) : Continental ou Visteon, diag 4 à 13
export const T4_FOURNISSEURS = { '001': 'Continental', '021': 'Visteon' };
export const T4_VERIFIES = ['4/001/1419', '4/001/1420', '5/001/1419', '5/001/1420', '6/001/1419', '6/021/1419', '7/001/1419', '8/001/1419',
  '9/021/0002', '9/021/0003', '9/021/0004', '9/021/0005', '9/021/0006', '9/021/0007', '10/021/0008', '10/021/0010', '10/021/0011',
  '11/021/0013', '11/021/0014', '12/021/0015', '12/021/0016', '13/021/0017'];
// Compteur X98 / X87 / X82 (Clio 4, Captur, Twingo 3, Dacia) : fournisseur GK5 ou ANC, logiciel 0062
const COMPTEUR_DIAGS = [4, 8, 12, 16, 20, 24, 28, 32, 34];

// identification Renault « 21 80 » : référence, version diag, fournisseur, matériel, logiciel
export function identRenault(b){
  if (!b || b.length < 20) return null;
  return { ref: hexs(b.slice(2, 7)), diag: b[7], fournisseur: asc(b.slice(8, 11)), materiel: hexs(b.slice(11, 16)), logiciel: hexs(b.slice(16, 18)) };
}

const CALCULATEURS = {
  uch: {
    nom: 'Boîtier habitacle', tx: '745', rx: '765', sessions: ['10C0', '1003'],
    async reconnaitre(c){
      const id = identRenault(await c.positif('2180', 3000));
      if (!id) return { ok: false, raison: 'identification illisible' };
      if (!T4_FOURNISSEURS[id.fournisseur] || id.diag < 4 || id.diag > 13) return { ok: false, raison: 'ce n\'est pas un boîtier T4 (Clio 4, Captur 1, Dacia)' };
      return { ok: true, id, verifie: T4_VERIFIES.includes(`${id.diag}/${id.fournisseur}/${id.logiciel}`),
        texte: `Boîtier T4 ${T4_FOURNISSEURS[id.fournisseur]}, diag ${id.diag}, logiciel ${id.logiciel}` };
    },
  },
  compteur: {
    nom: 'Compteur', tx: '743', rx: '763', sessions: ['10C0'],
    async reconnaitre(c){
      const id = identRenault(await c.positif('2180', 3000));
      if (!id) return { ok: false, raison: 'identification illisible' };
      if (!/^(GK5|ANC)$/.test(id.fournisseur) || id.logiciel !== '0062') return { ok: false, raison: 'ce n\'est pas le compteur des Clio 4 / Captur / Twingo 3' };
      return { ok: true, id, verifie: COMPTEUR_DIAGS.includes(id.diag), texte: `Compteur ${id.fournisseur}, diag ${id.diag}` };
    },
  },
  moteur: {
    nom: 'Calculateur moteur', tx: '7E0', rx: '7E8', sessions: ['1003', '10C0'],
    async reconnaitre(){ return { ok: true, verifie: true, texte: 'Calculateur moteur' }; }, // le réglage n'existe que si sa lecture répond
  },
};

// ---------- les options ----------
// lire : requête ; pos : octet utile dans la réponse positive ; get(octet) → n° du choix ; cmd(choix, octet) → requête d'écriture.
// Pour un interrupteur, le choix 1 veut dire « activé ».
const bit = masque => ({ get: b => b & masque ? 1 : 0 });
const OPTIONS_RENAULT = [
  { id: 'ss-uch', calc: 'uch', groupe: 'Moteur', nom: 'Stop & Start',
    aide: 'Désactivé, le moteur ne se coupe plus aux arrêts : plus besoin d\'appuyer sur le bouton à chaque démarrage. Gardé même batterie débranchée.',
    lire: '2200AD', pos: 3, get: b => b & 0x80 ? 0 : 1, cmd: (v, b) => '2E00AD' + hex2(v ? b & 0x7F : b | 0x80), choix: ['Désactivé', 'Actif'], apres: 'Coupe le contact 1 minute puis redémarre.' },
  { id: 'ss-moteur', calc: 'moteur', groupe: 'Moteur', nom: 'Stop & Start', remplace: 'ss-uch',
    aide: 'Désactivé, le moteur ne se coupe plus aux arrêts. Gardé par le calculateur moteur, même batterie débranchée.',
    lire: '2229F5', pos: 3, get: b => b & 0x01 ? 0 : 1, cmd: (v, b) => '2E29F5' + hex2(v ? b & 0xFE : b | 0x01), choix: ['Désactivé', 'Actif'], apres: 'Coupe le contact 1 minute puis redémarre.' },
  { id: 'vitres', calc: 'uch', groupe: 'Confort', nom: 'Vitres fermées au verrouillage', aide: 'En verrouillant avec la clé, les vitres remontent toutes seules.',
    lire: '211B', pos: 2, ...bit(0x80), cmd: v => '3B44' + (v ? '80' : '00'), choix: ['Non', 'Oui'], apres: 'Coupe le contact 1 minute.' },
  { id: 'bip', calc: 'uch', groupe: 'Confort', nom: 'Bip au verrouillage', aide: 'Un bip confirme le verrouillage par la clé.',
    lire: '2139', pos: 2, ...bit(0x10), cmd: v => '3B14' + (v ? '80' : '00'), choix: ['Non', 'Oui'], apres: 'Coupe le contact 1 minute.',
    absent: id => id && id.diag === 4 && id.logiciel === '1420' },
  { id: 'essuie', calc: 'uch', groupe: 'Confort', nom: 'Essuie-glace arrière en marche arrière', aide: 'Si l\'essuie-glace avant fonctionne, l\'arrière balaie aussi quand tu recules.',
    lire: '215E', pos: 2, ...bit(0x80), cmd: v => '3B58' + (v ? '80' : '00'), choix: ['Non', 'Oui'], apres: 'Coupe le contact 1 minute.' },
  { id: 'warnings', calc: 'uch', groupe: 'Sécurité', nom: 'Warnings au freinage d\'urgence', aide: 'Les feux de détresse s\'allument tout seuls lors d\'un freinage très fort.',
    lire: '215B', pos: 2, ...bit(0x80), cmd: v => '3B2C' + (v ? '80' : '00'), choix: ['Non', 'Oui'], apres: 'Coupe le contact 1 minute.' },
  { id: 'heure', calc: 'compteur', groupe: 'Compteur', nom: 'Heure sur le compteur', aide: 'Affiche l\'heure sur l\'écran du compteur.',
    lire: '220121', pos: 3, get: b => b & 1, cmd: (v, b) => '2E0121' + hex2((b & 0xFE) | v), choix: ['Cachée', 'Affichée'], apres: 'Coupe le contact puis remets-le.' },
  { id: 'eco', calc: 'compteur', groupe: 'Compteur', nom: 'Indicateur d\'éco-conduite', aide: 'Montre si ta conduite est économique.',
    lire: '22011B', pos: 3, get: b => b & 1, cmd: (v, b) => '2E011B' + hex2((b & 0xFE) | v), choix: ['Désactivé', 'Activé'], apres: 'Coupe le contact puis remets-le.' },
  { id: 'temp', calc: 'compteur', groupe: 'Compteur', nom: 'Page température moteur', aide: 'Ajoute une page avec la température d\'eau (compteurs récents seulement).',
    lire: '220134', pos: 3, get: b => b & 1, cmd: (v, b) => '2E0134' + hex2((b & 0xFE) | v), choix: ['Sans', 'Avec'], apres: 'Coupe le contact puis remets-le.',
    absent: id => id && id.diag < 12 },
  { id: 'bip-limiteur', calc: 'compteur', groupe: 'Compteur', nom: 'Bip du limiteur de vitesse',
    aide: 'Bip quand la vitesse dépasse le limiteur. « Si imprévu » : seulement quand la voiture dépasse toute seule, en descente par exemple.',
    lire: '220140', pos: 3, get: b => b & 3, cmd: (v, b) => '2E0140' + hex2((b & 0xFC) | v), choix: ['Jamais', 'Toujours', 'Si imprévu'], apres: 'Coupe le contact puis remets-le.' },
];

// ---------- marques prises en charge ----------
export const MARQUES_OPTIONS = [
  { id: 'renault', nom: 'Renault / Dacia', marques: ['Renault', 'Dacia', 'Alpine'],
    modeles: 'Clio 4 (dont RS), Captur 1, Twingo 3, Dacia de 2012 à 2020, et le Stop & Start des Kadjar, Mégane 4, Scénic 4 et Talisman',
    options: OPTIONS_RENAULT },
];
export const optionsPour = marque => MARQUES_OPTIONS.find(m => m.marques.includes(marque)) || null;

// ---------- dialogue ----------
export class Codage {
  constructor(voiture, gamme, vin, { demo = false, journal = () => {} } = {}){
    this.v = voiture; this.elm = voiture.elm; this.gamme = gamme; this.vin = vin || 'sans-vin'; this.demo = demo; this.journal = journal;
    this.calc = null; this.fin = null; this.infos = {}; this.valeurs = {};
  }

  // requête au calculateur courant → octets de la réponse positive, ou { refus: code }
  async demander(req, delai = 2500){
    const svc = parseInt(req.slice(0, 2), 16);
    const ms = decouper(await this.elm.envoyer(req, delai));
    const pos = ms.find(m => m[0] === svc + 0x40);
    if (pos) return pos;
    const neg = ms.find(m => m[0] === 0x7F && m[1] === svc && m[2] !== 0x78);
    return { refus: neg ? neg[2] : -1 };
  }
  async positif(req, delai){ const r = await this.demander(req, delai); return Array.isArray(r) ? r : null; }

  async entrer(cle){
    if (this.calc === cle) return;
    await this.sortir();
    const c = CALCULATEURS[cle];
    await this.v.adresser(c.tx, c.rx);
    this.calc = cle;
    for (const s of c.sessions){
      const r = await this.demander(s, 2000);
      if (Array.isArray(r)){ this.fin = s === '10C0' ? '1081' : '1001'; break; }
      if (r.refus === 0x33) throw new Error(`${c.nom} : accès refusé (passerelle de sécurité ?). Rien n'a été envoyé.`);
    }
    if (!this.fin) throw new Error(`${c.nom} : pas de réponse à l'adresse ${c.tx}.`);
    if (!this.infos[cle]){
      const rec = await c.reconnaitre(this);
      this.infos[cle] = rec;
      this.journal(`# ${c.nom} : ${rec.ok ? rec.texte + (rec.verifie ? '' : ' (version non vérifiée)') : rec.raison}`);
    }
    if (!this.infos[cle].ok) throw new Error(`${c.nom} : ${this.infos[cle].raison}. Par sécurité, rien n'a été envoyé.`);
  }
  async sortir(){
    if (!this.calc) return;
    if (this.fin) await this.demander(this.fin, 1500).catch(() => {});
    this.calc = null; this.fin = null;
  }
  // remet le boîtier en mode OBD standard (pour le diagnostic et les valeurs en direct)
  async terminer(){
    await this.sortir();
    await this.v.retablir();
  }

  // options présentes sur cette voiture, avec leur état
  async lireTout(progres = () => {}){
    const opts = this.gamme.options, trouve = [];
    if (!/^[68]$/.test(this.v.protocole || '')) throw new Error('Ces options n\'existent que sur les voitures en CAN 11 bits (Clio 4 et après) : ta voiture utilise un autre protocole.');
    try {
      for (const [i, o] of opts.entries()){
        progres(CALCULATEURS[o.calc].nom, i / opts.length);
        if (o.remplace && trouve.some(t => t.id === o.remplace)) continue; // un seul Stop & Start
        try { await this.entrer(o.calc); } catch (e){ this.journal('! ' + e.message); continue; }
        if (o.absent?.(this.infos[o.calc].id)) continue;
        const b = await this.octet(o);
        if (b == null) continue;
        const v = o.get(b);
        if (v >= o.choix.length) continue;
        this.valeurs[o.id] = v;
        this.garderOrigine(o, v);
        trouve.push({ ...o, verifie: this.infos[o.calc].verifie, calcNom: CALCULATEURS[o.calc].nom });
      }
    } finally { await this.terminer(); }
    return trouve;
  }
  async octet(o){
    const r = await this.demander(o.lire, 2500);
    if (!Array.isArray(r)){ this.journal(`# ${o.nom} : ${refus(r.refus)}`); return null; }
    const id = o.lire.slice(2);
    if (hexs(r.slice(1, 1 + id.length / 2)) !== id || r.length <= o.pos) return null;
    return r[o.pos];
  }

  async verifierConditions(){
    const t = await this.v.tension();
    if (t !== null && t < 11.8) throw new Error(`Batterie trop faible (${t.toFixed(1).replace('.', ',')} V). Branche un chargeur ou fais tourner le moteur un moment, puis recommence.`);
    if (this.demo) return; // la voiture de démonstration tourne au ralenti pour les valeurs en direct
    const rpm = await this.v.valeur(0x0C);
    if (rpm && rpm.valeur > 300) throw new Error('Coupe le moteur (en laissant le contact mis) avant de changer une option.');
  }

  // change une option, puis relit pour vérifier
  async changer(o, v){
    await this.verifierConditions();
    try {
      await this.entrer(o.calc);
      const b = await this.octet(o);
      if (b == null) throw new Error('Réglage illisible : rien n\'a été modifié.');
      if (o.get(b) !== v){
        this.garderOrigine(o, o.get(b));
        const req = o.cmd(v, b);
        this.journal(`# ${o.nom} : écriture ${req} (avant ${hex2(b)})`);
        const w = await this.demander(req, 4000);
        if (!Array.isArray(w)) throw new Error(`Le calculateur refuse le changement (${refus(w.refus)}). Rien n'a été modifié. Contact mis, moteur coupé ?`);
        await pause(300);
      }
      const relu = await this.octet(o);
      if (relu == null || o.get(relu) !== v) throw new Error('Le calculateur a répondu, mais le réglage relu ne correspond pas. Réessaie.');
      this.valeurs[o.id] = v;
      return v;
    } finally { await this.terminer(); }
  }

  // ----- valeurs d'origine, gardées sur le téléphone (par voiture) -----
  static origines(){ try { return JSON.parse(localStorage.getItem('voyant:origines')) || {}; } catch { return {}; } }
  origine(o){ return Codage.origines()[this.vin]?.[o.id]; }
  garderOrigine(o, v){
    const tout = Codage.origines(), car = tout[this.vin] ||= {};
    if (car[o.id] !== undefined) return;
    car[o.id] = v;
    localStorage.setItem('voyant:origines', JSON.stringify(tout));
  }
}
