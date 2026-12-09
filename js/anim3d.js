// Animation 3D du diagnostic : une voiture en fil de fer qui tourne, la partie lue s'allume, un plan de balayage la parcourt.
// Dessinée à la main sur un canvas (aucune bibliothèque, rien à télécharger). Immobile si le téléphone demande moins d'animations.

const SEGMENTS = []; // { a: [x, y, z], b: [x, y, z], zones: [] } ; x vers l'arrière, y vers le haut, z vers la droite (mètres)
const seg = (a, b, zones = []) => SEGMENTS.push({ a, b, zones });
const ligne = (pts, zones, fermee = false) => {
  for (let i = 0; i + 1 < pts.length; i++) seg(pts[i], pts[i + 1], zones);
  if (fermee) seg(pts[pts.length - 1], pts[0], zones);
};
const boite = (x0, x1, y0, y1, z0, z1, zones) => {
  const c = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]];
  [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]].forEach(([i, j]) => seg(c[i], c[j], zones));
};
const cercle = (centre, r, plan, zones, n = 20) => {
  const pts = [];
  for (let i = 0; i < n; i++){
    const a = i / n * Math.PI * 2, u = Math.cos(a) * r, v = Math.sin(a) * r;
    pts.push(plan === 'xy' ? [centre[0] + u, centre[1] + v, centre[2]] : [centre[0], centre[1] + v, centre[2] + u]);
  }
  ligne(pts, zones, true);
};

// ----- la voiture (berline générique) -----
const arche = cx => Array.from({ length: 9 }, (_, i) => { const a = i / 8 * Math.PI; return [cx + 0.44 * Math.cos(a), 0.3 + 0.44 * Math.sin(a)]; });
const PROFIL = [[-2.05, 0.24], [-2.16, 0.46], [-2.06, 0.68], [-1.05, 0.87], [-0.33, 1.38], [0.95, 1.37], [1.72, 1.0], [2.1, 0.93], [2.16, 0.46], [2.05, 0.24],
  ...arche(1.35), [-0.9, 0.24], ...arche(-1.35)];
const largeur = y => y > 1.1 ? 0.64 : y > 0.9 ? 0.76 : 0.86;
for (const s of [1, -1]) ligne(PROFIL.map(([x, y]) => [x, y, s * largeur(y)]), [], true);
PROFIL.slice(0, 10).forEach(([x, y]) => seg([x, y, largeur(y)], [x, y, -largeur(y)], y > 1.1 ? ['habitacle'] : []));
// vitres et montants
for (const s of [1, -1]){
  ligne([[-0.98, 0.93, s * 0.8], [-0.36, 1.3, s * 0.68], [0.92, 1.29, s * 0.68], [1.62, 0.98, s * 0.79]], ['habitacle'], true);
  seg([0.25, 0.94, s * 0.8], [0.25, 1.3, s * 0.68], ['habitacle']);
}
// roues
for (const x of [-1.35, 1.35]) for (const s of [1, -1]){
  const zones = x < 0 ? ['roues', 'roues-av'] : ['roues'], c = [x, 0.32, s * 0.84];
  cercle(c, 0.32, 'xy', zones); cercle(c, 0.14, 'xy', zones, 12);
  for (let i = 0; i < 3; i++){ const a = i / 3 * Math.PI * 2; seg([x + 0.14 * Math.cos(a), 0.32 + 0.14 * Math.sin(a), c[2]], [x + 0.32 * Math.cos(a), 0.32 + 0.32 * Math.sin(a), c[2]], zones); }
}
// organes
boite(-1.95, -1.15, 0.36, 0.76, -0.45, 0.45, ['moteur']);
boite(-1.15, -0.8, 0.3, 0.55, -0.2, 0.2, ['boite']);
ligne([[-1.2, 0.22, 0.25], [0.9, 0.17, 0.3], [1.95, 0.19, 0.35]], ['echappement']);
boite(1.2, 1.75, 0.12, 0.28, 0.15, 0.45, ['echappement']);
boite(-0.75, 0.85, 0.16, 0.3, -0.6, 0.6, ['batterie']);
boite(-1.95, -1.7, 0.6, 0.78, 0.5, 0.72, ['batterie']);
seg([-0.95, 0.9, -0.72], [-0.95, 0.9, 0.72], ['tableau', 'habitacle']);
cercle([-0.72, 0.93, 0.38], 0.16, 'yz', ['tableau', 'habitacle'], 14);
// sol
const SOL = [];
for (let z = -1.6; z <= 1.61; z += 0.8) SOL.push([[-3, 0, z], [3, 0, z]]);
for (let x = -3; x <= 3.01; x += 1) SOL.push([[x, 0, -1.6], [x, 0, 1.6]]);

// étape ou calculateur → parties allumées
const GROUPES = { antipollution: ['moteur', 'echappement'], moteur: ['moteur'], roues: ['roues'], 'roues-av': ['roues-av'],
  habitacle: ['habitacle'], tableau: ['tableau'], boite: ['boite'], batterie: ['batterie'], echappement: ['echappement'], tout: ['*'] };
export function zonePour(texte = ''){
  const t = texte.toLowerCase();
  if (/abs|esp|frein|roue|pneu|suspension/.test(t)) return 'roues';
  if (/direction/.test(t)) return 'roues-av';
  if (/boîte|boite|transmission|embrayage/.test(t)) return 'boite';
  if (/batterie|hybride|électrique|electrique|charge/.test(t)) return 'batterie';
  if (/antipollution|voyant/.test(t)) return 'antipollution';
  if (/compteur|combiné|instrument|tableau|température/.test(t)) return 'tableau';
  if (/airbag|habitacle|clim|confort|porte|siège|toit|radio|multimédia|éclairage|feux/.test(t)) return 'habitacle';
  if (/défaut|moteur|panne|ratés|injection/.test(t)) return 'moteur';
  return 'tout';
}

export class Scanner3D {
  constructor(canvas){
    this.c = canvas; this.ctx = canvas?.getContext('2d'); this.actives = new Set(['*']); this.raf = 0; this.glisse = 0;
    this.calme = matchMedia('(prefers-reduced-motion: reduce)');
    // vitrine : on fait tourner la voiture au doigt (glisser à gauche ou à droite)
    if (canvas){
      let x0 = null;
      canvas.addEventListener('pointerdown', e => { if (!this.vitrine) return; x0 = e.clientX; canvas.setPointerCapture(e.pointerId); canvas.classList.add('prise'); });
      canvas.addEventListener('pointermove', e => {
        if (x0 == null) return;
        this.glisse += (e.clientX - x0) * 0.012; x0 = e.clientX;
        if (this.fixe) this.dessiner(performance.now());
      });
      const lacher = () => { x0 = null; canvas.classList.remove('prise'); };
      canvas.addEventListener('pointerup', lacher); canvas.addEventListener('pointercancel', lacher);
    }
    addEventListener('resize', () => { if (this.raf || this.fixe) { this.taille(); this.dessiner(performance.now()); } });
  }
  zone(nom){
    this.actives = new Set(GROUPES[nom] || ['*']);
    if (this.fixe) this.dessiner(performance.now());
  }
  demarrer({ vitrine = false } = {}){
    if (!this.ctx) return;
    this.vitrine = vitrine;
    this.taille(); this.t0 = performance.now();
    this.fixe = this.calme.matches;
    if (this.fixe){ this.dessiner(this.t0); return; }
    const boucle = t => { this.dessiner(t); this.raf = requestAnimationFrame(boucle); };
    cancelAnimationFrame(this.raf); this.raf = requestAnimationFrame(boucle);
  }
  arreter(){ cancelAnimationFrame(this.raf); this.raf = 0; this.fixe = false; this.actives = new Set(['*']); }
  taille(){
    const r = this.c.getBoundingClientRect(), d = Math.min(devicePixelRatio || 1, 3);
    this.dpr = d; this.W = Math.max(1, Math.round(r.width * d)); this.H = Math.max(1, Math.round(r.height * d));
    this.c.width = this.W; this.c.height = this.H;
    const css = getComputedStyle(document.documentElement);
    this.couleurs = { accent: css.getPropertyValue('--accent').trim() || '#F5A524', doux: css.getPropertyValue('--doux').trim() || '#9AA4AE',
      trait: css.getPropertyValue('--trait').trim() || '#2A3038' };
  }
  dessiner(t){
    const { ctx, W, H, dpr, couleurs: C } = this, dt = t - this.t0;
    const yaw = (this.fixe ? -0.62 : this.vitrine ? -0.75 + dt * 0.00016 : 0.5 + dt * 0.00032) + this.glisse, p = this.vitrine ? 0.3 : 0.34, D = 7.6;
    const f = Math.min(W * 1.22, H * 2.8), cosY = Math.cos(yaw), sinY = Math.sin(yaw), cosP = Math.cos(p), sinP = Math.sin(p);
    const proj = ([x, y, z]) => {
      const X = x * cosY - z * sinY, Z = x * sinY + z * cosY, Y = y - 0.62;
      const Y2 = Y * cosP + Z * sinP, Z2 = Z * cosP - Y * sinP, k = f / (Z2 + D);
      return [W / 2 + X * k, H * 0.5 - Y2 * k, Z2];
    };
    const profondeur = z => Math.max(0.18, Math.min(1, 0.62 - z * 0.17));
    ctx.clearRect(0, 0, W, H);
    ctx.lineCap = 'round';

    // sol
    ctx.strokeStyle = C.trait; ctx.lineWidth = dpr;
    for (const [a, b] of SOL){ const A = proj(a), B = proj(b); ctx.globalAlpha = 0.55 * profondeur((A[2] + B[2]) / 2); ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke(); }

    // ombre portée sous la voiture
    const o = proj([0, 0, 0]), ox = proj([2.3, 0, 0]), oz = proj([0, 0, 1.1]);
    const rx = Math.max(Math.hypot(ox[0] - o[0], ox[1] - o[1]), Math.hypot(oz[0] - o[0], oz[1] - o[1])) * 1.05, ry = rx * 0.22;
    ctx.save(); ctx.translate(o[0], o[1]); ctx.scale(1, ry / rx);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
    g.addColorStop(0, C.accent); g.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.16; ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, rx, 0, Math.PI * 2); ctx.fill(); ctx.restore();

    // plan de balayage
    if (!this.fixe && !this.vitrine){
      const s = 2.35 * Math.sin(dt / 900), q = [[s, 0, -1.05], [s, 0, 1.05], [s, 1.55, 1.05], [s, 1.55, -1.05]].map(proj);
      ctx.globalAlpha = 0.1; ctx.fillStyle = C.accent; ctx.beginPath(); q.forEach(([x, y], i) => i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 0.55; ctx.strokeStyle = C.accent; ctx.lineWidth = 1.2 * dpr; ctx.stroke();
    }

    // voiture : d'abord les lignes ordinaires, puis la partie lue, en surbrillance
    const tout = this.actives.has('*'), allume = sg => tout ? !sg.zones.length || sg.zones.includes('habitacle') : sg.zones.some(z => this.actives.has(z));
    const pulse = this.fixe ? 1 : 0.78 + 0.22 * Math.sin(dt / 260);
    const hors = [], dans = [];
    for (const sg of SEGMENTS) (allume(sg) ? dans : hors).push(sg);
    ctx.strokeStyle = C.doux; ctx.lineWidth = dpr; ctx.shadowBlur = 0;
    for (const sg of hors){ const A = proj(sg.a), B = proj(sg.b); ctx.globalAlpha = 0.5 * profondeur((A[2] + B[2]) / 2); ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke(); }
    ctx.strokeStyle = C.accent; ctx.lineWidth = 1.7 * dpr; ctx.shadowColor = C.accent; ctx.shadowBlur = 8 * dpr;
    for (const sg of dans){ const A = proj(sg.a), B = proj(sg.b); ctx.globalAlpha = pulse * profondeur((A[2] + B[2]) / 2); ctx.beginPath(); ctx.moveTo(A[0], A[1]); ctx.lineTo(B[0], B[1]); ctx.stroke(); }
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
}
