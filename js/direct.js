// Valeurs en direct : courbes (une par valeur suivie, chacune avec sa propre échelle) et enregistrement en fichier CSV
// (point-virgule et virgule décimale : s'ouvre tel quel dans Excel et Numbers réglés en français).

export const FENETRE = 120000;          // courbe hors enregistrement : les 2 dernières minutes
export const MAX_LIGNES = 20000;        // au-delà, l'enregistrement s'arrête (plusieurs heures)
export const CLE_ENREG = 'voyant:enregistrement';

const num = (v, d) => v.toLocaleString('fr-FR', { useGrouping: false, minimumFractionDigits: 0, maximumFractionDigits: d });
export const nfd = (v, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const heure = t => new Date(t).toLocaleTimeString('fr-FR');
const champ = x => /[;"\r\n]/.test(x) ? '"' + x.replace(/"/g, '""') + '"' : x;

export class Enregistrement {
  constructor({ voiture = '', marque = '', vin = '', debut = Date.now() } = {}){
    Object.assign(this, { voiture, marque, vin, debut, fin: null, actif: true, cols: [], noms: {}, lignes: [], nb: 0 });
  }
  static depuis(o){
    if (!o || o.v !== 1 || !Array.isArray(o.lignes)) return null;
    const e = new Enregistrement(o);
    Object.assign(e, { fin: o.fin || o.debut + (o.lignes.at(-1)?.[0] || 0), actif: false, cols: o.cols || [], noms: o.noms || {}, lignes: o.lignes, nb: o.nb || 0 });
    return e;
  }
  versObjet(){
    const { voiture, marque, vin, debut, fin, cols, noms, lignes, nb } = this;
    return { v: 1, voiture, marque, vin, debut, fin, cols, noms, lignes, nb };
  }
  // un tour de lecture : valeurs = [{ pid, nom, valeur, unite, d }] ; false si l'enregistrement est plein (il s'arrête)
  ajouter(t, valeurs){
    if (!this.actif || !valeurs.length) return true;
    const l = [t - this.debut];
    for (const x of valeurs){
      let i = this.cols.indexOf(x.pid);
      if (i < 0){ i = this.cols.push(x.pid) - 1; this.noms[x.pid] = [x.nom, x.unite || '', x.d]; }
      const k = 10 ** (x.d + 1);
      l[i + 1] = Math.round(x.valeur * k) / k;
      this.nb++;
    }
    this.lignes.push(l);
    if (this.lignes.length >= MAX_LIGNES){ this.arreter(t); return false; }
    return true;
  }
  arreter(t = Date.now()){ if (this.actif){ this.actif = false; this.fin = t; } }
  reprendre(){ this.actif = true; this.fin = null; }
  get duree(){ return this.lignes.length ? this.lignes.at(-1)[0] : 0; }
  points(pid){
    const i = this.cols.indexOf(pid) + 1, o = [];
    if (!i) return o;
    for (const l of this.lignes) if (l[i] != null) o.push([this.debut + l[0], l[i]]);
    return o;
  }
  csv(){
    const tete = ['Temps (s)', 'Heure', ...this.cols.map(p => { const [n, u] = this.noms[p]; return u ? `${n} (${u})` : n; })];
    const L = [tete.map(champ).join(';')];
    for (const l of this.lignes){
      L.push([num(l[0] / 1000, 1), heure(this.debut + l[0]), ...this.cols.map((p, i) => l[i + 1] == null ? '' : num(l[i + 1], this.noms[p][2] + 1))].join(';'));
    }
    return '﻿' + L.join('\r\n') + '\r\n';
  }
}

// points → au plus 2 par pixel (le plus bas et le plus haut de chaque colonne, dans l'ordre) : les pics restent visibles
export function reduire(points, t0, t1, largeur){
  if (points.length <= largeur * 2) return points;
  const o = [], dt = (t1 - t0) / largeur || 1;
  let k = -1, mi = null, ma = null;
  const vider = () => { if (mi){ if (mi === ma) o.push(mi); else o.push(...(mi[0] < ma[0] ? [mi, ma] : [ma, mi])); } };
  for (const p of points){
    const c = Math.floor((p[0] - t0) / dt);
    if (c !== k){ vider(); k = c; mi = ma = p; }
    else { if (p[1] < mi[1]) mi = p; if (p[1] > ma[1]) ma = p; }
  }
  vider();
  return o;
}

// graduations « rondes » (1, 2, 5 × 10ⁿ) qui couvrent [lo, hi]
export function graduations(lo, hi, n = 3){
  if (!(hi > lo)){ const m = Math.max(1, Math.abs(lo) * 0.05); lo -= m; hi += m; }
  const brut = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(brut)), m = brut / p;
  const pas = (m < 1.5 ? 1 : m < 3 ? 2 : m < 7 ? 5 : 10) * p;
  const a = Math.floor(lo / pas + 1e-9) * pas, b = Math.ceil(hi / pas - 1e-9) * pas, l = [];
  for (let x = a; x <= b + pas / 2; x += pas) l.push(Math.round(x / pas) * pas);
  return { lo: a, hi: b, pas, l };
}

// écart minimal affiché selon l'unité : une valeur stable (14,15 V ± 0,03) reste plate au lieu de remplir la courbe de bruit
const ECART_MIN = { 'tr/min': 200, '°C': 10, V: 1, '%': 10, 'km/h': 10, kPa: 20, 'g/s': 5, '°': 10, bar: 50, 'L/h': 2, km: 10, s: 60, min: 10 };
export const ecartMin = unite => ECART_MIN[unite] ?? 0;

// Courbe d'une valeur, en SVG aux dimensions réelles du conteneur (traits nets).
// o : { largeur, hauteur, t0, t1, repere: [bas, haut], d, nom, unite }. Une coupure de plus de 10 s (écran éteint, liaison
// perdue, enregistrement repris) interrompt le trait au lieu de relier deux moments sans mesure.
export function tracer(points, o){
  const W = Math.max(120, Math.round(o.largeur)), H = o.hauteur || 118, G = 42, B = 6, T = 8;
  const pw = W - G - 4, ph = H - T - B;
  const pts = reduire(points.filter(p => p[0] >= o.t0 && p[0] <= o.t1), o.t0, o.t1, pw);
  if (!pts.length) return { html: '', pts, x: () => 0, y: () => 0 };
  let lo = Math.min(...pts.map(p => p[1])), hi = Math.max(...pts.map(p => p[1]));
  const em = ecartMin(o.unite);
  if (hi - lo < em){ const m = (lo + hi) / 2; lo = m - em / 2; hi = m + em / 2; }
  const ecart = hi - lo || Math.max(1, Math.abs(hi) * 0.05);
  const limites = (o.repere || []).filter(b => b >= lo - ecart && b <= hi + ecart);
  for (const b of limites){ lo = Math.min(lo, b); hi = Math.max(hi, b); }
  const g = graduations(lo, hi, 2);
  const x = t => G + (o.t1 > o.t0 ? (t - o.t0) / (o.t1 - o.t0) : 1) * pw;
  const y = v => T + (1 - (v - g.lo) / (g.hi - g.lo)) * ph;
  const f = v => v.toFixed(1);
  let d = '', avant = null;
  for (const p of pts){ d += (avant && p[0] - avant[0] <= 10000 ? 'L' : 'M') + f(x(p[0])) + ' ' + f(y(p[1])); avant = p; }
  const decimales = g.pas < 1 ? Math.min(2, Math.ceil(-Math.log10(g.pas))) : 0;
  const grille = g.l.map(v => `<line class="grille" x1="${G}" x2="${W - 4}" y1="${f(y(v))}" y2="${f(y(v))}"/>`
    + `<text class="grad" x="${G - 6}" y="${f(y(v) + 4)}">${nfd(v, decimales)}</text>`).join('');
  const refs = limites.map(b => `<line class="limite" x1="${G}" x2="${W - 4}" y1="${f(y(b))}" y2="${f(y(b))}"/>`
    + `<text class="limite-txt" x="${W - 6}" y="${f(y(b) - 4 < T + 10 ? y(b) + 13 : y(b) - 4)}">limite ${nfd(b, o.d || 0)}</text>`).join('');
  const der = pts.at(-1);
  const html = `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${o.nom ? 'Courbe : ' + o.nom : 'Courbe'}">
    ${grille}${refs}<path class="trait" d="${d}"/>
    <circle class="bout" cx="${f(x(der[0]))}" cy="${f(y(der[1]))}" r="4"/>
    <line class="curseur" x1="0" x2="0" y1="${T}" y2="${H - B}" hidden/><circle class="curseur-pt" r="4" hidden/></svg>`;
  return { html, pts, x, y };
}
