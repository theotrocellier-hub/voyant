// Voyant : interface.
// Onglet Diagnostic : défauts du moteur et des autres calculateurs, rapport, contrôle technique, effacement,
// test batterie, valeurs en direct, historique. Onglet Options : réglages de la voiture à activer ou désactiver.

import { TransportBle, Elm, Voiture, ErreurVoiture, pause, PIDS } from './obd.js';
import { TransportDemo, TransportDemoCamion } from './demo.js';
import { fiche, GRAVITES, analyserRecherche, chercherFiches } from './codes.js';
import { lireVin, MARQUES } from './marques.js';
import { Codage, optionsPour, MARQUES_OPTIONS, ssAutresPour } from './options.js';
import { essaiComplet, texteEssai } from './essai.js';
import { lireCalculateurs, effacerCalculateurs, profil, lireMoteurUds, typePanne, balayer, definirTrouves, cibles } from './calculateurs.js';
import { analyserOccasion, lireKm } from './occasion.js';
import { Enregistrement, tracer, FENETRE, CLE_ENREG, nfd } from './direct.js';
import { Scanner3D, zonePour } from './anim3d.js';
import { monterValise } from './valise.js';
import { ficheJ1939, FMI, nomAdresse } from './j1939.js';
import { monterGarage, noterConnexion, voitures, rappels, appliquerTheme, plaqueHtml, plaqueDe } from './garage.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const nf = (v, d = 0) => v.toLocaleString('fr-FR', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtV = v => v == null ? '–' : nf(v, 1) + ' V';
const dateCourte = t => new Date(t).toLocaleString('fr-FR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const dateLongue = t => new Date(t).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
const appliIphone = () => window.__obdApp === 'ios';
const VERSION = 'voyant-v19'; // même nom que le cache de sw.js (vérifié par les tests)
const k24 = v => v > 18 ? 2 : 1; // camions, cars et gros utilitaires : circuit 24 V

const CLE_JOURNAL = 'voyant:journal', MAX_JOURNAL = 4000; // avant S : chargerJournal() s'en sert
const S = { t: null, elm: null, v: null, demo: false, infos: null, rapport: null, codage: null, options: null,
  occupe: false, direct: false, boucle: null, reconnexion: false, journal: chargerJournal(),
  suivis: new Set(lireJson('voyant:suivis') || [0x0C]), tours: [], enreg: Enregistrement.depuis(lireJson(CLE_ENREG)), dernieres: {} };

const anim = new Scanner3D(document.getElementById('scan3d')), animOpt = new Scanner3D(document.getElementById('scan3dOpt'));
// voiture 3D en vitrine (accueil et voiture connectée) : tourne seulement quand elle est à l'écran
for (const id of ['vitrine3d', 'vitrinePret']){
  const c = document.getElementById(id), sc = new Scanner3D(c);
  if (c && 'IntersectionObserver' in window) new IntersectionObserver(([e]) => e.isIntersecting ? sc.demarrer({ vitrine: true }) : sc.arreter()).observe(c);
  addEventListener('voyant:theme', () => { if (sc.raf || sc.fixe) sc.demarrer({ vitrine: true }); });
}
appliquerTheme(localStorage.getItem('voyant:theme') || 'violet');

const STATUTS = {
  present: { nom: 'Présent', aide: 'Le défaut est là en ce moment.' },
  memorise: { nom: 'Mémorisé', aide: 'Défaut confirmé et enregistré par le calculateur.' },
  attente: { nom: 'En attente', aide: 'Vu une fois, pas encore confirmé. S\'il revient, il sera mémorisé.' },
  permanent: { nom: 'Permanent', aide: 'Reste même après un effacement, jusqu\'à ce que la voiture vérifie elle-même la réparation en roulant.' },
  passe: { nom: 'Passé', aide: 'Défaut qui n\'est plus actif, gardé en mémoire par le calculateur.' },
};
const actifCode = c => c.statuts.some(s => s !== 'permanent' && s !== 'passe');

function lireJson(cle){ try { return JSON.parse(localStorage.getItem(cle)); } catch { return null; } }
// écriture sur le téléphone qui ne casse jamais ce qui est en cours (mémoire pleine, navigation privée) ; prévient une fois
let pleinSignale = false;
function stocker(cle, valeur){
  try { localStorage.setItem(cle, typeof valeur === 'string' ? valeur : JSON.stringify(valeur)); return true; }
  catch (e){
    journal('! Mémoire du téléphone : ' + cle + ' pas gardé (' + (e?.name || e) + ')');
    if (!pleinSignale){ pleinSignale = true; setTimeout(() => toast('Mémoire du téléphone pleine : ce résultat n\'a pas pu être gardé. Libère de la place (Garage > sauvegarde, puis efface l\'enregistrement des valeurs).', true), 0); }
    return false;
  }
}

// Journal technique : gardé sur le téléphone (coupure Bluetooth, rechargement, appli fermée), 4 000 lignes au plus.
// Chaque ouverture de Voyant ajoute une ligne « ==== » datée : on retrouve le début d'une séance même le lendemain.
function chargerJournal(){ try { const l = JSON.parse(localStorage.getItem(CLE_JOURNAL)); return Array.isArray(l) ? l.slice(-MAX_JOURNAL) : []; } catch { return []; } }
let minuterieJ = null;
function sauverJ(){
  clearTimeout(minuterieJ); minuterieJ = null;
  try { localStorage.setItem(CLE_JOURNAL, JSON.stringify(S.journal)); }
  catch { S.journal.splice(0, Math.ceil(S.journal.length / 2)); try { localStorage.setItem(CLE_JOURNAL, JSON.stringify(S.journal)); } catch {} } // stockage plein
}
const planifierJ = () => { if (!minuterieJ) minuterieJ = setTimeout(sauverJ, 1500); };
addEventListener('pagehide', sauverJ);
// filet de sécurité : une erreur imprévue est notée dans le journal (Theo peut l'envoyer) au lieu de passer inaperçue
addEventListener('error', e => { journal('! Erreur inattendue : ' + (e.message || e.error) + (e.filename ? ` (${e.filename.split('/').pop()}:${e.lineno})` : '')); });
addEventListener('unhandledrejection', e => { const r = e.reason; journal('! Erreur inattendue : ' + (r?.message || r) + (r?.stack ? ' | ' + String(r.stack).split('\n')[1]?.trim() : '')); });
document.addEventListener('visibilitychange', () => { if (document.hidden) sauverJ(); });
// lignes répétées regroupées : une boucle qui s'emballe (« > ATRV », « < ERROR » mille fois) ne doit pas effacer le début du journal
const RJ = { a: null, b: null, n: 0, attente: false };
function ecrireJ(l){ S.journal.push(new Date().toLocaleTimeString('fr-FR') + ' ' + l); if (S.journal.length > MAX_JOURNAL) S.journal.splice(0, 500); planifierJ(); }
function marquerJ(){ RJ.n++; const i = S.journal.length - 1; S.journal[i] = S.journal[i].replace(/ \(×\d+\)$/, '') + ` (×${RJ.n + 1})`; planifierJ(); }
function journal(l){
  if (RJ.attente){ // la ligne précédente répétait l'avant-dernière : la paire se répète-t-elle ?
    RJ.attente = false;
    if (l === RJ.b){ S.journal.pop(); marquerJ(); return; }
    RJ.a = RJ.avant; RJ.b = RJ.prov; RJ.n = 0; // non : la ligne gardée devient la dernière
  }
  if (l === RJ.b){ marquerJ(); return; }
  ecrireJ(l);
  if (RJ.a != null && l === RJ.a){ RJ.attente = true; RJ.prov = l; RJ.avant = RJ.b; return; }
  RJ.a = RJ.b; RJ.b = l; RJ.n = 0;
}

// ---------- petits outils d'interface ----------
function etat(texte, mode = ''){ $('etatTexte').textContent = texte; $('etat').className = 'puce ' + mode; }
function etatConnecte(){ if (S.v) etat((S.infos?.marque || 'Voiture') + (S.demo ? ' · démo' : S.v.endormie ? ' · contact coupé' : ' · connectée'), 'connecte'); else etat('Non connecté'); }

let minuterieToast;
function toast(msg, erreur = false){
  const t = $('toast');
  t.textContent = msg; t.className = 'toast' + (erreur ? ' erreur' : ''); t.hidden = false;
  clearTimeout(minuterieToast); minuterieToast = setTimeout(() => { t.hidden = true; }, erreur ? 8000 : 5000);
}

// feuille du bas : renvoie la valeur du bouton choisi (null si fermée)
function feuille({ titre, corps, boutons }){
  return new Promise(resolve => {
    $('feuilleTitre').textContent = titre;
    $('feuilleCorps').innerHTML = corps;
    const zone = $('feuilleBoutons');
    zone.innerHTML = ''; zone.className = 'boutons' + (boutons.length === 1 ? ' une' : '');
    const avant = document.activeElement;
    const fermer = v => {
      $('feuille').hidden = $('voile').hidden = true;
      document.removeEventListener('keydown', touche);
      avant?.focus?.();
      resolve(v);
    };
    const touche = e => { if (e.key === 'Escape') fermer(null); };
    for (const b of boutons){
      const el = document.createElement('button');
      el.type = 'button'; el.className = 'bouton ' + (b.classe || ''); el.textContent = b.texte;
      el.addEventListener('click', () => fermer(b.valeur));
      zone.append(el);
    }
    $('voile').onclick = () => fermer(null);
    document.addEventListener('keydown', touche);
    $('feuille').hidden = $('voile').hidden = false;
    zone.firstElementChild?.focus();
  });
}

function vue(nom){
  if (nom !== 'valise' && S.vue === 'valise') valise.quitter();
  S.vue = nom;
  for (const b of document.querySelectorAll('.onglets button')){
    if (b.dataset.vue === nom) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  $('vue-diag').hidden = nom !== 'diag';
  $('vue-options').hidden = nom !== 'options';
  $('vue-garage').hidden = nom !== 'garage';
  $('vue-valise').hidden = nom !== 'valise';
  if (nom === 'valise') valise.afficher();
  if (nom === 'options') afficherOptions();
  if (nom === 'garage') garage.afficher(S.voitureId);
  window.scrollTo(0, 0);
}

let verrou = null;
async function verrouEcran(on){
  try {
    if (on && 'wakeLock' in navigator && !verrou){ verrou = await navigator.wakeLock.request('screen'); verrou.addEventListener('release', () => { verrou = null; }); }
    else if (!on && verrou){ await verrou.release(); verrou = null; }
  } catch {}
}

function voitureHtml(i, extra = []){
  const lignes = [
    i.vin && ['VIN', `<span class="mono">${esc(i.vin)}</span>`],
    i.pays && ['Fabriquée en', esc(i.pays)],
    i.energie && ['Énergie', esc(i.energie)],
    i.km && ['Kilométrage', esc(nf(i.km) + ' km')],
    i.tension && ['Batterie', esc(fmtV(i.tension) + (k24(i.tension) > 1 ? ' (circuit 24 V)' : '')
      + (i.tension / k24(i.tension) > 13.2 ? ' (en charge)' : i.tension / k24(i.tension) < 12 ? ' (faible)' : ''))],
    i.protocole && ['Protocole', esc(i.protocole)],
    ...extra,
  ].filter(Boolean);
  return `<div class="nom-ligne"><div class="nom">${esc(i.marque || 'Voiture connectée')}</div>${plaqueHtml(i.plaque, true)}</div>
    <dl>${lignes.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;
}

// ---------- connexion ----------
async function connecter(demo, appareil = null, profond = false){
  if (S.t) return;
  const msg = $('connexionMsg');
  msg.textContent = ''; msg.className = 'message'; $('btnProfond').hidden = true;
  for (const b of ['btnConnecter', 'btnDemo', 'btnReconnecter']) $(b).disabled = true;
  etat('Connexion…', 'travail');
  const t = demo ? (demo === 'camion' ? new TransportDemoCamion() : new TransportDemo({ scenic: demo === 'scenic' })) : new TransportBle(appareil);
  try {
    if (appareil) msg.textContent = `Recherche de « ${appareil.name || 'ton boîtier'} »…`;
    await t.ouvrir();
    S.t = t; S.demo = !!demo;
    t.onClose = () => perdu(t);
    S.elm = new Elm(t, journal);
    S.v = null;
    const v = new Voiture(S.elm);
    await v.connecter(e => { msg.textContent = e + '…'; etat(e + '…', 'travail'); }, { profond });
    if (!demo && t.device?.id) stocker('voyant:boitier', { id: t.device.id, nom: t.nom });
    if (v.endormie){
      // contact coupé : on reprend la dernière voiture connectée (même boîtier) en attendant que le contact soit mis
      const derniere = voitures().filter(x => !x.demo).sort((a, b) => (b.vu || 0) - (a.vu || 0))[0];
      S.infos = { vin: derniere?.vin || '', marque: derniere?.marque || '', pays: '', tension: await v.tension(), energie: '', km: null,
        protocole: v.nomProtocole, version: v.version, boitier: t.nom, endormie: true };
      S.voitureId = derniere?.id || noterConnexion(S.infos, demo).id;
      journal('# Contact coupé : ' + JSON.stringify(S.infos));
    } else {
      msg.textContent = 'Identification de la voiture…';
      await identifier(v, t, demo);
    }
    valise.oublier();
    S.v = v; S.rapport = null; S.options = null; S.codage = null;
    msg.textContent = '';
    etatConnecte();
    verrouEcran(true);
    if (v.endormie) guetterContact();
  } catch (e){
    journal('! ' + e.message);
    t.onClose = () => {};
    try { t.fermer(); } catch {}
    S.t = S.elm = S.v = null;
    etat('Non connecté');
    msg.className = 'message erreur';
    if (e.code === 'SANS_BLUETOOTH') msg.textContent = $('sansBt').textContent || 'Ce navigateur ne sait pas utiliser le Bluetooth.';
    else if (e.name === 'NotFoundError') msg.textContent = /cancel/i.test(e.message) ? '' : 'Aucun boîtier trouvé. Vérifie qu\'il est bien branché (sa lumière s\'allume) et que le Bluetooth du téléphone est activé.';
    else if (e instanceof ErreurVoiture){
      msg.textContent = e.message;
      // rien n'a répondu : proposer d'essayer chaque protocole un par un (voitures anciennes, boîtiers copiés)
      if (e.muette){ const b = $('btnProfond'); b.hidden = false; b.onclick = () => connecter(false, t.device || appareil, true); }
    }
    else if (appareil) msg.textContent = 'Le boîtier ne répond pas. Vérifie qu\'il est branché, puis utilise « Connecter ».';
    else msg.textContent = 'Connexion impossible : ' + e.message + '. Débranche et rebranche le boîtier, puis réessaie.';
  } finally {
    for (const b of ['btnConnecter', 'btnDemo', 'btnReconnecter']) $(b).disabled = false;
    afficherDiag(); afficherOptions();
  }
}

// la voiture est identifiée (VIN, marque, batterie, énergie, kilométrage)
async function identifier(v, t, demo){
  const vin = await v.vin(), tension = await v.tension(), energie = await v.energie();
  const km = v.pids.has(0xA6) ? (await v.valeur(0xA6))?.valeur : null;
  const lu = lireVin(vin);
  S.infos = { vin, marque: lu.marque || localStorage.getItem('voyant:marque:' + (vin || '?')) || '', pays: lu.pays, tension, energie, km,
    protocole: v.nomProtocole, version: v.version, boitier: t.nom };
  journal('# Voiture : ' + JSON.stringify(S.infos));
  S.voitureId = noterConnexion(S.infos, demo).id;
  if (S.infos.marque) remplirMarquesCode(S.infos.marque);
  definirTrouves(lireJson(cleTrouves()));
}

// Contact coupé : on regarde régulièrement si la voiture répond (toutes les 4 s pendant 3 min, puis toutes les 15 s
// jusqu'à 10 min ; au-delà, on arrête pour ne pas réveiller la voiture inutilement : bouton « Réessayer »).
async function guetterContact(){
  if (S.guet) return;
  S.guet = true; S.guetFini = false; afficherDiag();
  const v = S.v, t0 = Date.now();
  try {
    while (S.v === v && v.endormie){
      const age = Date.now() - t0;
      if (age > 10 * 60000){ S.guetFini = true; break; }
      await pause(age < 3 * 60000 ? 4000 : 15000);
      if (S.v !== v || !v.endormie) break;
      if (S.occupe || S.reconnexion || document.hidden || valise.enSession()) continue;
      S.occupe = true;
      let ok = false;
      try { ok = await v.reveiller(); } catch (e){ journal('! ' + e.message); } finally { S.occupe = false; }
      if (ok && S.v === v){
        journal('# Contact mis : la voiture répond');
        S.occupe = true;
        try { await identifier(v, S.t, S.demo); } finally { S.occupe = false; }
        valise.oublier(); if (S.vue === 'valise') valise.afficher();
        toast('Contact mis : la voiture répond.');
        etatConnecte();
      }
    }
  } finally { S.guet = false; afficherDiag(); }
}

// coupure Bluetooth inattendue : on tente de se reconnecter seul avant d'abandonner
async function perdu(t){
  if (S.t !== t || S.reconnexion) return;
  S.coupures = (S.coupures || 0) + 1; // les tests en cours s'arrêtent (voir testBatterie)
  if (t.reconnecter && !t.ferme && S.v){
    const enDirect = S.direct;
    S.reconnexion = true; S.direct = false; S.jetonDirect = null;
    etat('Reconnexion…', 'travail');
    toast('Liaison Bluetooth perdue : reconnexion…');
    journal('# Coupure Bluetooth, reconnexion');
    try {
      if (await t.reconnecter() && S.t === t){
        await S.v.connecter(() => {});
        S.reconnexion = false;
        etatConnecte();
        toast('Boîtier reconnecté.' + (enDirect ? ' Les valeurs en direct reprennent.' : ''));
        afficherDiag();
        if (enDirect && !S.occupe){ await S.boucle; S.boucle = null; basculerDirect(); }
        return;
      }
    } catch (e){ journal('! ' + e.message); }
    S.reconnexion = false;
  }
  deconnecte(t);
}

function deconnecte(t){
  if (S.t !== t) return;
  S.direct = false; S.jetonDirect = null;
  if (S.enreg?.actif){ S.enreg.arreter(); sauverEnreg(); journal('# Enregistrement des valeurs : arrêté (boîtier déconnecté)'); }
  S.coupures = (S.coupures || 0) + 1;
  S.elm?.tuer(); // ce qui tournait encore sur l'ancienne connexion ne doit plus rien envoyer au boîtier
  S.t = S.elm = S.v = S.codage = S.options = null; S.occupe = false;
  valise.oublier(); if (S.vue === 'valise') valise.afficher();
  etat('Non connecté');
  verrouEcran(false);
  $('progression').hidden = $('optProgression').hidden = true;
  afficherDiag(); afficherOptions(); proposerBoitier(); rendreEnreg(); majCourbes(true);
  toast('Boîtier déconnecté.');
}
async function deconnecter(){
  const t = S.t; if (!t) return;
  await arreterDirect();
  t.fermer();
  setTimeout(() => deconnecte(t), 400); // au cas où le boîtier ne signale pas la déconnexion
}

// boîtier déjà autorisé dans ce navigateur : bouton pour se reconnecter sans la liste de choix
async function proposerBoitier(){
  const b = $('btnReconnecter');
  b.hidden = true;
  let mem; try { mem = JSON.parse(localStorage.getItem('voyant:boitier')); } catch {}
  if (!mem || appliIphone()) return;
  const d = (await TransportBle.connus()).find(x => x.id === mem.id);
  if (!d || S.t) return;
  b.hidden = false;
  b.querySelector('span').textContent = `Reconnecter « ${d.name || mem.nom} »`;
  b.onclick = () => connecter(false, d);
}

// ---------- partage d'un fichier texte (journal, essai) ----------
// fichier par la feuille de partage (Messages, Mail, WhatsApp, Fichiers…), sinon texte, sinon presse-papiers, sinon téléchargement
async function partagerFichier(texte, nom, titre, type = 'text/plain'){
  let f = null; try { f = new File([texte], nom, { type }); } catch {}
  try { if (f && navigator.canShare?.({ files: [f] })){ await navigator.share({ files: [f], title: titre }); return 'partage'; } }
  catch (e){ if (e.name === 'AbortError') return 'annule'; journal('! Partage du fichier : ' + e.message); }
  try { if (navigator.share){ await navigator.share({ title: titre, text: texte }); return 'partage'; } }
  catch (e){ if (e.name === 'AbortError') return 'annule'; journal('! Partage du texte : ' + e.message); }
  try { await navigator.clipboard.writeText(texte); toast(titre + ' copié : colle-le dans un message.'); return 'copie'; } catch {}
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([texte], { type })); a.download = nom; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return 'fichier';
}
const nomFichier = base => `voyant-${base}-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}.txt`;
function enteteJournal(){
  const i = S.infos;
  return [`Journal technique de Voyant (${VERSION})`, `Envoyé le ${dateLongue(Date.now())}`, `Navigateur : ${navigator.userAgent}`,
    S.v ? `Connecté : ${i?.marque || 'marque ?'} · ${i?.vin || 'sans VIN'} · ${[i?.boitier, i?.version, i?.protocole].filter(Boolean).join(' · ')}` : 'Pas connecté', ''];
}
async function partagerJournal(){
  sauverJ();
  if (!S.journal.length){ toast('Le journal est vide : connecte le boîtier, puis réessaie.'); return; }
  await partagerFichier([...enteteJournal(), ...S.journal].join('\n'), nomFichier('journal'), 'Journal Voyant');
}
async function viderJournal(){
  const ok = await feuille({ titre: 'Vider le journal ?', corps: `<p>Les ${nf(S.journal.length)} lignes du journal technique seront effacées de ce téléphone. Partage-le d'abord si tu veux me l'envoyer.</p>`,
    boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Vider', valeur: true, classe: 'danger' }] });
  if (!ok) return false;
  S.journal.length = 0; RJ.a = RJ.b = null; RJ.n = 0; RJ.attente = false; sauverJ();
  toast('Journal vidé.');
  return true;
}

async function infosBoitier(){
  if (!S.v){ vue('diag'); return; }
  const r = await feuille({
    titre: S.infos.marque || 'Voiture connectée',
    corps: `<div class="voiture">${voitureHtml(S.infos, [['Boîtier', esc(S.infos.boitier + (S.infos.version ? ' · ' + S.infos.version : ''))]])}</div>
      <details><summary>Journal technique</summary><pre class="journal">${esc(S.journal.slice(-300).join('\n'))}</pre></details>`,
    boutons: [{ texte: 'Partager le journal', valeur: 'partager' }, { texte: 'Déconnecter', valeur: 'deco', classe: 'danger' }],
  });
  if (r === 'partager') partagerJournal();
  if (r === 'deco') deconnecter();
}

// ---------- diagnostic ----------
function afficherDiag(){
  const co = !!S.v;
  $('connexion').hidden = co;
  $('pret').hidden = !co || S.occupe || !!S.rapport;
  if (co){
    const rp = rappels(S.voitureId);
    $('voiture').innerHTML = voitureHtml({ ...S.infos, plaque: plaqueDe(S.voitureId) }) + (rp.length ? `<div class="rappel"><b>À prévoir</b><ul>${rp.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
      <button class="lien" type="button" data-aller="garage">Voir le garage</button></div>` : '');
  }
  const dort = co && !!S.v.endormie;
  const lourd = co && !!S.v.j1939;
  $('btnLancer').disabled = dort; $('btnBatterie').disabled = dort; $('btnOccasion').disabled = dort;
  // poids lourd : diagnostic en lecture seule uniquement (pas de valeurs OBD, de contrôle avant achat ni d'essai voiture)
  $('btnOccasion').hidden = $('btnEssai').hidden = lourd;
  $('btnBalayer').hidden = !co || lourd || !S.v.can;
  $('contactCoupe').hidden = !dort;
  if (dort) $('contactCoupe').innerHTML = (S.guetFini
    ? 'La voiture ne répond toujours pas : je ne guette plus le contact, pour ne pas user la batterie. Mets le contact, puis touche « Réessayer ».'
    : 'Contact coupé : le moteur dort, mais le réseau de la voiture répond. Mets le contact (voyants allumés) : je le détecte tout seul. En attendant, la <b>Valise</b> peut lire le boîtier habitacle et les autres calculateurs.')
    + (S.guetFini ? ' <button class="lien" type="button" id="btnGuet">Réessayer</button>' : '');
  $('rapport').hidden = !co || !S.rapport;
  if (co && S.rapport) rendreRapport(S.rapport);
  $('batterie').hidden = !co || (S.occupe && !S.testBatterie);
  $('direct').hidden = !(co || S.enreg) || S.occupe && !S.direct || lourd && !S.enreg;
  $('btnDirect').disabled = !co;
  afficherHistorique();
}

const can11 = v => v.can && /^[68]$/.test(v.protocole || '');

// occasion : contrôle avant achat ({ km } affiché au tableau de bord, ou null) ; lit en plus le VIN de chaque calculateur
async function lancer(occasion = null){
  if (S.occupe || !S.v) return;
  await arreterDirect();
  S.occupe = true; S.rapport = null;
  afficherDiag();
  $('progression').hidden = false;
  $('progression').querySelector('h2').textContent = occasion ? 'Contrôle avant achat…' : 'Diagnostic en cours…';
  const v = S.v, lourd = !!v.j1939, autres = !lourd && v.can && !v.endormie, uds = !!v.uds;
  const AUTRES = occasion ? 'Autres calculateurs et leur VIN' : 'Autres calculateurs (ABS, airbag, boîte…)';
  const etapes = lourd ? ['Défauts actifs (DM1)', 'Défauts passés (DM2)', 'Compteurs', 'Explication des codes'] : uds
    ? ['Voyant et défauts du moteur', 'Compteurs et température', ...(autres ? [AUTRES] : []), 'Explication des codes']
    : ['Voyant et tests antipollution', 'Défauts mémorisés', 'Défauts en attente', 'Défauts permanents', 'Conditions au moment de la panne',
      ...(v.can ? ['Ratés d\'allumage par cylindre'] : []), 'Compteurs et température', ...(autres ? [AUTRES] : []), 'Explication des codes'];
  const ul = $('progEtapes');
  ul.innerHTML = etapes.map(e => `<li>${esc(e)}</li>`).join('');
  const lis = [...ul.children]; let i = 0;
  const etape = async fn => {
    lis[i].className = 'encours'; anim.zone(zonePour(etapes[i]));
    try { return await fn(lis[i]); } finally { lis[i].className = 'fait'; i++; }
  };
  anim.demarrer();
  etat('Diagnostic…', 'travail');
  // une coupure Bluetooth pendant la lecture rend le résultat faux (des défauts manqueraient) : on arrête net
  const coupures0 = S.coupures || 0;
  const liaison = () => { if ((S.coupures || 0) !== coupures0 || S.v !== v) throw Object.assign(new Error(
    'La liaison Bluetooth a été coupée pendant la lecture. Relance le diagnostic : un résultat incomplet pourrait cacher des défauts.'), { coupure: true }); };
  const etape0 = etape;
  const etapeSure = async fn => { liaison(); const x = await etape0(fn); liaison(); return x; };
  try {
    const marque = S.infos.marque, r = { date: Date.now(), infos: { ...S.infos }, demo: S.demo, nonLus: [] };
    const codes = new Map();
    const nonLu = quoi => { if (!r.nonLus.includes(quoi)) r.nonLus.push(quoi); };
    const ajouter = (liste, statut, quoi) => (liste ?? (nonLu(quoi), [])).forEach(c => { if (!codes.has(c)) codes.set(c, { code: c, statuts: [] }); codes.get(c).statuts.push(statut); });
    if (lourd){
      // poids lourd (J1939) : chaque calculateur donne ses défauts actifs (DM1, avec l'état des voyants) et passés (DM2)
      const actifs = await etape(() => v.defautsJ1939(1));
      const passes = await etape(() => v.defautsJ1939(2));
      if (!actifs) nonLu('défauts actifs (DM1)');
      r.compteurs = await etape(() => v.compteursJ1939());
      const par = new Map(), h2 = n => n.toString(16).toUpperCase().padStart(2, '0');
      const calc = sa => par.get(sa) || par.set(sa, { tx: 'J1939', rx: '', ext: '', id: 'J1939.' + h2(sa), nom: nomAdresse(sa), lisible: true, type: 'j1939', codes: [] }).get(sa);
      for (const k of actifs || []){
        const c = calc(k.sa); c.lampes = k.lampes;
        const lampe = k.lampes.stop ? 3 : k.lampes.alerte || k.lampes.mil ? 2 : 1;
        for (const d of k.codes){
          const f = ficheJ1939(d.spn, d.fmi), g = Math.max(f.gravite, lampe);
          c.codes.push({ code: f.code, type: '', statuts: ['present'], fiche: f, g, conseil: f.conseil, n: d.n });
        }
      }
      for (const k of passes || []) for (const d of k.codes){
        const f = ficheJ1939(d.spn, d.fmi), c = calc(k.sa);
        if (c.codes.some(x => x.code === f.code)) continue;
        c.codes.push({ code: f.code, type: '', statuts: ['passe'], fiche: f, g: 1, n: d.n,
          conseil: 'Ce défaut n\'est plus actif. S\'il revient souvent, signale-le à l\'atelier.' });
      }
      r.calculateurs = [...par.values()];
      const l = (actifs || []).map(k => k.lampes);
      r.etat = { voyant: l.some(x => x.mil), stop: l.some(x => x.stop), alerte: l.some(x => x.alerte), nb: (actifs || []).reduce((n, k) => n + k.codes.length, 0), diesel: true, moniteurs: [], sansTests: true };
      r.j1939 = true;
      r.codes = [];
    } else if (uds){
      // voiture récente : défauts lus en UDS ; voyant déduit des défauts si l'état classique n'existe plus
      await etape(async () => {
        r.etat = await v.etat();
        const l0 = await lireMoteurUds(v), l = l0 || [];
        if (!l0) nonLu('défauts du moteur');
        for (const d of l){
          const c = codes.get(d.code) || codes.set(d.code, { code: d.code, statuts: [], type: d.type }).get(d.code);
          for (const s of d.statuts) if (!c.statuts.includes(s)) c.statuts.push(s);
        }
        if (!r.etat) r.etat = { voyant: l.some(d => d.voyant), nb: l.filter(d => d.statuts.includes('memorise')).length, diesel: false, moniteurs: [], sansTests: true };
      });
    } else {
      r.etat = await etape(() => v.etat());
      if (!r.etat) nonLu('voyant moteur et tests antipollution');
      let memo = await etape(() => v.codes('03'));
      // la voiture annonce des défauts (01 01) mais la liste est vide : on relit une fois avant de conclure
      if (memo && !memo.length && r.etat?.nb > 0){ journal(`# ${r.etat.nb} défaut(s) annoncé(s), liste vide : relecture`); memo = await v.codes('03'); }
      if (memo && !memo.length && r.etat?.nb > 0){ memo = null; journal('# Liste des défauts toujours vide'); }
      ajouter(memo, 'memorise', 'défauts mémorisés');
      ajouter(await etape(() => v.codes('07')), 'attente', 'défauts en attente');
      ajouter(await etape(() => v.codes('0A')), 'permanent', 'défauts permanents');
      liaison();
      r.figee = await etape(() => v.conditions());
      if (v.can) r.rates = await etape(() => v.ratesCylindres());
    }
    if (!lourd) r.compteurs = await etape(async () => {
      const o = {};
      for (const pid of [0x05, 0x21, 0x4D, 0x31, 0x30, 0x4E, 0xA6, 0x5B, 0x85]) if (v.pids.has(pid)){ const x = await v.valeur(pid); if (x) o[pid] = x; }
      // batteries des électriques et hybrides rechargeables (norme SAE J1979-3) : état de santé en %
      if (v.can && (v.uds || /lectrique|ybride/i.test(S.infos.energie || ''))) r.santeBatterie = await v.santeBatterie();
      return o;
    });
    r.tension = await v.tension() ?? S.infos.tension;
    S.infos.tension = r.infos.tension = r.tension;
    liaison();
    if (!lourd) r.calculateurs = autres ? await etapeSure(li => lireCalculateurs(v, marque, nom => { li.textContent = 'Autres calculateurs : ' + nom; anim.zone(zonePour(nom)); }, { vin: !!occasion })) : null;
    await etape(async () => {
      r.codes = await Promise.all([...codes.values()].map(async c => {
        const f = await fiche(c.code, marque);
        return { ...c, fiche: f, g: f.gravite, conseil: f.conseil };
      }));
      const rang = c => c.statuts.includes('memorise') ? 0 : c.statuts.includes('attente') ? 1 : 2;
      r.codes.sort((a, b) => rang(a) - rang(b) || b.g - a.g);
      for (const c of r.calculateurs || []){
        const p = profil(c.nom);
        if (c.type === 'j1939') continue; // fiches déjà faites (SPN / FMI)
        c.codes = await Promise.all(c.codes.map(async d => {
          const f = d.maison ? { code: d.code, titre: `Code ${marque || 'constructeur'} ${d.code}`, gravite: p.g, domaine: c.nom, en: '', connu: false, causes: [],
              explication: `Code propre à ${marque || 'la marque'} : sa signification exacte se lit avec l'outil du constructeur (ISTA chez BMW). Note-le pour le garage.` }
            : await fiche(d.code, marque);
          return { ...d, fiche: f, g: f.connu ? f.gravite : p.g, conseil: f.connu ? f.conseil : p.k, calc: c.id };
        }));
      }
    });
    liaison();
    if (r.nonLus.length) journal('# Pas lu : ' + r.nonLus.join(', '));
    r.actifs = actifs(r);
    if (occasion){
      r.occasion = analyserOccasion({ etat: r.etat, codes: r.codes, compteurs: r.compteurs, calculateurs: r.calculateurs, vin: r.infos.vin, kmAffiche: occasion.km });
      journal('# Contrôle avant achat : ' + JSON.stringify({ n: r.occasion.n, points: r.occasion.points.map(p => p.titre), vins: r.occasion.vins, km: occasion.km }));
    }
    r.verdict = verdict(r);
    r.ct = controleTechnique(r);
    r.evolution = evolution(r);
    S.rapport = r;
    enregistrerHistorique(r);
  } catch (e){
    journal('! ' + e.message);
    toast(e.coupure ? e.message : 'Diagnostic interrompu : ' + e.message, true);
  } finally {
    anim.arreter();
    S.occupe = false;
    $('progression').hidden = true;
    etatConnecte();
    afficherDiag();
    if (S.rapport) $('rapport').scrollIntoView({ block: 'start' });
  }
}

// défauts actifs (moteur : mémorisés ou en attente ; autres calculateurs : tous), avec une clé par défaut
function actifs(r){
  const l = r.codes.filter(c => c.statuts.some(s => s !== 'permanent')).map(c => ({ cle: c.code, c }));
  for (const k of r.calculateurs || []) for (const d of k.codes) if (actifCode(d)) l.push({ cle: k.id + ':' + d.code, c: d, calc: k });
  return l;
}

function verdict(r){
  const v = verdictLu(r);
  // une partie n'a pas pu être lue : jamais « Tout va bien », et on le dit quel que soit le verdict
  if (!r.nonLus?.length) return v;
  const manque = `Voyant n'a pas pu lire : ${r.nonLus.join(', ')}. Relance le diagnostic (contact mis) avant de conclure.`;
  return v.n >= 2 ? { ...v, texte: v.texte + ' ' + manque } : { n: Math.max(v.n, 1), titre: 'Lecture incomplète', texte: manque };
}
function verdictLu(r){
  if (r.etat?.stop) return { n: 4, titre: 'Arrête-toi', texte: 'Le voyant rouge STOP est allumé sur au moins un calculateur : arrête le véhicule dès que possible sans danger et fais-le réparer avant de repartir.' };
  const temp = r.compteurs?.[0x05]?.valeur;
  const act = r.actifs.map(a => a.c);
  const gmax = Math.max(0, ...act.map(c => c.g));
  const voyant = !!r.etat?.voyant;
  const confirmes = act.filter(c => c.statuts.includes('memorise') || c.statuts.includes('present'));
  if (temp != null && temp >= 115) return { n: 4, titre: 'Arrête le moteur',
    texte: `Le moteur est trop chaud (${nf(temp)} °C). Coupe-le, laisse-le refroidir, puis vérifie le liquide de refroidissement, moteur froid seulement.` };
  if (gmax === 3) return { n: 3, titre: 'Urgent', texte: 'Au moins un défaut touche la sécurité ou peut abîmer la voiture. Limite la conduite et fais-la réparer rapidement.' };
  if (gmax === 2 || (voyant && confirmes.length)) return { n: 2, titre: 'À faire réparer', texte: 'Rien de dangereux tout de suite, mais à faire réparer bientôt pour éviter que ça s\'aggrave.' };
  if (act.length) return { n: 1, titre: 'À surveiller', texte: confirmes.length
    ? 'Défaut sans gravité : pas d\'urgence, à faire vérifier à l\'occasion.'
    : 'Un défaut a été vu une fois mais n\'est pas encore confirmé. Refais un diagnostic dans quelques jours.' };
  if (r.codes.length) return { n: 1, titre: 'À surveiller', texte: 'Un ancien défaut reste en mémoire jusqu\'à ce que la voiture vérifie elle-même la réparation, en roulant.' };
  if (voyant) return { n: 2, titre: 'Voyant allumé', texte: 'Le voyant moteur est allumé mais aucun code n\'est remonté. Refais un diagnostic moteur tournant.' };
  return { n: 0, titre: 'Tout va bien', texte: r.calculateurs ? 'Aucun défaut, ni dans le moteur ni dans les autres calculateurs lus.' : 'Le calculateur moteur n\'a enregistré aucun défaut.' };
}

// ce que l'électronique dit du contrôle technique (le reste du véhicule est contrôlé à part)
function controleTechnique(r){
  if (r.j1939){
    const p = [r.etat?.voyant ? 'Le voyant moteur est allumé : contre-visite probable.' : 'Aucun voyant moteur allumé.',
      'Le contrôle technique des poids lourds vérifie aussi les freins, l\'éclairage, le chronotachygraphe et la carrosserie : Voyant ne lit que l\'électronique.'];
    if (r.nonLus?.length) p.unshift(`Lecture incomplète (${r.nonLus.join(', ')}) : relance le diagnostic avant de conclure.`);
    return { n: r.etat?.voyant ? 3 : r.actifs.length || r.nonLus?.length ? 1 : 0, titre: r.etat?.voyant ? 'Pas prêt' : r.actifs.length || r.nonLus?.length ? 'À vérifier' : 'Prêt', points: p };
  }
  const bloquant = [], verifier = [];
  if (r.etat?.voyant) bloquant.push('Le voyant moteur est allumé : c\'est une contre-visite.');
  for (const k of r.calculateurs || []){
    if (!k.codes.length) continue;
    if (/airbag/i.test(k.nom)) verifier.push('Défaut airbag enregistré : si le témoin airbag reste allumé au tableau de bord, c\'est une contre-visite.');
    if (/ABS|ESP/i.test(k.nom)) verifier.push('Défaut ABS / ESP enregistré : si le témoin reste allumé au tableau de bord, c\'est une contre-visite.');
  }
  if (!r.etat || r.etat.sansTests) verifier.push('Ta voiture suit la norme récente (OBD sur UDS) ou ne donne pas l\'état de ses tests antipollution : Voyant ne peut pas dire s\'ils sont faits. Le contrôleur le verra avec son outil.');
  const non = (r.etat?.moniteurs || []).filter(m => !m.pret && !m.continu);
  if (non.length) verifier.push(`${non.length} test${non.length > 1 ? 's' : ''} antipollution pas encore fait${non.length > 1 ? 's' : ''} (${non.map(m => m.nom.toLowerCase()).join(', ')}) : c'est le signe d'un effacement récent ou d'une batterie débranchée. Roule une centaine de kilomètres, en ville et sur route, avant d'y aller.`);
  if (r.nonLus?.length) verifier.unshift(`Lecture incomplète (${r.nonLus.join(', ')}) : relance le diagnostic avant de conclure.`);
  if (bloquant.length) return { n: 3, titre: 'Pas prêt', points: [...bloquant, ...verifier] };
  if (verifier.length) return { n: 1, titre: 'À vérifier', points: verifier };
  return { n: 0, titre: 'Prêt', points: ['Aucun voyant ni défaut qui bloquerait le contrôle, et tous les tests antipollution sont faits.'] };
}

// comparaison avec le diagnostic précédent de la même voiture
function evolution(r){
  const vin = r.infos.vin, h = historique().filter(x => x.date < r.date && (vin ? x.vin === vin : x.marque === r.infos.marque && !!x.demo === r.demo));
  if (r.nonLus?.length) return null; // codes pas lus : ils passeraient pour « disparus »
  const prec = h.find(x => x.type !== 'effacement' && !x.incomplet);
  if (!prec) return null;
  const eff = h.find(x => x.type === 'effacement' && x.date > prec.date);
  const avant = new Set(prec.actifs || prec.codes), maintenant = r.actifs.map(a => a.cle);
  const revenus = eff ? maintenant.filter(k => (eff.actifs || []).includes(k)) : [];
  const nouveaux = maintenant.filter(k => !avant.has(k) && !revenus.includes(k));
  const disparus = eff ? [] : [...avant].filter(k => !maintenant.includes(k));
  return { date: prec.date, efface: eff?.date || null, nouveaux, revenus, disparus };
}
const affCle = k => k.includes(':') ? k.split(':')[1] : k;

function rendreRapport(r){
  const nb = r.actifs.length;
  const mons = r.etat?.moniteurs || [], pasPrets = mons.filter(m => !m.pret);
  const marque = r.infos.marque || 'Voiture';
  const ev = r.evolution, nouveaux = new Set(ev?.nouveaux || []), revenus = new Set(ev?.revenus || []);
  const etiq = k => revenus.has(k) ? 'Revenu' : nouveaux.has(k) ? 'Nouveau' : '';
  const lus = r.calculateurs ? r.calculateurs.length + 1 : 1;
  const parts = [];
  if (r.occasion) parts.push(occasionHtml(r));
  parts.push(`<div class="verdict n${r.verdict.n}"><div class="niveau">${esc(r.verdict.titre)}</div><p>${esc(r.verdict.texte)}</p>
    <p class="meta">${esc(marque)}${r.demo ? ' (démo)' : ''} · ${esc(dateCourte(r.date))} · ${lus} calculateur${lus > 1 ? 's' : ''} lu${lus > 1 ? 's' : ''}</p></div>`);
  parts.push(`<div class="chiffres">
    <div class="chiffre${nb ? ' alerte' : ''}"><b>${nb}</b><span>${nb > 1 ? 'défauts actifs' : 'défaut actif'}</span></div>
    <div class="chiffre${r.etat?.voyant ? ' alerte' : ''}"><b>${r.etat ? (r.etat.voyant ? 'Allumé' : 'Éteint') : '–'}</b><span>voyant moteur</span></div>
    <div class="chiffre"><b>${r.tension ? fmtV(r.tension) : '–'}</b><span>batterie</span></div></div>`);

  if (ev && (ev.nouveaux.length || ev.revenus.length || ev.disparus.length)){
    const l = [];
    if (ev.revenus.length) l.push(`<li><span class="c3">Revenu${ev.revenus.length > 1 ? 's' : ''} après l'effacement</span><span class="v mono">${esc(ev.revenus.map(affCle).join(' · '))}</span></li>`);
    if (ev.nouveaux.length) l.push(`<li><span class="c2">Nouveau${ev.nouveaux.length > 1 ? 'x' : ''}</span><span class="v mono">${esc(ev.nouveaux.map(affCle).join(' · '))}</span></li>`);
    if (ev.disparus.length) l.push(`<li><span class="c0">Disparu${ev.disparus.length > 1 ? 's' : ''}</span><span class="v mono">${esc(ev.disparus.map(affCle).join(' · '))}</span></li>`);
    parts.push(`<section class="carte"><h2>Depuis le ${esc(dateCourte(ev.date))}</h2>
      ${ev.revenus.length ? '<p class="note">Un défaut revenu après un effacement veut dire que la panne n\'est pas réparée.</p>' : ''}
      <ul class="liste">${l.join('')}</ul></section>`);
  } else if (ev) parts.push(`<p class="note centre">Rien de nouveau depuis le diagnostic du ${esc(dateCourte(ev.date))}.</p>`);

  if (!r.j1939) parts.push(`<section class="bloc"><h2 class="titre-bloc">Moteur et antipollution${r.codes.length ? ` (${r.codes.length})` : ''}</h2>
    ${r.codes.length ? `<ul class="codes">${r.codes.map(c => codeHtml(c, etiq(c.code))).join('')}</ul>`
      : r.nonLus?.length ? `<div class="carte vide-carte"><p>Aucun défaut trouvé, mais pas lu : ${esc(r.nonLus.join(', '))}.</p></div>`
      : '<div class="carte vide-carte"><p>Aucun défaut moteur, ni mémorisé, ni en attente, ni permanent.</p></div>'}</section>`);

  const rh = ratesHtml(r);
  if (rh) parts.push(rh);

  if (r.calculateurs){
    const avec = r.calculateurs.filter(k => k.codes.length), sans = r.calculateurs.filter(k => k.lisible && !k.codes.length), muets = r.calculateurs.filter(k => !k.lisible);
    for (const k of avec) parts.push(`<section class="bloc"><h2 class="titre-bloc">${esc(k.nom)} (${k.codes.length})</h2>
      <ul class="codes">${k.codes.map(d => codeHtml(d, etiq(k.id + ':' + d.code))).join('')}</ul></section>`);
    parts.push(`<section class="carte"><h2>Autres calculateurs</h2>
      ${sans.length ? `<p><b class="c0">Sans défaut :</b> ${esc(sans.map(k => k.nom).join(', '))}.</p>` : ''}
      ${muets.length ? `<p class="note">Présents mais défauts non lisibles : ${esc(muets.map(k => k.nom).join(', '))}.</p>` : ''}
      ${!r.calculateurs.length ? '<p class="note">Aucun autre calculateur n\'a répondu.</p>' : ''}
      <p class="note">${r.j1939 ? 'Tous les calculateurs qui ont répondu (norme poids lourds J1939).' : `Adresses connues pour ${esc(marque)}. Certains calculateurs, selon le modèle, peuvent manquer : « Chercher tous les calculateurs » les trouve un par un.`}</p></section>`);
  } else {
    parts.push(`<p class="note">Ta voiture n'utilise pas le réseau CAN (en général avant 2008) : seul le moteur est lisible.</p>`);
  }

  parts.push(`<section class="carte"><div class="titre-ligne"><h2>Contrôle technique</h2><span class="pastille-n n${r.ct.n}">${esc(r.ct.titre)}</span></div>
    <ul class="points">${r.ct.points.map(p => `<li>${esc(p)}</li>`).join('')}</ul>
    <p class="note">Côté électronique seulement : freins, pneus, éclairage et carrosserie sont contrôlés à part.</p></section>`);

  if (r.figee){
    parts.push(`<section class="carte"><h2>Au moment de la panne</h2>
      <p class="note">Ce que la voiture a enregistré quand le défaut <span class="mono">${esc(r.figee.code)}</span> est apparu.</p>
      <ul class="liste">${r.figee.valeurs.map(x => `<li><span>${esc(x.nom)}</span><span class="v">${esc(nf(x.valeur, x.d) + ' ' + x.unite)}</span></li>`).join('')}</ul></section>`);
  }

  if (mons.length){
    parts.push(`<section class="carte"><h2>Tests antipollution</h2>
      <p class="note">${pasPrets.length ? `${pasPrets.length} sur ${mons.length} pas encore faits. C'est normal après un effacement ou une batterie débranchée : la voiture les refait en roulant.` : 'Tous les tests sont faits.'}</p>
      <ul class="liste">${mons.map(m => `<li><span>${esc(m.nom)}</span><span class="v ${m.pret ? 'pret' : 'pasPret'}">${m.pret ? 'Fait' : 'Pas encore'}</span></li>`).join('')}</ul></section>`);
  }

  const C = r.compteurs || {}, lignes = [];
  if (C[0x31]) lignes.push(['Distance depuis l\'effacement des codes', nf(C[0x31].valeur) + ' km']);
  if (C[0x30]) lignes.push(['Démarrages à froid depuis l\'effacement', nf(C[0x30].valeur)]);
  if (C[0x4E]) lignes.push(['Temps de marche depuis l\'effacement', duree(C[0x4E].valeur)]);
  if (C[0x21] && r.etat?.voyant) lignes.push(['Distance parcourue voyant allumé', nf(C[0x21].valeur) + ' km']);
  if (C[0x4D] && r.etat?.voyant) lignes.push(['Temps de marche voyant allumé', duree(C[0x4D].valeur)]);
  if (C[0x05]) lignes.push(['Température du moteur', nf(C[0x05].valeur) + ' °C']);
  if (C[0xA6]) lignes.push(['Kilométrage', nf(C[0xA6].valeur) + ' km']);
  if (C[0x5B]) lignes.push(['Batterie hybride : durée de vie restante', nf(C[0x5B].valeur) + ' %']);
  if (r.santeBatterie != null) lignes.push(['Batterie de traction : état de santé', nf(r.santeBatterie, 1) + ' %']);
  if (C[0x85]) lignes.push(['Niveau d\'AdBlue', nf(C[0x85].valeur) + ' %']);
  if (r.j1939) for (const x of Object.values(C)) lignes.push([x.nom, nf(x.valeur) + ' ' + x.unite]);
  if (lignes.length) parts.push(`<section class="carte"><h2>Compteurs</h2><ul class="liste">${lignes.map(([k, v]) => `<li><span>${esc(k)}</span><span class="v">${esc(v)}</span></li>`).join('')}</ul></section>`);

  const effacable = !r.j1939 && (r.codes.length || r.etat?.voyant || (r.calculateurs || []).some(k => k.codes.length));
  parts.push(`<div class="actions${appliIphone() ? '' : ' trois'}">
    <button class="bouton" type="button" data-action="partager"><svg><use href="#i-partage"/></svg>Partager</button>
    ${appliIphone() ? '' : '<button class="bouton" type="button" data-action="pdf"><svg><use href="#i-pdf"/></svg>PDF</button>'}
    <button class="bouton" type="button" data-action="effacer"${effacable ? '' : ' disabled'}><svg><use href="#i-gomme"/></svg>Effacer</button>
  </div>
  <button class="bouton discret large" type="button" data-action="relancer"><svg><use href="#i-diag"/></svg>Refaire le diagnostic</button>`);
  $('rapport').innerHTML = `<div class="rapport">${parts.join('')}</div>`;
}

// contrôle avant achat : verdict, indices trouvés, chiffres lus, VIN de chaque calculateur, vérifications à faire soi-même
function occasionHtml(r){
  const o = r.occasion;
  const ligne = ([k, v]) => `<li><span>${esc(k)}</span><span class="v${/^[A-HJ-NPR-Z0-9]{17}$/.test(v) ? ' mono' : ''}">${esc(v)}</span></li>`;
  return `<div class="verdict n${o.n}"><p class="surtitre">Contrôle avant achat</p><div class="niveau">${esc(o.titre)}</div><p>${esc(o.texte)}</p>
      <p class="meta">${esc(r.infos.marque || 'Voiture')}${r.demo ? ' (démo)' : ''} · ${esc(dateCourte(r.date))}</p></div>
    <section class="carte"><h2>Ce que la voiture révèle</h2>
      <ul class="signes">${o.points.map(p => `<li class="${p.n == null ? 'info' : 's' + p.n}"><b>${esc(p.titre)}</b><span>${esc(p.texte)}</span></li>`).join('')}</ul>
      ${o.lignes.length ? `<ul class="liste">${o.lignes.map(ligne).join('')}</ul>` : ''}
      ${o.vins.length > 1 ? `<details><summary>VIN de chaque calculateur (${o.vins.length})</summary><ul class="liste">${o.vins.map(ligne).join('')}</ul></details>` : ''}
      <div class="a-faire"><h3>À vérifier toi-même</h3><ul class="points">${o.conseils.map(c => `<li>${esc(c)}</li>`).join('')}</ul></div>
      <p class="note">Ce sont des indices, pas des preuves : un vendeur honnête aura une explication et une facture.</p></section>
    <h2 class="titre-bloc">Diagnostic complet</h2>`;
}

const listeFr = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' et ' + l.at(-1);
// compteurs de ratés d'allumage par cylindre : affichés s'il y en a, ou si un code de ratés est présent
function ratesHtml(r){
  if (!r.rates) return '';
  const codeRates = r.codes.some(c => /^P03\d\d$/.test(c.code));
  const max = Math.max(0, ...r.rates.map(c => Math.max(c.trajet || 0, c.moyenne || 0)));
  const bouton = `<button class="bouton large${S.ratesLive ? '' : ' discret'}" type="button" data-action="rates-direct" aria-pressed="${!!S.ratesLive}">${S.ratesLive ? 'Arrêter le suivi' : 'Suivre en direct, moteur tournant'}</button>`;
  if (!max && !codeRates && !S.ratesLive) return `<section class="carte" id="ratesCarte"><h2>Ratés d'allumage par cylindre</h2>
    <p class="note">Aucun raté compté. Le moteur tremble ? Suis les compteurs en direct pour trouver le cylindre en cause.</p>${bouton}</section>`;
  const pire = r.rates.reduce((a, c) => (c.trajet || 0) + (c.moyenne || 0) > (a.trajet || 0) + (a.moyenne || 0) ? c : a);
  return `<section class="carte" id="ratesCarte"><h2>Ratés d'allumage par cylindre${S.ratesLive ? ' <span class="direct-pastille">En direct</span>' : ''}</h2>
    <p class="note">${S.ratesLive ? 'Moteur tournant : le compteur « ce trajet » monte quand un cylindre rate. ' : ''}${max ? `Le cylindre ${pire.n} rate le plus. ` : 'Aucun raté compté sur les derniers trajets : le défaut est peut-être ancien. '}Sur certaines voitures, les cylindres sont numérotés dans l'ordre d'allumage.</p>
    <ul class="rates">${r.rates.map(c => {
      const t = c.trajet || 0, m = c.moyenne || 0, l = max ? Math.max(t, m) / max * 100 : 0;
      return `<li><span>Cylindre ${c.n}</span><span class="jauge"><span style="width:${l.toFixed(0)}%"${l ? '' : ' hidden'}></span></span>
        <span class="v">${c.trajet != null ? `${nf(t)} ce trajet` : ''}${c.trajet != null && c.moyenne != null ? ' · ' : ''}${c.moyenne != null ? `${nf(m)} en moyenne` : ''}</span></li>`;
    }).join('')}</ul>${bouton}</section>`;
}

// suivi des ratés en direct : relit les compteurs (service 06) toutes les 1,5 s
async function basculerRates(){
  if (S.ratesLive){ await arreterDirect(); return; }
  if (S.occupe || !S.v || !S.rapport?.rates) return;
  await arreterDirect();
  S.ratesLive = true;
  const v = S.v, r = S.rapport;
  const maj = () => { const el = $('ratesCarte'); if (el) el.outerHTML = ratesHtml(r); };
  maj();
  S.boucleRates = (async () => {
    while (S.ratesLive && S.v === v){
      if (!document.hidden){ const l = await v.ratesCylindres(); if (l && S.ratesLive){ r.rates = l; maj(); } }
      await pause(1500);
    }
  })();
}

const duree = min => min >= 60 ? `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `${min} min`;

function codeHtml(c, marque = ''){
  const f = c.fiche, actif = actifCode(c), g = GRAVITES[c.g];
  return `<li class="code ${actif ? g.classe : 'g0'}"><button type="button" aria-expanded="false">
      <span class="liseret"></span>
      <span><span class="haut"><span class="num">${esc(c.code)}</span>${actif ? `<span class="etiq grav">${esc(g.nom)}</span>` : ''}${c.statuts.map(s => `<span class="etiq">${STATUTS[s].nom}</span>`).join('')}${marque ? `<span class="etiq neuf">${marque}</span>` : ''}</span>
      <span class="titre">${esc(f.titre)}${c.type ? ` <span class="type">· ${esc(c.type)}</span>` : ''}</span></span>
      <svg><use href="#i-chevron"/></svg></button>
    <div class="detail" hidden>
      <p>${esc(f.explication)}</p>
      ${f.en && f.connu ? `<p class="en">Norme : ${esc(f.en)}</p>` : ''}
      ${f.causes.length ? `<div><h3>Causes probables</h3><ul>${f.causes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      <div class="conseil"><h3>Que faire</h3><p>${esc(c.conseil)}</p></div>
      <p class="note">${esc(f.domaine)} · ${c.statuts.map(s => STATUTS[s].aide).join(' ')}</p>
      ${f.connu ? '' : `<a class="lien-ext" href="${esc(lienRecherche(c.code, S.rapport?.infos.marque || S.infos?.marque))}" target="_blank" rel="noopener noreferrer">Chercher ${esc(c.code)} sur internet</a>`}
    </div></li>`;
}

function texteRapport(r){
  const i = r.infos, L = [];
  const ligneCode = c => `• ${c.code} – ${c.fiche.titre}${c.type ? ' (' + c.type + ')' : ''} [${c.statuts.map(s => STATUTS[s].nom.toLowerCase()).join(', ')} ; ${GRAVITES[c.g].nom.toLowerCase()}]`;
  const o = r.occasion;
  if (o){
    L.push(`Contrôle avant achat – ${dateLongue(r.date)}${r.demo ? ' (démo)' : ''}`, `Verdict : ${o.titre}. ${o.texte}`, '');
    for (const p of o.points) L.push(`• ${p.titre} : ${p.texte}`);
    if (o.lignes.length) L.push('', ...o.lignes.map(([k, v]) => `${k} : ${v}`));
    if (o.vins.length > 1) L.push('', 'VIN de chaque calculateur :', ...o.vins.map(([k, v]) => `  ${k} : ${v}`));
    L.push('', '----', '');
  }
  L.push(`Diagnostic Voyant – ${dateLongue(r.date)}${r.demo ? ' (démo)' : ''}`);
  L.push(`Voiture : ${i.marque || 'non identifiée'}${i.pays ? ' (' + i.pays + ')' : ''}${i.vin ? ' · VIN ' + i.vin : ''}`);
  if (r.tension) L.push(`Batterie : ${fmtV(r.tension)}`);
  if (r.etat) L.push(`Voyant moteur : ${r.etat.voyant ? 'allumé' : 'éteint'}`);
  L.push(`Verdict : ${r.verdict.titre}. ${r.verdict.texte}`, '');
  L.push('Moteur et antipollution :');
  if (r.codes.length) for (const c of r.codes){ L.push(ligneCode(c)); L.push('  ' + c.conseil); }
  else L.push(r.nonLus?.length ? 'Aucun défaut trouvé, mais pas lu : ' + r.nonLus.join(', ') + '.' : 'Aucun défaut.');
  for (const k of r.calculateurs || []) if (k.codes.length){
    L.push('', k.nom + ' :');
    for (const d of k.codes){ L.push(ligneCode(d)); L.push('  ' + d.conseil); }
  }
  const sans = (r.calculateurs || []).filter(k => k.lisible && !k.codes.length);
  if (sans.length) L.push('', 'Sans défaut : ' + sans.map(k => k.nom).join(', '));
  if (r.evolution?.revenus.length) L.push('', 'Revenus après effacement : ' + r.evolution.revenus.map(affCle).join(', '));
  L.push('', `Contrôle technique : ${r.ct.titre}. ` + r.ct.points.join(' '));
  if (r.figee) L.push('', `Au moment de la panne (${r.figee.code}) : ` + r.figee.valeurs.map(x => `${x.nom.toLowerCase()} ${nf(x.valeur, x.d)} ${x.unite}`).join(', '));
  if (r.compteurs?.[0x31]) L.push(`Distance depuis l'effacement des codes : ${nf(r.compteurs[0x31].valeur)} km`);
  if (r.compteurs?.[0xA6]) L.push(`Kilométrage : ${nf(r.compteurs[0xA6].valeur)} km`);
  if (r.j1939) for (const x of Object.values(r.compteurs || {})) L.push(`${x.nom} : ${nf(x.valeur)} ${x.unite}`);
  if (r.rates?.some(c => c.trajet || c.moyenne)) L.push('Ratés par cylindre (ce trajet / moyenne) : ' + r.rates.map(c => `n° ${c.n} ${c.trajet ?? '–'}/${c.moyenne ?? '–'}`).join(', '));
  L.push('', 'Lu avec Voyant.');
  return L.join('\n');
}

async function partager(){
  const r = S.rapport; if (!r) return;
  const texte = texteRapport(r);
  try {
    if (navigator.share){ await navigator.share({ title: r.occasion ? 'Contrôle avant achat' : 'Diagnostic de ma voiture', text: texte }); return; }
  } catch (e){ if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(texte); toast('Rapport copié : colle-le dans un message.'); }
  catch {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([texte], { type: 'text/plain' })), download: 'diagnostic-voyant.txt' });
    a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
}

// PDF : la fenêtre d'impression du navigateur propose « Enregistrer en PDF » ; le rapport est mis en page pour le papier
let titreAvant = '', detailsFermes = [];
window.addEventListener('beforeprint', () => {
  if (!S.rapport || document.body.classList.contains('impression-garage')) return;
  titreAvant = document.title;
  document.title = 'Diagnostic ' + (S.rapport.infos.marque || 'voiture') + ' ' + new Date(S.rapport.date).toLocaleDateString('fr-FR').replaceAll('/', '-');
  detailsFermes = [...document.querySelectorAll('#rapport .detail[hidden]')];
  detailsFermes.forEach(d => { d.hidden = false; });
  document.body.classList.add('impression');
});
window.addEventListener('afterprint', () => {
  if (document.body.classList.contains('impression-garage')){
    document.body.classList.remove('impression-garage'); $('impression').innerHTML = '';
    if (titreAvant) document.title = titreAvant;
    return;
  }
  if (titreAvant) document.title = titreAvant;
  detailsFermes.forEach(d => { d.hidden = true; }); detailsFermes = [];
  document.body.classList.remove('impression');
});

async function effacer(){
  if (S.occupe || !S.v || !S.rapport) return;
  const autres = (S.rapport.calculateurs || []).filter(k => k.lisible && k.codes.length);
  const ok = await feuille({
    titre: 'Effacer les défauts ?',
    corps: `<p>${esc(listeFr(['Moteur', ...autres.map(k => k.nom)]))}.</p>
      <ul>
      <li>Effacer ne répare rien : si la panne est toujours là, le défaut reviendra (Voyant te le signalera).</li>
      <li>Les tests antipollution repartent à zéro : roule une centaine de kilomètres avant un contrôle technique.</li>
      <li>Ce que la voiture avait enregistré au moment de la panne sera perdu : partage d'abord le rapport si tu veux le garder.</li></ul>
      <p class="avert">Contact mis, moteur coupé.</p>`,
    boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Effacer', valeur: true, classe: 'danger' }],
  });
  if (!ok) return;
  await arreterDirect();
  S.occupe = true; etat('Effacement…', 'travail');
  try {
    if (!S.demo){ const rpm = await S.v.valeur(0x0C); if (rpm && rpm.valeur > 300) throw new Error('Coupe le moteur (en laissant le contact mis), puis recommence.'); }
    if (!await S.v.effacer()) throw new Error('La voiture a refusé l\'effacement. Contact mis, moteur coupé ?');
    const n = autres.length ? await effacerCalculateurs(S.v, autres) : 0;
    const h = historique();
    h.unshift({ type: 'effacement', voiture: S.voitureId, date: Date.now(), vin: S.infos.vin, marque: S.infos.marque, demo: S.demo, actifs: S.rapport.actifs.map(a => a.cle) });
    stocker('voyant:historique', h.slice(0, 60));
    journal(`# Défauts effacés (moteur${autres.length ? ` + ${n}/${autres.length} calculateurs` : ''})`);
    toast(autres.length && n < autres.length ? `Moteur effacé, ${autres.length - n} calculateur(s) ont refusé. Nouveau diagnostic…` : 'Défauts effacés. Nouveau diagnostic…');
  } catch (e){
    toast(e.message, true);
    S.occupe = false; etatConnecte();
    return;
  }
  S.occupe = false;
  await pause(1000);
  await lancer();
}

// ---------- historique ----------
function historique(){ try { return JSON.parse(localStorage.getItem('voyant:historique')) || []; } catch { return []; } }
function enregistrerHistorique(r){
  const h = historique();
  h.unshift({ type: 'diagnostic', voiture: S.voitureId, date: r.date, vin: r.infos.vin, marque: r.infos.marque, demo: r.demo, n: r.verdict.n, titre: r.verdict.titre,
    codes: [...r.codes.map(c => c.code), ...(r.calculateurs || []).flatMap(k => k.codes.map(d => d.code))], actifs: r.actifs.map(a => a.cle),
    ...(r.occasion ? { occasion: r.occasion.titre } : {}), ...(r.nonLus?.length ? { incomplet: true } : {}) });
  stocker('voyant:historique', h.slice(0, 60));
}
function afficherHistorique(){
  const h = historique().filter(x => !S.rapport || x.date !== S.rapport.date).slice(0, 12);
  $('historique').hidden = !h.length;
  $('histListe').innerHTML = h.map(x => x.type === 'effacement'
    ? `<li class="eff"><div class="ligne1"><span>${esc(dateCourte(x.date))}</span><span>${esc(x.marque || 'Voiture')}${x.demo ? ' (démo)' : ''}</span></div><span>Défauts effacés</span></li>`
    : `<li><div class="ligne1"><span>${esc(dateCourte(x.date))}</span><span>${esc(x.marque || 'Voiture')}${x.demo ? ' (démo)' : ''}${x.occasion ? ' · avant achat' : ''}</span></div>
      <span class="pastille c${x.n}">${esc(x.titre)}</span>
      <span class="codesH">${x.codes.length ? esc(x.codes.join(' · ')) : 'Aucun défaut'}</span></li>`).join('');
}

// ---------- test batterie et alternateur ----------
async function testBatterie(){
  if (S.occupe || !S.v) return;
  await arreterDirect();
  S.occupe = true; S.testBatterie = true; afficherDiag();
  etat('Test batterie…', 'travail');
  const v = S.v, demo = S.demo ? S.t : null, coupures = S.coupures || 0;
  let phase = 'repos';
  const coupe = () => (S.coupures || 0) !== coupures || S.v !== v;
  const etapeEl = $('batEtape'), mesures = $('batMesures');
  $('batVerdict').innerHTML = ''; mesures.innerHTML = ''; $('btnBatterie').hidden = true; $('batIntro').hidden = true;
  const lignes = [];
  const montrer = () => { mesures.innerHTML = lignes.map(([k, val, cl]) => `<li><span>${esc(k)}</span><span class="v ${cl || ''}">${esc(val)}</span></li>`).join(''); };
  const dire = t => { etapeEl.innerHTML = t; };
  const mediane = async (n = 6) => {
    const l = [];
    for (let i = 0; i < n; i++){ const t = await v.tension(); if (coupe()) throw new Error('coupure'); if (t) l.push(t); await pause(150); }
    l.sort((a, b) => a - b);
    return l.length ? l[l.length >> 1] : null;
  };
  const regime = async () => (await v.valeur(0x0C))?.valeur;
  try {
    // 1. moteur coupé, contact mis
    dire('<b>1/4</b> Coupe le moteur et laisse le contact mis (voyants allumés au tableau de bord).');
    if (demo) setTimeout(() => demo.simuler('arret'), 1500);
    const limite = Date.now() + 60000;
    for (;;){
      const rpm = await regime();
      if (rpm == null || rpm < 100) break;
      if (Date.now() > limite) throw new Error('Le moteur tourne toujours : coupe-le en laissant le contact, puis relance le test.');
      await pause(700);
    }
    dire('<b>1/4</b> Mesure moteur coupé…');
    await pause(1500);
    const repos = await mediane();
    if (!repos) throw new Error('Le boîtier ne donne pas la tension de la batterie.');
    const k = k24(repos); // circuit 24 V : deux batteries de 12 V, seuils doublés
    if (k > 1) lignes.push(['Circuit électrique', '24 V']);
    lignes.push(['Moteur coupé', fmtV(repos), repos / k >= 12.3 ? 'pret' : 'pasPret']); montrer();

    // 2. démarrage : on guette le creux de tension
    dire('<b>2/4</b> <span class="fort">Démarre le moteur maintenant.</span>');
    phase = 'demarrage';
    if (demo) setTimeout(() => demo.simuler('demarrage'), 1200);
    let mini = repos, chute = false, tourne = false;
    const fin = Date.now() + 30000;
    while (Date.now() < fin){
      const t = await v.tension();
      if (coupe()) throw new Error('coupure');
      if (t == null){ await pause(150); continue; }
      if (t < mini) mini = t;
      if (t < repos - 0.4 * k) chute = true;
      if (t > 13.0 * k || (chute && t > repos + 0.2 * k)){ tourne = true; break; }
    }
    if (!tourne && !chute) throw new Error('Je n\'ai pas vu de démarrage. Relance le test et démarre quand c\'est demandé.');
    lignes.push(['Pendant le démarrage (plus bas)', chute ? fmtV(mini) : 'non mesuré', chute ? (mini / k >= 10 ? 'pret' : 'pasPret') : '']); montrer();

    // 3. moteur au ralenti
    dire('<b>3/4</b> Laisse tourner au ralenti…');
    phase = 'ralenti';
    await pause(4000);
    const charge = await mediane();
    lignes.push(['Moteur au ralenti', fmtV(charge), charge / k >= 13.4 && charge / k <= 14.9 ? 'pret' : 'pasPret']); montrer();

    // 4. avec des consommateurs
    dire('<b>4/4</b> Allume les phares, la ventilation à fond et la lunette arrière dégivrante.');
    if (demo) setTimeout(() => demo.simuler('conso'), 1500);
    await pause(7000);
    dire('<b>4/4</b> Mesure avec les consommateurs…');
    const conso = await mediane();
    lignes.push(['Phares et ventilation allumés', fmtV(conso), conso / k >= 13.2 && conso / k <= 14.9 ? 'pret' : 'pasPret']); montrer();
    dire('Test terminé : tu peux éteindre les phares et la ventilation.');
    $('batVerdict').innerHTML = verdictBatterie(repos / k, chute ? mini / k : null, charge / k, conso / k);
    journal(`# Test batterie : repos ${repos}, démarrage ${chute ? mini : '?'}, ralenti ${charge}, conso ${conso}`);
  } catch (e){
    const m = e.message !== 'coupure' ? e.message : phase === 'demarrage'
      ? 'Le boîtier s\'est coupé pendant le démarrage : la tension est descendue trop bas pour lui. Certains boîtiers Bluetooth font ça, mais c\'est souvent le signe d\'une batterie faible. Fais-la tester chez un garagiste (c\'est gratuit dans la plupart des centres auto).'
      : 'La liaison avec le boîtier a été coupée : test arrêté. Reconnecte-le, puis relance le test.';
    dire(esc(m));
    journal('! ' + m);
    if (e.message === 'coupure' && lignes.length) montrer();
  } finally {
    S.testBatterie = false;
    if (S.v === v && !coupe()){ await v.retablir().catch(() => {}); S.occupe = false; }
    else if (S.v === v) S.occupe = false; // reconnecté tout seul : la connexion est déjà prête
    $('btnBatterie').hidden = false; $('btnBatterie').lastChild.textContent = 'Refaire le test';
    etatConnecte(); afficherDiag();
  }
}

function verdictBatterie(repos, mini, charge, conso){
  let n = 0; const p = [];
  const plus = x => { n = Math.max(n, x); };
  if (repos < 12.0){ plus(2); p.push('Batterie très déchargée : recharge-la, puis refais le test. Si elle ne garde pas la charge, elle est à remplacer.'); }
  else if (repos < 12.3){ plus(1); p.push('Batterie un peu faible au repos : roule au moins 30 minutes ou recharge-la.'); }
  if (mini == null) p.push('Le creux du démarrage n\'a pas pu être mesuré : démarrage trop rapide pour le boîtier.');
  else if (mini < 9.6){ plus(2); p.push('La tension tombe trop bas au démarrage : batterie fatiguée, à remplacer avant qu\'elle te lâche (surtout l\'hiver).'); }
  else if (mini < 10.0){ plus(1); p.push('Démarrage un peu juste : la batterie vieillit, à surveiller.'); }
  const alt = Math.max(charge || 0, conso || 0);
  if (alt > 15.0){ plus(2); p.push('Tension de charge trop haute : le régulateur de l\'alternateur est à vérifier, il peut abîmer la batterie et l\'électronique.'); }
  else if (alt < 13.0){ plus(2); p.push('L\'alternateur ne charge pas assez : fais vérifier l\'alternateur et la courroie d\'accessoires.'); }
  else if (alt < 13.4){ plus(1); p.push('Charge un peu faible. Sur les voitures récentes, l\'alternateur charge moins quand la batterie est pleine : c\'est souvent normal.'); }
  const titre = n === 0 ? 'Batterie et alternateur en forme' : n === 1 ? 'À surveiller' : 'À faire vérifier';
  if (!n) p.unshift('La batterie tient bien le démarrage et l\'alternateur la recharge correctement.');
  return `<div class="verdict n${n}"><div class="niveau">${titre}</div>${p.map(x => `<p>${esc(x)}</p>`).join('')}</div>`;
}

// ---------- valeurs en direct ----------
// Une courbe par valeur suivie (3 au plus, touchées dans la liste), chacune avec sa propre échelle. Les valeurs suivies
// sont lues à chaque tour, les autres un tour sur six. Enregistrement : chaque tour est gardé (aussi sur le téléphone,
// toutes les 10 s), puis partagé en fichier CSV. Après une coupure Bluetooth suivie d'une reconnexion, tout reprend seul.
const ORDRE = [0x0C, 0x0D, 0x05, 0x5C, 0x42, 0x5B, 0x04, 0x11, 0x49, 0x0B, 0x10, 0x0F, 0x46, 0x06, 0x07, 0x08, 0x09, 0x0E, 0x23, 0x2C, 0x2F, 0x52,
  0x5E, 0x3C, 0x78, 0x85, 0x33, 0xA6, 0x1F];
const heureCourte = t => new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
const dureeS = sec => sec < 60 ? `${Math.round(sec)} s` : sec < 3600 ? `${Math.floor(sec / 60)} min ${String(Math.round(sec % 60)).padStart(2, '0')} s` : `${Math.floor(sec / 3600)} h ${String(Math.floor(sec % 3600 / 60)).padStart(2, '0')}`;

async function basculerDirect(){
  if (S.direct) return arreterDirect();
  if (S.occupe || !S.v) return;
  const pids = ORDRE.filter(p => S.v.pids.has(p));
  if (!pids.length){ toast('La voiture ne donne pas de valeurs en direct.', true); return; }
  S.direct = true; S.pidsDirect = pids; S.tours = []; S.dernieres = {};
  $('btnDirect').textContent = 'Arrêter'; $('btnDirect').setAttribute('aria-pressed', 'true');
  $('valeurs').innerHTML = pids.map(p => `<button type="button" class="val" data-pid="${p}" aria-pressed="${S.suivis.has(p)}">
    <span class="n">${esc(PIDS[p].nom)}</span><span class="v" id="v${p}">…</span></button>`).join('');
  rendreEnreg(); majCourbes(true);
  const v = S.v, jeton = S.jetonDirect = {};
  const tourne = () => S.direct && S.v === v && S.jetonDirect === jeton;
  S.boucle = (async () => {
    let n = 0, sauve = Date.now();
    while (tourne()){
      if (document.hidden){ await pause(500); continue; }
      const suivis = pids.filter(p => S.suivis.has(p));
      const liste = suivis.length && n % 6 ? suivis : pids;
      const t = Date.now(), lus = [];
      for (const p of liste){
        if (!tourne()) break;
        const x = await v.valeur(p);
        majValeur(p, x);
        if (x) lus.push(x);
      }
      n++;
      if (!tourne()) break;
      noterTour(t, lus);
      if (S.enreg?.actif && Date.now() - sauve > 10000){ sauverEnreg(); sauve = Date.now(); }
      const reste = 350 - (Date.now() - t);
      if (reste > 0) await pause(reste);
    }
  })().catch(e => journal('! Valeurs en direct : ' + e.message));
}
function majValeur(p, x){
  const dd = $('v' + p);
  if (x) S.dernieres[p] = x;
  if (!dd) return;
  if (x){ dd.textContent = nfd(x.valeur, x.d) + (x.unite ? ' ' + x.unite : ''); dd.classList.toggle('hors', !!x.hors); }
  else dd.textContent = '–';
}
function noterTour(t, lus){
  if (!lus.length) return;
  const vals = {}; for (const x of lus) vals[x.pid] = x.valeur;
  S.tours.push({ t, v: vals });
  while (S.tours.length && S.tours[0].t < t - FENETRE - 5000) S.tours.shift();
  if (S.enreg?.actif && !S.enreg.ajouter(t, lus)){
    sauverEnreg(); rendreEnreg();
    toast('Enregistrement plein : il s\'arrête. Partage le fichier.');
  }
  rendreEnregStatut(); majCourbes();
}
async function arreterDirect(){
  if (S.ratesLive){ S.ratesLive = false; await S.boucleRates; S.boucleRates = null; const el = $('ratesCarte'); if (el && S.rapport) el.outerHTML = ratesHtml(S.rapport); }
  S.direct = false; S.jetonDirect = null;
  if (S.boucle){ await S.boucle; S.boucle = null; }
  if (S.enreg?.actif){ S.enreg.arreter(); sauverEnreg(); journal('# Enregistrement des valeurs : arrêté'); }
  $('btnDirect').textContent = 'Démarrer'; $('btnDirect').setAttribute('aria-pressed', 'false');
  rendreEnreg(); majCourbes(true);
}

// ----- courbes -----
let rafCourbes = 0;
function majCourbes(tout = false){
  if (tout){ cancelAnimationFrame(rafCourbes); rafCourbes = 0; dessinerCourbes(); return; }
  if (!rafCourbes) rafCourbes = requestAnimationFrame(() => { rafCourbes = 0; dessinerCourbes(); });
}
// l'enregistrement s'affiche quand il est en cours, ou quand les valeurs en direct sont arrêtées ; sinon les 2 dernières minutes
const enregAffiche = () => S.enreg && (S.enreg.actif || !S.direct) ? S.enreg : null;
function dessinerCourbes(){
  const zone = $('courbes'), e = enregAffiche(), maintenant = Date.now();
  const pids = [...S.suivis].filter(p => e ? e.cols.includes(p) : S.direct && S.pidsDirect?.includes(p));
  for (const f of [...zone.children]) if (!pids.includes(+f.dataset.pid)) f.remove();
  zone.hidden = !pids.length;
  const t1 = e ? (e.actif ? maintenant : e.fin) : maintenant, t0 = e ? e.debut : maintenant - FENETRE;
  for (const p of pids){
    let fig = zone.querySelector(`figure[data-pid="${p}"]`);
    if (!fig){
      fig = document.createElement('figure'); fig.className = 'courbe'; fig.dataset.pid = p;
      fig.innerHTML = '<figcaption><span class="nom"></span><span class="lecture"></span></figcaption><div class="trace"></div><div class="axe-t"><span></span><span></span></div>';
      brancherCurseur(fig);
    }
    zone.append(fig); // dans l'ordre du choix
    if (fig.dataset.lit) continue; // la personne lit un point : la courbe ne bouge pas sous son doigt
    const info = PIDS[p], nm = e?.noms[p];
    const pts = e ? e.points(p) : S.tours.filter(x => x.v[p] != null).map(x => [x.t, x.v[p]]);
    const nom = nm?.[0] || info?.nom || 'Valeur', unite = nm?.[1] ?? info?.u ?? '', d = nm?.[2] ?? info?.d ?? 0;
    fig.querySelector('.nom').textContent = nom;
    fig.courbe = tracer(pts, { largeur: fig.clientWidth || 320, t0, t1, repere: info?.repere, d, nom, unite });
    fig.courbe.meta = { unite, d, enr: !!e, t1 };
    fig.querySelector('.trace').innerHTML = fig.courbe.html || '<p class="note attente">En attente des premières mesures…</p>';
    lecture(fig, pts.at(-1));
    const [a, b] = fig.querySelectorAll('.axe-t span');
    a.textContent = e ? heureCourte(t0) : 'il y a 2 min';
    b.textContent = e && !e.actif ? heureCourte(t1) : 'maintenant';
  }
}
function lecture(fig, p, quand = ''){
  const m = fig.courbe?.meta, el = fig.querySelector('.lecture');
  if (!p || !m){ el.textContent = '–'; return; }
  el.innerHTML = `<b>${esc(nfd(p[1], m.d))}</b>${m.unite ? ' ' + esc(m.unite) : ''}${quand ? `<span class="quand">${esc(quand)}</span>` : ''}`;
}
// le doigt (ou la souris) sur une courbe : trait vertical sur la mesure la plus proche, valeur et heure en haut
function brancherCurseur(fig){
  const zone = fig.querySelector('.trace');
  let minuterie = 0;
  const montrer = ev => {
    const c = fig.courbe, svg = zone.querySelector('svg');
    if (!c?.pts.length || !svg) return;
    clearTimeout(minuterie);
    const xp = ev.clientX - svg.getBoundingClientRect().left;
    let pt = c.pts[0], ecart = Infinity;
    for (const q of c.pts){ const d = Math.abs(c.x(q[0]) - xp); if (d < ecart){ ecart = d; pt = q; } }
    const X = c.x(pt[0]).toFixed(1), Y = c.y(pt[1]).toFixed(1), ln = svg.querySelector('.curseur'), rond = svg.querySelector('.curseur-pt');
    ln.setAttribute('x1', X); ln.setAttribute('x2', X); ln.removeAttribute('hidden');
    rond.setAttribute('cx', X); rond.setAttribute('cy', Y); rond.removeAttribute('hidden');
    fig.dataset.lit = '1';
    lecture(fig, pt, c.meta.enr ? new Date(pt[0]).toLocaleTimeString('fr-FR') : `il y a ${Math.max(0, Math.round((c.meta.t1 - pt[0]) / 1000))} s`);
  };
  const lacher = (delai = 0) => { clearTimeout(minuterie); minuterie = setTimeout(() => { delete fig.dataset.lit; majCourbes(true); }, delai); };
  zone.addEventListener('pointerdown', montrer);
  zone.addEventListener('pointermove', ev => { if (ev.pointerType === 'mouse' || fig.dataset.lit) montrer(ev); });
  zone.addEventListener('pointerup', ev => lacher(ev.pointerType === 'mouse' ? 0 : 1500));
  zone.addEventListener('pointercancel', () => lacher());
  zone.addEventListener('pointerleave', ev => { if (ev.pointerType === 'mouse') lacher(); });
}
addEventListener('resize', () => { if (!$('courbes').hidden) majCourbes(); });

// ----- enregistrement -----
let memoirePleine = false;
function sauverEnreg(){
  try {
    if (S.enreg) localStorage.setItem(CLE_ENREG, JSON.stringify(S.enreg.versObjet())); else localStorage.removeItem(CLE_ENREG);
    memoirePleine = false;
  } catch {
    if (!memoirePleine) toast('Mémoire du téléphone pleine : l\'enregistrement est gardé tant que Voyant reste ouvert. Partage-le avant de fermer.', true);
    memoirePleine = true;
  }
}
addEventListener('pagehide', () => { if (S.enreg?.actif) sauverEnreg(); });
document.addEventListener('visibilitychange', () => { if (document.hidden && S.enreg?.actif) sauverEnreg(); });

function rendreEnreg(){
  const z = $('enreg'), e = S.enreg;
  z.hidden = !S.direct && !e;
  if (z.hidden){ z.innerHTML = ''; return; }
  if (e?.actif) z.innerHTML = `<div class="enreg-ligne"><span class="rec" aria-hidden="true"></span><span id="enregStatut" class="enreg-statut" role="status"></span>
      <button class="bouton petit" type="button" data-e="arreter">Arrêter</button></div>
    <p class="note">Laisse l'écran allumé et Voyant au premier plan : le téléphone n'enregistre pas en arrière-plan.</p>`;
  else if (e) z.innerHTML = `<div class="enreg-ligne"><span id="enregStatut" class="enreg-statut"></span></div>
    <div class="boutons${S.direct && e.voiture === S.voitureId ? '' : ' une'}"><button class="bouton principal" type="button" data-e="partager"><svg><use href="#i-partage"/></svg>Partager le fichier</button>
      ${S.direct && e.voiture === S.voitureId ? '<button class="bouton" type="button" data-e="reprendre"><span class="rec" aria-hidden="true"></span>Reprendre</button>' : ''}</div>
    <button class="lien" type="button" data-e="effacer">Effacer l'enregistrement</button>`;
  else z.innerHTML = `<button class="bouton large" type="button" data-e="demarrer"><span class="rec" aria-hidden="true"></span>Enregistrer</button>
    <p class="note">Pour attraper une panne qui arrive en roulant : chaque mesure est gardée, puis partagée en fichier pour Excel ou Numbers.</p>`;
  rendreEnregStatut();
}
function rendreEnregStatut(){
  const el = $('enregStatut'), e = S.enreg;
  if (!el || !e) return;
  el.innerHTML = e.actif ? `<b>Enregistrement en cours</b>${esc(dureeS(e.duree / 1000))} · ${esc(nf(e.nb))} mesures`
    : `<b>Enregistrement du ${esc(dateCourte(e.debut))}</b>${esc(dureeS(e.duree / 1000))} · ${esc(nf(e.nb))} mesures${e.marque ? ' · ' + esc(e.marque) : ''}`;
}
async function actionEnreg(a){
  const e = S.enreg;
  if (a === 'demarrer'){
    if (!S.direct) await basculerDirect();
    if (!S.direct) return;
    S.enreg = new Enregistrement({ voiture: S.voitureId, marque: S.infos?.marque || '', vin: S.infos?.vin || '' });
    journal('# Enregistrement des valeurs : début');
    sauverEnreg();
  }
  if (a === 'arreter' && e?.actif){ e.arreter(); sauverEnreg(); journal('# Enregistrement des valeurs : arrêté'); }
  if (a === 'reprendre' && e && S.direct){ e.reprendre(); journal('# Enregistrement des valeurs : repris'); }
  if (a === 'partager' && e){
    const nom = `voyant-valeurs-${new Date(e.debut - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16).replace(/[T:]/g, '-')}.csv`;
    await partagerFichier(e.csv(), nom, 'Valeurs Voyant', 'text/csv');
    return;
  }
  if (a === 'effacer' && e){
    const ok = await feuille({ titre: 'Effacer l\'enregistrement ?', corps: `<p>${esc(nf(e.nb))} mesures sur ${esc(dureeS(e.duree / 1000))} seront effacées de ce téléphone. Partage d'abord le fichier si tu veux le garder.</p>`,
      boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Effacer', valeur: true, classe: 'danger' }] });
    if (!ok) return;
    S.enreg = null; sauverEnreg();
  }
  rendreEnreg(); majCourbes(true);
}

// ---------- options ----------
function afficherOptions(){
  const co = !!S.v, marque = S.infos?.marque || '';
  const gamme = co && !S.v.j1939 ? optionsPour(marque) : null;
  $('optSansConnexion').hidden = co;
  $('optMarque').hidden = !co || !!gamme;
  $('optSsAutres').hidden = !co || !!gamme;
  if (co && !gamme) $('optSsAutres').innerHTML = ssAutresHtml(marque);
  $('optLire').hidden = !co || !gamme || !!S.options || S.occupe && !$('optProgression').hidden;
  $('optListe').hidden = !co || !S.options;
  if (co && !gamme) $('optMarque').innerHTML = carteMarque(marque);
  if (co && gamme) $('optVoiture').innerHTML = voitureHtml({ marque: S.infos.marque, vin: S.infos.vin }) + `<p class="note">Options connues : ${esc(gamme.modeles)}.</p>`;
  if (co && S.options) rendreOptions();
}

function carteMarque(marque){
  const dispo = MARQUES_OPTIONS.map(m => `<li><b>${esc(m.nom)}</b> : ${esc(m.modeles)}</li>`).join('');
  return `<h2>${marque ? `Pas encore d'options pour ${esc(marque)}` : 'Quelle est la marque de ta voiture ?'}</h2>
    <p>Chaque marque range ses réglages à sa façon, dans ses propres calculateurs. Une option n'est ajoutée qu'une fois sa recette vérifiée, pour ne rien abîmer.</p>
    <div><p class="note">Disponible aujourd'hui :</p><ul class="marques">${dispo}</ul></div>
    <p class="note">Le diagnostic, lui, marche sur toutes les marques.</p>
    <label class="bloc"><span class="note">${marque ? 'Ce n\'est pas la bonne marque ?' : 'Le numéro de série n\'a pas pu être lu. Choisis la marque :'}</span>
      <select id="choixMarque"><option value="">Choisir…</option>${MARQUES.map(m => `<option${m === marque ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select></label>`;
}

// Stop & Start des marques sans recette vérifiée : méthodes rapportées par les propriétaires, celle de la marque en premier
function ssAutresHtml(marque){
  const { lignes, trouve } = ssAutresPour(marque), [, nom, txt] = lignes[0];
  const reste = (trouve ? lignes.slice(1) : lignes).map(([, n, t]) => `<li><b>${esc(n)}</b> : ${esc(t)}</li>`).join('');
  return `<div class="carte compat"><h2>Stop &amp; Start${trouve ? ' : ' + esc(nom) : ' sur les autres marques'}</h2>
    ${trouve ? `<p>${esc(txt)}</p>` : ''}
    <p class="note">Méthodes rapportées par les propriétaires, avec d'autres outils. Voyant ne les fait pas lui-même : il n'a pas les définitions vérifiées de ces calculateurs, et un mauvais réglage peut faire des dégâts.</p>
    <details><summary>${trouve ? 'Les autres marques' : 'Voir les méthodes par marque'}</summary><ul>${reste}</ul></details></div>`;
}

async function lireOptions(){
  if (S.occupe || !S.v) return;
  const gamme = optionsPour(S.infos.marque);
  if (!gamme) return;
  await arreterDirect();
  S.occupe = true;
  $('optLire').hidden = true; $('optProgression').hidden = false; $('optBarre').style.width = '0';
  animOpt.demarrer();
  etat('Lecture des options…', 'travail');
  S.codage = new Codage(S.v, gamme, S.infos.vin, { demo: S.demo, journal });
  try {
    S.options = await S.codage.lireTout((nom, p) => { $('optEtape').textContent = nom + '…'; $('optBarre').style.width = Math.round(p * 100) + '%'; animOpt.zone(zonePour(nom)); });
  } catch (e){
    journal('! ' + e.message);
    toast(e.message, true);
    S.options = null;
  } finally {
    animOpt.arreter();
    S.occupe = false;
    $('optProgression').hidden = true;
    etatConnecte();
    afficherOptions();
  }
}

const GROUPES = ['Moteur', 'Confort', 'Sécurité', 'Compteur'];
function rendreOptions(){
  const opts = S.options, c = S.codage;
  if (!opts.length){
    $('optListe').innerHTML = `<div class="carte"><h2>Aucune option trouvée</h2>
      <p>Les options connues concernent : ${esc(c.gamme.modeles)}. Ta voiture n'a pas ces calculateurs, ou ils n'ont pas répondu.</p>
      <p class="note">Vérifie que le contact est mis, puis réessaie. Le journal technique (touche le bandeau en haut) indique ce que chaque calculateur a répondu.</p>
      <button class="bouton large" type="button" data-action="relire">Réessayer</button></div>`;
    return;
  }
  const parts = [];
  for (const g of GROUPES){
    const liste = opts.filter(o => o.groupe === g);
    if (!liste.length) continue;
    parts.push(`<section class="groupe"><h2 class="titre-bloc">${esc(g)}</h2><div class="opts">${liste.map(o => optionHtml(o, c)).join('')}</div></section>`);
  }
  const diff = opts.filter(o => c.origine(o) !== undefined && c.origine(o) !== c.valeurs[o.id]);
  if (diff.length) parts.push(`<button class="bouton large" type="button" data-action="origine"><svg><use href="#i-retour"/></svg>Tout remettre comme à l'origine (${diff.length})</button>`);
  parts.push(`<button class="bouton discret large" type="button" data-action="relire">Relire les options</button>`);
  $('optListe').innerHTML = parts.join('');
}

function optionHtml(o, c){
  const v = c.valeurs[o.id], orig = c.origine(o), id = 'lbl-' + o.id;
  const controle = o.choix.length === 2
    ? `<label class="inter"><input type="checkbox" role="switch" data-opt="${o.id}" aria-labelledby="${id}"${v === 1 ? ' checked' : ''}${S.occupe ? ' disabled' : ''}><span></span></label>`
    : '';
  const choix = o.choix.length > 2
    ? `<div class="choix" role="group" aria-labelledby="${id}">${o.choix.map((t, i) => `<button type="button" data-opt="${o.id}" data-v="${i}" aria-pressed="${v === i}"${S.occupe ? ' disabled' : ''}>${esc(t)}</button>`).join('')}</div>`
    : '';
  return `<div class="opt">
    <div class="nom" id="${id}">${esc(o.nom)}${o.choix.length === 2 ? ` <span class="etiq">${esc(o.choix[v])}</span>` : ''}</div>${controle}
    <p class="aide">${esc(o.aide)}</p>${choix}
    ${orig !== undefined && orig !== v ? `<p class="origine">D'origine : ${esc(o.choix[orig])}</p>` : ''}
    ${o.verifie ? '' : '<p class="attention">Version de calculateur non vérifiée : devrait marcher, sans garantie.</p>'}
  </div>`;
}

async function changerOption(o, v){
  if (S.occupe || S.codage.valeurs[o.id] === v) return;
  const ok = await feuille({
    titre: o.choix.length === 2 ? `${v ? 'Activer' : 'Désactiver'} « ${o.nom} » ?` : `${o.nom} : ${o.choix[v].toLowerCase()} ?`,
    corps: `<p>${esc(o.aide)}</p>
      <ul><li>Contact mis, moteur coupé.</li><li>Le réglage est enregistré dans le ${esc(o.calcNom.toLowerCase())}. Tu peux revenir en arrière à tout moment.</li></ul>
      ${o.verifie ? '' : '<p class="avert">Cette version de calculateur n\'est pas dans la liste vérifiée. Ça devrait marcher, sans garantie.</p>'}`,
    boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Confirmer', valeur: true, classe: 'principal' }],
  });
  if (!ok) return;
  S.occupe = true; rendreOptions(); etat('Enregistrement…', 'travail');
  try {
    await S.codage.changer(o, v);
    toast(`${o.nom} : ${o.choix[v].toLowerCase()}. ${o.apres}`);
  } catch (e){
    journal('! ' + e.message);
    toast(e.message, true);
  } finally {
    S.occupe = false; etatConnecte(); if (S.v) rendreOptions();
  }
}

async function toutRemettre(){
  const c = S.codage, diff = S.options.filter(o => c.origine(o) !== undefined && c.origine(o) !== c.valeurs[o.id]);
  if (!diff.length || S.occupe) return;
  const ok = await feuille({
    titre: 'Tout remettre comme à l\'origine ?',
    corps: `<ul>${diff.map(o => `<li>${esc(o.nom)} : ${esc(o.choix[c.origine(o)].toLowerCase())}</li>`).join('')}</ul><p class="avert">Contact mis, moteur coupé.</p>`,
    boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Remettre', valeur: true, classe: 'principal' }],
  });
  if (!ok) return;
  S.occupe = true; rendreOptions(); etat('Enregistrement…', 'travail');
  let n = 0, erreur = '';
  for (const o of diff){
    try { await S.codage.changer(o, c.origine(o)); n++; } catch (e){ erreur = e.message; journal('! ' + e.message); }
  }
  S.occupe = false; etatConnecte(); rendreOptions();
  if (n === diff.length) toast('Tout est remis comme à l\'origine. Coupe le contact 1 minute.');
  else toast(`${diff.length - n} réglage(s) non remis : ${erreur}`, true);
}

// ---------- contrôle avant achat d'occasion ----------
async function controleAchat(){
  if (S.occupe || !S.v) return;
  const ok = await feuille({ titre: 'Contrôle avant achat',
    corps: `<p>Voyant cherche ce qui trahit un problème caché : défauts effacés juste avant la visite, panne pas réparée, pièce venue d'une autre voiture, kilométrage qui ne colle pas.</p>
      <label class="champ">Kilométrage affiché au tableau de bord<input id="kmAffiche" type="text" inputmode="numeric" autocomplete="off" placeholder="par exemple 87 400"></label>
      <p class="note">Facultatif, mais c'est ce chiffre que Voyant compare à ce que la voiture a mémorisé. Lecture seule, 1 à 2 minutes, contact mis.</p>`,
    boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Contrôler', valeur: true, classe: 'principal' }] });
  if (!ok) return;
  lancer({ km: lireKm($('kmAffiche')?.value) });
}

// ---------- chercher un code, sans voiture ----------
const lienRecherche = (code, marque) => 'https://www.google.com/search?q=' + encodeURIComponent([code, marque, 'défaut'].filter(Boolean).join(' '));
function remplirMarquesCode(choix){
  const sel = $('codeMarque'), garde = choix ?? sel.value;
  const liste = [...new Set([...MARQUES.filter(m => m !== 'Autre'), ...(garde ? [garde] : [])])].sort((a, b) => a.localeCompare(b, 'fr'));
  sel.innerHTML = '<option value="">Toutes les marques</option>' + liste.map(m => `<option${m === garde ? ' selected' : ''}>${esc(m)}</option>`).join('');
}
// marque proposée : celle de la voiture connectée, sinon la dernière vue au garage
const marqueParDefaut = () => S.infos?.marque || voitures().filter(x => !x.demo).sort((a, b) => (b.vu || 0) - (a.vu || 0))[0]?.marque || '';
function ficheHtml(f, { panne = '', sansLettre = false, marque = '' } = {}){
  const g = GRAVITES[f.gravite] || GRAVITES[2];
  return `<article class="code ouvert ${f.connu ? g.classe : 'g0'} seule">
    <div class="tete"><span class="haut"><span class="num">${esc(f.code)}</span><span class="etiq grav">${f.connu ? esc(g.nom) : 'Sans fiche en français'}</span>${f.marque ? `<span class="etiq">${esc(marque)}</span>` : ''}</span>
      <span class="titre">${esc(f.titre)}${panne ? ` <span class="type">· ${esc(panne)}</span>` : ''}</span></div>
    <div class="detail">
      ${sansLettre ? '<p class="note">Code tapé sans sa lettre : c\'est en général un code moteur (P). Pour l\'ABS ou l\'ESP (C), la carrosserie (B) ou le réseau (U), tape aussi la lettre.</p>' : ''}
      <p>${esc(f.explication)}</p>
      ${f.en && f.connu ? `<p class="en">Norme : ${esc(f.en)}</p>` : ''}
      ${f.causes.length ? `<div><h3>Causes probables</h3><ul>${f.causes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
      <div class="conseil"><h3>Que faire</h3><p>${esc(f.conseil)}</p></div>
      <p class="note">${esc(f.domaine)}</p>
      <a class="bouton discret" href="${esc(lienRecherche(f.code, marque))}" target="_blank" rel="noopener noreferrer"><svg><use href="#i-loupe"/></svg>Chercher ${esc(f.code)} sur internet</a>
    </div></article>`;
}
function infoCodeHtml(code, titre, texte, marque){
  return `<article class="code ouvert g0 seule"><div class="tete"><span class="haut"><span class="num">${esc(code)}</span></span><span class="titre">${esc(titre)}</span></div>
    <div class="detail"><p>${esc(texte)}</p>
      <a class="bouton discret" href="${esc(lienRecherche(code, marque))}" target="_blank" rel="noopener noreferrer"><svg><use href="#i-loupe"/></svg>Chercher ${esc(code)} sur internet</a></div></article>`;
}
async function chercherCode(){
  const champ = $('champCode'), q = analyserRecherche(champ.value), marque = $('codeMarque').value, out = $('codeResultat');
  if (q.sorte === 'vide'){ out.innerHTML = ''; return; }
  if (q.sorte === 'court'){ out.innerHTML = '<p class="note">Tape un code complet (P0420) ou un mot d\'au moins 3 lettres.</p>'; return; }
  if (q.sorte === 'code'){
    const f = await fiche(q.code, marque);
    const panne = q.panne == null ? '' : typePanne(q.panne) || `type de panne ${q.panne.toString(16).toUpperCase().padStart(2, '0')}`;
    out.innerHTML = ficheHtml(f, { panne, sansLettre: q.sansLettre, marque });
  } else if (q.sorte === 'df'){
    out.innerHTML = infoCodeHtml(q.code, 'Code interne Renault',
      'Les codes « DF » sont ceux des outils Renault (CLIP, DDT4all) : chaque calculateur a sa propre liste, qui n\'est pas publique. Le même numéro n\'a pas le même sens dans le moteur, l\'habitacle ou l\'ABS : note le calculateur concerné, et cherche le code avec le nom du calculateur et le modèle.', marque || 'Renault');
  } else if (q.sorte === 'hexa'){
    out.innerHTML = infoCodeHtml(q.code, /^(bmw|mini)/i.test(marque) ? 'Code maison BMW' : 'Code en hexadécimal',
      /^(bmw|mini)/i.test(marque) ? 'BMW et MINI notent leurs défauts en hexadécimal, sans équivalent P, C, B ou U : leur sens se lit avec l\'outil de la marque (ISTA). Une recherche du code avec le modèle donne souvent la réponse.'
        : 'Un code à 6 caractères en hexadécimal est un code maison du constructeur (BMW et MINI surtout). Choisis la marque, ou cherche le code avec le modèle de la voiture.', marque);
  } else {
    const { liste, reste } = chercherFiches(q.mots);
    out.innerHTML = liste.length
      ? `<ul class="resultats">${liste.map(x => `<li><button type="button" class="${GRAVITES[x.g]?.classe || ''}" data-code="${x.code}"><span class="num">${x.code}</span><span>${esc(x.titre)}</span><svg><use href="#i-chevron"/></svg></button></li>`).join('')}</ul>
        ${reste ? `<p class="note">Et ${reste} autre${reste > 1 ? 's' : ''} : précise ta recherche.</p>` : ''}`
      : `<p class="note">Aucune fiche ne parle de « ${esc(champ.value.trim())} ». Essaie un autre mot, ou tape le code complet.</p>`;
  }
}

// ---------- essai complet ----------
// Toutes les lectures enchaînées (moteur, calculateurs, valeurs constructeur, boîtier habitacle, compteur, options), sans rien modifier,
// puis un rapport à partager avec le journal de l'essai.
// ---------- recherche de tous les calculateurs ----------
const cleTrouves = () => 'voyant:calculateurs:' + (S.infos?.vin || S.voitureId || '?');
async function balayerCalculateurs(){
  if (S.occupe || !S.v?.can) return;
  const deja = (lireJson(cleTrouves()) || []).length;
  const ok = await feuille({ titre: 'Chercher tous les calculateurs',
    corps: `<p>Voyant pose une simple question de présence à chaque adresse de diagnostic de la voiture (près de 500), pour trouver les calculateurs que sa base ne connaît pas : utile pour les marques peu courantes.</p>
      <ul class="points"><li>Lecture seule : la question ne change rien et n'ouvre aucune session.</li><li>Environ 1 à 2 minutes, contact mis. Garde l'écran allumé.</li>
      <li>Les calculateurs trouvés sont gardés pour cette voiture et lus à chaque diagnostic.</li></ul>${deja ? `<p class="note">Déjà trouvés la dernière fois : ${deja}.</p>` : ''}`,
    boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Chercher', valeur: true, classe: 'principal' }] });
  if (!ok) return;
  await arreterDirect();
  const v = S.v, coupures0 = S.coupures || 0;
  S.occupe = true; S.arretBalayage = false; afficherDiag();
  const prog = $('progression'); prog.hidden = false;
  prog.querySelector('h2').textContent = 'Recherche de tous les calculateurs…';
  $('progEtapes').innerHTML = '<li class="encours" id="balayageEtat">Préparation…</li>';
  anim.demarrer(); etat('Recherche…', 'travail');
  try {
    const marque = S.infos.marque;
    definirTrouves([]); // « nouveau » = absent de la base de la marque
    const avant = new Set((await cibles(marque)).map(c => c.tx + '|' + c.rx));
    const liste = await balayer(v, marque, (f, texte, n) => { const li = $('balayageEtat'); if (li) li.textContent = `${Math.round(f * 100)} % · ${texte} · ${n} trouvé${n > 1 ? 's' : ''}`; },
      { arret: () => S.arretBalayage || (S.coupures || 0) !== coupures0 || S.v !== v });
    if ((S.coupures || 0) !== coupures0 || S.v !== v) throw new Error('La liaison Bluetooth a été coupée pendant la recherche. Relance-la.');
    if (!liste) throw new Error('Recherche arrêtée.');
    const gardes = liste.filter(c => c.tx !== '7E0');
    stocker(cleTrouves(), gardes); definirTrouves(gardes); valise.oublier();
    journal('# Recherche complète : ' + JSON.stringify(gardes));
    const nouveaux = gardes.filter(c => !avant.has(c.tx + '|' + c.rx));
    await feuille({ titre: `${gardes.length} calculateur${gardes.length > 1 ? 's' : ''} trouvé${gardes.length > 1 ? 's' : ''}`,
      corps: gardes.length ? `<ul class="liste">${gardes.map(c => `<li><span>${esc(c.nom)}</span><span class="v mono">${esc(c.tx.length === 4 ? '29 bits ' + c.rx : c.tx + ' → ' + c.rx)}${nouveaux.includes(c) ? ' · nouveau' : ''}</span></li>`).join('')}</ul>
        <p class="note">${nouveaux.length ? `${nouveaux.length} que Voyant ne connaissait pas pour cette marque. ` : ''}Ils seront lus à chaque diagnostic, et dans la Valise.</p>`
        : '<p>Aucun autre calculateur n\'a répondu. Sur beaucoup de voitures, une passerelle ne laisse passer que les adresses prévues par le constructeur.</p>',
      boutons: [{ texte: 'Fermer', valeur: true, classe: 'principal' }] });
  } catch (e){
    definirTrouves(lireJson(cleTrouves()));
    journal('! ' + e.message); toast(e.message, true);
  } finally {
    anim.arreter(); S.occupe = false; prog.hidden = true; etatConnecte(); afficherDiag();
  }
}

async function essai(){
  if (S.occupe || !S.v) return;
  const ok = await feuille({ titre: 'Essai complet de Voyant',
    corps: `<p>Voyant fait toutes ses lectures à la suite, pour vérifier ce qui marche sur ta voiture. Compte 2 à 4 minutes.</p>
      <ul class="conditions"><li>Contact mis, moteur coupé</li><li>Téléphone près de la prise OBD</li></ul>
      <p class="note">Lecture seule : aucun défaut effacé, aucune lumière testée, aucun réglage changé. À la fin, un rapport à m'envoyer.</p>`,
    boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Lancer l\'essai', valeur: true, classe: 'principal' }] });
  if (!ok || S.occupe || !S.v) return;
  await arreterDirect();
  const v = S.v, marque = `# Essai complet : début ${Date.now()}`;
  S.occupe = true; S.essai = { arret: false, res: null, marque };
  afficherDiag();
  const carte = $('essai'), ul = $('essaiEtapes');
  carte.hidden = false; ul.hidden = false; $('essaiFin').hidden = true; $('essaiResultats').innerHTML = ''; $('essaiArret').hidden = false; $('essaiArret').disabled = false;
  $('essaiTitre').textContent = 'Essai complet en cours…';
  carte.scrollIntoView({ block: 'start' });
  etat('Essai complet…', 'travail');
  journal(marque);
  let res = null;
  try {
    res = await essaiComplet({ v, infos: S.infos, voitureId: S.voitureId, demo: S.demo, journal },
      (i, r, texte) => {
        const li = ul.children[i]; if (!li) return;
        li.className = { encours: 'encours', ok: 'fait', echec: 'echec', saute: 'saute' }[r.etat] || '';
        li.textContent = r.nom + (texte && r.etat === 'encours' ? ' · ' + texte.replace(/^.*? : /, '') : r.erreur && r.etat !== 'encours' ? ' · ' + r.erreur : '');
        if (r.etat === 'encours') anim.zone(zonePour(texte || r.nom));
      },
      () => S.essai?.arret || S.v !== v,
      etapes => { ul.innerHTML = etapes.map(x => `<li>${esc(x.nom)}</li>`).join(''); });
  } catch (e){ journal('! Essai : ' + e.message); toast('Essai interrompu : ' + e.message, true); }
  finally {
    S.occupe = false;
    if (S.essai) S.essai.res = res;
    etatConnecte(); afficherDiag();
    if (S.v) verrouEcran(true);
    rendreEssai();
  }
}
function rendreEssai(){
  const e = S.essai, res = e?.res;
  $('essaiArret').hidden = true;
  if (!res){ $('essai').hidden = true; return; }
  const ok = res.etapes.filter(x => x.etat === 'ok').length;
  $('essaiEtapes').hidden = true; // remplacée par les résultats détaillés
  $('essaiTitre').textContent = `Essai terminé : ${ok} étape${ok > 1 ? 's' : ''} sur ${res.etapes.length}`;
  $('essaiResultats').innerHTML = res.etapes.map(x => `<details class="essai-etape ${x.etat}"${x.etat === 'echec' ? ' open' : ''}>
      <summary><span class="pastille">${x.etat === 'ok' ? '✓' : x.etat === 'echec' ? '✕' : '–'}</span> ${esc(x.nom)}${x.duree != null ? ` <span class="note">${nf(x.duree / 1000, 1)} s</span>` : ''}</summary>
      ${x.erreur ? `<p class="message erreur">${esc(x.erreur)}</p>` : ''}${x.note ? `<p class="note">${esc(x.note)}</p>` : ''}
      ${x.lignes?.length ? `<dl class="valeurs">${x.lignes.map(([n, val]) => `<dt>${esc(n)}</dt><dd>${esc(val)}</dd>`).join('')}</dl>` : ''}</details>`).join('');
  $('essaiFin').hidden = false;
}
async function partagerEssai(){
  const e = S.essai; if (!e?.res) return;
  sauverJ();
  const i = S.journal.lastIndexOf(S.journal.find(l => l.endsWith(e.marque)) || '');
  const lignes = i >= 0 ? S.journal.slice(i) : S.journal.slice(-1500);
  await partagerFichier([texteEssai(e.res, VERSION), '', `Navigateur : ${navigator.userAgent}`, '', '---- Journal de l\'essai ----', ...lignes].join('\n'), nomFichier('essai'), 'Essai Voyant');
}

// ---------- garage ----------
function imprimer(html, titre){
  $('impression').innerHTML = html;
  titreAvant = document.title; document.title = titre;
  document.body.classList.add('impression-garage');
  window.print();
}
const garage = monterGarage({ feuille, toast, historique, iphone: appliIphone, imprimer,
  journal: { lignes: () => S.journal.length, debut: () => S.journal.find(l => l.includes('==== Voyant ouvert')) || S.journal[0] || '', partager: partagerJournal, vider: viderJournal },
  apresChangement: () => { if (S.v) afficherDiag(); } });

// ---------- valise ----------
const valise = monterValise({
  etat: () => S, feuille, toast, fiche, journal,
  async occuper(on){
    if (on){ await arreterDirect(); S.occupe = true; etat('Valise…', 'travail'); }
    else { S.occupe = false; etatConnecte(); }
  },
});

// ---------- événements ----------
$('btnConnecter').addEventListener('click', () => connecter(false));
$('btnDemo').addEventListener('click', () => connecter(true));
$('btnDemoCamion').addEventListener('click', () => connecter('camion'));
$('btnDemoScenic').addEventListener('click', () => connecter('scenic'));
$('btnLancer').addEventListener('click', () => lancer());
$('btnOccasion').addEventListener('click', controleAchat);
$('btnEssai').addEventListener('click', essai);
$('btnBalayer').addEventListener('click', balayerCalculateurs);
$('essaiArret').addEventListener('click', () => { if (S.essai){ S.essai.arret = true; $('essaiArret').disabled = true; toast('L\'essai s\'arrête après l\'étape en cours.'); } });
$('essaiPartager').addEventListener('click', partagerEssai);
$('essaiFermer').addEventListener('click', () => { S.essai = null; $('essai').hidden = true; afficherDiag(); });
$('btnDirect').addEventListener('click', basculerDirect);
$('valeurs').addEventListener('click', e => {
  const b = e.target.closest('button[data-pid]'); if (!b) return;
  const p = +b.dataset.pid;
  if (S.suivis.has(p)) S.suivis.delete(p);
  else { S.suivis.add(p); if (S.suivis.size > 3) S.suivis.delete(S.suivis.values().next().value); }
  stocker('voyant:suivis', [...S.suivis]);
  for (const x of $('valeurs').querySelectorAll('button[data-pid]')) x.setAttribute('aria-pressed', S.suivis.has(+x.dataset.pid));
  majCourbes(true);
});
$('enreg').addEventListener('click', e => { const b = e.target.closest('[data-e]'); if (b) actionEnreg(b.dataset.e); });
$('formCode').addEventListener('submit', e => { e.preventDefault(); $('champCode').blur(); chercherCode(); });
$('codeMarque').addEventListener('change', () => { if ($('champCode').value.trim()) chercherCode(); });
$('codeResultat').addEventListener('click', e => {
  const b = e.target.closest('button[data-code]'); if (!b) return;
  $('champCode').value = b.dataset.code; chercherCode();
  $('chercher').scrollIntoView({ block: 'start', behavior: 'smooth' });
});
$('btnBatterie').addEventListener('click', testBatterie);
$('btnLireOptions').addEventListener('click', lireOptions);
$('etat').addEventListener('click', infosBoitier);
document.querySelectorAll('.onglets button').forEach(b => b.addEventListener('click', () => vue(b.dataset.vue)));
document.addEventListener('click', e => { const b = e.target.closest('[data-aller]'); if (b) vue(b.dataset.aller); });
document.addEventListener('click', e => { if (e.target.id === 'btnGuet') guetterContact(); });

$('rapport').addEventListener('click', e => {
  const tete = e.target.closest('.code > button');
  if (tete){
    const ouvert = tete.getAttribute('aria-expanded') !== 'true';
    tete.setAttribute('aria-expanded', ouvert);
    tete.parentElement.classList.toggle('ouvert', ouvert);
    tete.nextElementSibling.hidden = !ouvert;
    return;
  }
  const a = e.target.closest('[data-action]')?.dataset.action;
  if (a === 'partager') partager();
  if (a === 'pdf') window.print();
  if (a === 'effacer') effacer();
  if (a === 'relancer') lancer(S.rapport?.occasion ? { km: S.rapport.occasion.kmAffiche } : null);
  if (a === 'rates-direct') basculerRates();
});

$('optListe').addEventListener('change', e => {
  const inp = e.target.closest('input[data-opt]'); if (!inp) return;
  const o = S.options.find(x => x.id === inp.dataset.opt), v = inp.checked ? 1 : 0;
  inp.checked = !inp.checked; // l'interrupteur ne bouge qu'une fois le réglage enregistré
  changerOption(o, v);
});
$('optListe').addEventListener('click', e => {
  const b = e.target.closest('button[data-opt]');
  if (b){ changerOption(S.options.find(x => x.id === b.dataset.opt), +b.dataset.v); return; }
  const a = e.target.closest('[data-action]')?.dataset.action;
  if (a === 'relire'){ S.options = null; afficherOptions(); lireOptions(); }
  if (a === 'origine') toutRemettre();
});
$('optMarque').addEventListener('change', e => {
  if (e.target.id !== 'choixMarque' || !S.infos) return;
  S.infos.marque = e.target.value === 'Autre' ? '' : e.target.value;
  stocker('voyant:marque:' + (S.infos.vin || '?'), S.infos.marque);
  S.options = null;
  etatConnecte(); afficherOptions();
});

document.addEventListener('visibilitychange', () => { if (!document.hidden && S.v) verrouEcran(true); });

// ---------- démarrage ----------
if (!navigator.bluetooth){
  const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  $('sansBt').hidden = false;
  $('sansBt').textContent = ios
    ? 'Sur iPhone, Safari ne sait pas parler aux boîtiers Bluetooth : ouvre cette page dans l\'appli gratuite Bluefy (App Store).'
    : 'Ce navigateur ne sait pas parler aux boîtiers Bluetooth : ouvre cette page dans Chrome ou Edge.';
}
ecrireJ(`==== Voyant ouvert le ${dateLongue(Date.now())} (${VERSION})`);
remplirMarquesCode(marqueParDefaut());
afficherDiag(); rendreEnreg(); majCourbes(true);
proposerBoitier();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
