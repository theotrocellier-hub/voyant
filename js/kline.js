// Calculateurs en ligne K (broche 7 de la prise) : voitures anciennes, ou boîtiers de carrosserie restés en ligne K
// alors que le moteur parle CAN (petites Kia / Hyundai). Reprise d'OBD iCar Pro.
// Lecture seule : initialisation, identification, codes défaut. Rien n'est effacé ni commandé.

import { decouper, pause, codeDtc } from './obd.js';
import { identRenault } from './options.js';
import { famille } from './calculateurs.js';

const h2 = n => n.toString(16).toUpperCase().padStart(2, '0');
const RATE = /ERROR|UNABLE|NO ?DATA|TIMEOUT|STOPPED|\?/i;
const texte = a => (Array.from(a, c => c >= 0x20 && c < 0x7F ? String.fromCharCode(c) : '\n').join('').match(/[^\n]{3,}/g) || []).map(s => s.trim()).filter(Boolean).join(' · ');

const R = { ib: '10', init: 'rapide' }, R96 = { ib: '96', init: 'rapide' }, L = { ib: '10', init: 'lente' };
// adresses essayées selon la marque
const CIBLES = {
  // BMW d'avant 2001 environ : calculateur moteur (DME / DDE), protocole KWP2000 en ligne K
  bmw: [{ a: '12', nom: 'Moteur (DME / DDE)', essais: [R, R96, L] }, { a: '10', nom: 'Moteur (ancien)', essais: [R, R96] }],
  // petites Kia / Hyundai : boîtier habitacle ETACS souvent en ligne K même si le moteur est en CAN
  kia: [{ a: '40', nom: 'Boîtier habitacle (ETACS)', essais: [R, L] }, ...['41', '42', '20', '28', '29', '2A', '60', '6A', '70']
    .map(a => ({ a, nom: 'Calculateur ' + a, essais: [R] }))],
  // Clio II : boîtier habitacle (UCH) en ligne K, adresse 26
  renault: [{ a: '26', nom: 'Boîtier habitacle (UCH Clio II)', essais: [R, R, L] }],
};
export const ligneKPossible = marque => !!CIBLES[famille(marque)];

export class LigneK {
  constructor(v, journal = () => {}){ this.v = v; this.E = v.elm; this.journal = journal; this.a = null; }

  // initialisation rapide (ISO 14230) ou lente à 5 bauds (ISO 9141 / KWP) à l'adresse a
  async init(a, e){
    const E = this.E;
    let r;
    if (e.init === 'rapide'){
      for (const c of ['ATPC', 'ATSH81' + a + 'F1', 'ATSW96', 'ATWM81' + a + 'F13E', 'ATIB' + e.ib, 'ATSTFF', 'ATAT0', 'ATSP5']) await E.envoyer(c, 1500);
      r = await E.envoyer('ATFI', 6000);
    } else {
      for (const c of ['ATPC', 'ATSP4', 'ATIB' + e.ib, 'ATIIA' + a, 'ATSH81' + a + 'F1', 'ATAT0']) await E.envoyer(c, 1500);
      r = await E.envoyer('ATSI', 9000);
    }
    this.journal(`# Ligne K ${a} (${e.ib === '96' ? '9 600' : '10 400'} bauds, init ${e.init}) : ${r.replace(/[\r\n>]+/g, ' ').trim()}`);
    if (RATE.test(r)) return false;
    await E.envoyer('ATAT1', 1500);
    this.a = a;
    return true;
  }

  async demander(q, delai = 3000){
    await this.E.envoyer('ATSH' + h2(0x80 + q.length / 2) + this.a + 'F1', 1500);
    const svc = parseInt(q.slice(0, 2), 16), ms = decouper(await this.E.envoyer(q, delai));
    const pos = ms.find(m => m[0] === svc + 0x40);
    if (pos) return { ok: pos };
    const neg = ms.find(m => m[0] === 0x7F && m[1] === svc && m[2] !== 0x78);
    return neg ? { refus: neg[2] } : ms.length ? { refus: -1 } : null;
  }

  // identification et codes défaut du calculateur initialisé
  async lire(cible, fam){
    const res = { a: cible.a, nom: cible.nom, ident: [], codes: null };
    const id = await this.demander('1A80');
    if (id?.ok && id.ok.length > 2){ const t = texte(id.ok.slice(2)); if (t) res.ident.push(['Identification', t]); }
    if (fam === 'renault'){
      const r = await this.demander('10C0');
      const x = r?.ok ? (await this.demander('2180'))?.ok : null, i = x ? identRenault(x) : null;
      if (i) res.ident.push(['Référence Renault', i.ref], ['Fournisseur', i.fournisseur], ['Version diag', String(i.diag)], ['Logiciel', i.logiciel]);
    }
    let d = await this.demander('1802FF00');
    if (!d?.ok){ await this.demander('1081'); d = await this.demander('1802FF00'); }
    if (!d?.ok) d = await this.demander('1800FF00');
    if (!d?.ok) d = await this.demander('17FF00');
    if (d?.ok){
      res.codes = [];
      for (let k = 2; k + 2 < d.ok.length; k += 3){
        const a = d.ok[k], b = d.ok[k + 1], st = d.ok[k + 2];
        if (!a && !b) continue;
        // BMW : numéros constructeur (pas des codes P) ; autres : codes standard
        const code = fam === 'bmw' ? h2(a) + h2(b) : codeDtc(a, b);
        if (code) res.codes.push({ code, statut: st & 0x60 ? 'present' : 'memorise', maison: fam === 'bmw' });
      }
    }
    await this.demander('82', 1500).catch(() => {}); // fin de communication
    return res;
  }

  // cherche les calculateurs en ligne K de cette marque ; progres(texte)
  async chercher(marque, progres = () => {}, arreter = () => false){
    const fam = famille(marque), liste = CIBLES[fam] || [], trouves = [];
    const tension = (await this.E.envoyer('ATRV', 2000)).replace(/[\r\n>]+/g, ' ').trim();
    this.journal('# Ligne K ' + fam + ' : ' + liste.length + ' adresses · batterie ' + tension);
    for (const [i, c] of liste.entries()){
      for (const e of c.essais){
        if (arreter() || this.E.mort) return trouves;
        progres(`${c.nom} (adresse ${c.a}) · essai ${i + 1}/${liste.length}`);
        if (await this.init(c.a, e)){ trouves.push(await this.lire(c, fam)); break; }
        await pause(300);
      }
    }
    return trouves;
  }

  // retour au mode OBD normal de la voiture
  async fin(){
    if (this.E.mort) return;
    await this.E.envoyer('ATPC', 1500); await this.E.envoyer('ATZ', 4000); await pause(300);
    await this.v.retablir();
  }
}
