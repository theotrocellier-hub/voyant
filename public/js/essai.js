// Essai complet de Voyant : toutes les lectures de l'appli enchaînées sur la vraie voiture, en lecture seule
// (aucun effacement, aucun test d'actionneur, aucun réglage changé), puis un seul rapport à partager.
// Sert à savoir ce qui marche vraiment sur une voiture : chaque étape dit ce qu'elle a lu, ou pourquoi elle a échoué.

import { PIDS } from './obd.js';
import { lireCalculateurs, lireMoteurUds } from './calculateurs.js';
import { calculateursValise, essentiels, ESSENTIEL, Calculateur, Actionneurs, Compteur, actionneursPossibles, compteurPossible, modeleValise } from './valise.js';
import { Codage, optionsPour } from './options.js';

const nf = (v, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const can11 = v => v.can && /^[68]$/.test(v.protocole || '');
const MAX_VALEURS = 40; // demandes « L'essentiel » au plus (une boîte EDC en a une vingtaine)

// étapes : { id, nom, quand(ctx) → vrai si elle concerne cette voiture, faire(ctx, info) → { lignes: [[nom, valeur]], note } }
export const ETAPES = [
  { id: 'liaison', nom: 'Boîtier et voiture', quand: () => true,
    async faire({ v, infos }){
      const t = await v.tension();
      return { lignes: [['Boîtier', [infos.boitier, infos.version].filter(Boolean).join(' · ') || '?'], ['Protocole', v.nomProtocole || '?'],
        ['VIN', infos.vin || 'non lu'], ['Marque', infos.marque || 'inconnue'], ['Batterie', t != null ? nf(t, 1) + ' V' : 'non lue'],
        ['Mesures standard proposées', String(v.pids.size)]] };
    } },
  { id: 'moteur', nom: 'Défauts du moteur', quand: () => true,
    async faire({ v }){
      if (v.uds){
        const l = await lireMoteurUds(v);
        if (!l) throw new Error('le calculateur moteur ne donne pas ses défauts en UDS');
        return { lignes: [['Défauts (UDS)', l.length ? l.map(d => d.code + ' ' + d.statuts.join('+')).join(', ') : 'aucun']] };
      }
      const e = await v.etat(), m = await v.codes('03'), a = await v.codes('07'), p = await v.codes('0A');
      const pret = e ? e.moniteurs.filter(x => x.pret).length : 0;
      return { lignes: [['Voyant moteur', e ? (e.voyant ? 'allumé' : 'éteint') : 'non lu'], ['Tests antipollution faits', e ? `${pret} sur ${e.moniteurs.length}` : 'non lu'],
        ...[['Mémorisés', m], ['En attente', a], ['Permanents', p]].map(([k, l]) => [k, !l ? 'non lu (pas de réponse)' : l.join(', ') || 'aucun'])] };
    } },
  { id: 'valeurs', nom: 'Valeurs standard', quand: ({ v }) => v.pids.size > 0,
    async faire({ v }){
      const lignes = [];
      for (const pid of [0x05, 0x0C, 0x0D, 0x0B, 0x0F, 0x42, 0x2F, 0x5C]){
        if (!v.pids.has(pid) || !PIDS[pid]) continue;
        const x = await v.valeur(pid);
        lignes.push([PIDS[pid].nom, x ? nf(x.valeur, x.d) + ' ' + x.unite : 'pas de réponse']);
      }
      if (!lignes.length) throw new Error('aucune des mesures habituelles n\'est proposée');
      return { lignes };
    } },
  { id: 'calculateurs', nom: 'Autres calculateurs', quand: ({ v }) => can11(v),
    async faire({ v, infos }, info){
      const l = await lireCalculateurs(v, infos.marque, nom => info('Autres calculateurs : ' + nom));
      if (!l.length) throw new Error('aucun autre calculateur n\'a répondu');
      return { lignes: l.map(c => [c.nom + ' (' + c.tx + ')', !c.lisible ? 'répond, défauts illisibles' : c.codes.length ? c.codes.map(d => d.code).join(', ') : 'aucun défaut']) };
    } },
  { id: 'essentiel', nom: 'Valeurs constructeur (L\'essentiel)', quand: ({ v }) => v.can,
    async faire({ v, infos, voitureId, journal }, info){
      const m = await modeleValise(infos, voitureId);
      const liste = await calculateursValise(infos.marque, m.fichier, m.annee);
      const lignes = []; let demandes = 0, muettes = 0;
      for (const c of liste){
        const cmds = essentiels(c);
        if (!cmds.length) continue;
        info('L\'essentiel : ' + c.nom);
        const k = new Calculateur(v, c, journal);
        try {
          for (const cmd of cmds){
            if (demandes++ >= MAX_VALEURS) break;
            const r = await k.lire(cmd);
            if (r === null){ muettes++; if (muettes >= 2 && !lignes.some(l => l[0].startsWith(c.nom))) break; continue; }
            for (const s of r) if (ESSENTIEL.test(s.n)) lignes.push([c.nom + ' · ' + s.n, s.v + (s.u ? ' ' + s.u : '')]);
          }
        } finally { await k.terminer(); }
      }
      if (!lignes.length) throw new Error(m.fichier ? `rien lu avec le modèle « ${m.choix || m.marque} » (${demandes} demandes)` : 'pas de valeurs constructeur pour cette marque');
      return { lignes, note: `Modèle : ${m.choix || 'tous modèles ' + (m.marque || '')}${m.annee ? ', ' + m.annee : ''}` };
    } },
  { id: 'habitacle', nom: 'Boîtier habitacle (Renault)', quand: ({ v, infos }) => can11(v) && actionneursPossibles(infos.marque, { tx: '745' }),
    async faire({ v, journal }){
      const a = new Actionneurs(v, journal);
      try {
        const i = await a.entrer(); // identification seulement : aucune commande n'est envoyée
        const e = await a.etats();
        const nb = e ? e.groupes.reduce((n, [, l]) => n + l.length, 0) : 0;
        return { lignes: [...i.lignes, ['Version vérifiée', i.verifie ? 'oui' : 'non'], ['États lus', e ? `${nb} (portes, feux, contacteurs…)` : 'aucun'], ...(e?.valeurs || [])] };
      } finally { await a.sortir(); }
    } },
  { id: 'compteur', nom: 'Tableau de bord (Renault)', quand: ({ v, infos }) => can11(v) && compteurPossible(infos.marque, { tx: '743' }),
    async faire({ v, journal }){
      const c = new Compteur(v, journal);
      try {
        const i = await c.ouvrir(); // identification seulement : aucun test n'est lancé
        return { lignes: [['Tableau de bord', 'reconnu (Clio 4 / Captur / Twingo 3)'], ['Version diag', String(i.diag)], ['Version vérifiée', i.verifie ? 'oui' : 'non']] };
      } finally { await c.fermer(); }
    } },
  { id: 'options', nom: 'Options (lecture seule)', quand: ({ v, infos }) => !!optionsPour(infos.marque) && /^[68]$/.test(v.protocole || ''),
    async faire({ v, infos, demo, journal }, info){
      const c = new Codage(v, optionsPour(infos.marque), infos.vin, { demo, journal });
      try {
        const l = await c.lireTout(nom => info('Options : ' + nom));
        if (!l.length) throw new Error('aucune option trouvée (le journal dit ce que chaque calculateur a répondu)');
        return { lignes: l.map(o => [o.nom, o.choix[c.valeurs[o.id]] ?? '?']) };
      } finally { await c.terminer().catch(() => {}); }
    } },
];

// lance l'essai ; debut(étapes retenues), puis suivi(i, étape, texte) à chaque changement ; arreter() → vrai pour s'arrêter.
// Renvoie le résultat complet.
export async function essaiComplet(ctx, suivi = () => {}, arreter = () => false, debut = () => {}){
  const etapes = ETAPES.filter(e => e.quand(ctx));
  debut(etapes);
  const res = { date: Date.now(), infos: { ...ctx.infos }, demo: !!ctx.demo, etapes: etapes.map(e => ({ id: e.id, nom: e.nom, etat: 'attente' })) };
  for (const [i, e] of etapes.entries()){
    const r = res.etapes[i];
    if (arreter()){ r.etat = 'saute'; r.erreur = 'essai arrêté'; continue; }
    r.etat = 'encours'; suivi(i, r);
    const t0 = Date.now();
    ctx.journal(`# Essai : ${e.nom}`);
    try { Object.assign(r, await e.faire(ctx, texte => suivi(i, r, texte)), { etat: 'ok' }); }
    catch (err){ r.etat = 'echec'; r.erreur = err.message; ctx.journal(`! Essai, ${e.nom} : ${err.message}`); }
    finally { await ctx.v.retablir().catch(() => {}); }
    r.duree = Date.now() - t0;
    suivi(i, r);
  }
  return res;
}

// rapport texte, à envoyer (avec le journal à la suite)
export function texteEssai(res, version = ''){
  const ok = res.etapes.filter(e => e.etat === 'ok').length;
  const l = [`Essai complet de Voyant${version ? ' (' + version + ')' : ''}`, new Date(res.date).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }),
    `${res.infos.marque || 'Marque inconnue'}${res.infos.vin ? ' · ' + res.infos.vin : ''}${res.demo ? ' · DÉMO' : ''}`, `${ok} étape(s) réussie(s) sur ${res.etapes.length}`, ''];
  for (const e of res.etapes){
    l.push(`${e.etat === 'ok' ? '✓' : e.etat === 'echec' ? '✕' : '–'} ${e.nom}${e.duree != null ? ` (${nf(e.duree / 1000, 1)} s)` : ''}`);
    if (e.erreur) l.push('   ' + e.erreur);
    if (e.note) l.push('   ' + e.note);
    for (const [n, v] of e.lignes || []) l.push(`   ${n} : ${v}`);
  }
  return l.join('\n');
}
