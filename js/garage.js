// Garage : les voitures déjà connectées (ou ajoutées à la main), leur suivi d'entretien et leur historique de diagnostics.
// Tout reste dans ce navigateur (localStorage). Rappels calculés à l'ouverture : pas de notification envoyée.

const CLE = 'voyant:voitures';
const nf = v => Math.round(v).toLocaleString('fr-FR');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const aujourdhui = () => new Date().toISOString().slice(0, 10);
const dateFr = d => new Date(d + 'T12:00').toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' });
const moisFr = d => d.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

// intervalles habituels, à ajuster selon le carnet d'entretien de la voiture (km ou mois vide = pas ce critère)
export const ENTRETIEN = [
  { k: 'vidange', nom: 'Vidange et filtre à huile', km: 15000, mois: 12 },
  { k: 'air', nom: 'Filtre à air', km: 30000, mois: 24 },
  { k: 'pollen', nom: 'Filtre d\'habitacle', km: 15000, mois: 12 },
  { k: 'freins', nom: 'Liquide de frein', km: null, mois: 24 },
  { k: 'plaquettes', nom: 'Plaquettes et disques (contrôle)', km: 20000, mois: 12 },
  { k: 'pneus', nom: 'Pneus (usure et pression)', km: 10000, mois: 6 },
  { k: 'bougies', nom: 'Bougies (essence)', km: 60000, mois: 72 },
  { k: 'distribution', nom: 'Courroie ou chaîne de distribution', km: null, mois: null },
  { k: 'ct', nom: 'Contrôle technique', km: null, mois: 24 },
];

// plaque d'immatriculation : SIV (AB-123-CD) ou ancien format FNI (123 ABC 75), sinon gardée telle quelle
export function formaterPlaque(s = ''){
  const t = String(s).toUpperCase().replace(/[^A-Z0-9 -]/g, '').replace(/\s+/g, ' ').trim();
  let m = t.match(/^([A-Z]{2})[ -]?(\d{3})[ -]?([A-Z]{2})$/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,4})[ -]?([A-Z]{1,3})[ -]?(\d{2,3}|2A|2B)$/);
  if (m) return `${m[1]} ${m[2]} ${m[3]}`;
  return t.slice(0, 12);
}
const ETOILES = Array.from({ length: 12 }, (_, i) => { const a = i / 12 * Math.PI * 2; return `<circle cx="${(10 + 6.2 * Math.cos(a)).toFixed(2)}" cy="${(10 + 6.2 * Math.sin(a)).toFixed(2)}" r="1.15"/>`; }).join('');
export function plaqueHtml(p, petite = false){
  if (!p) return '';
  return `<span class="plaque${petite ? ' petite' : ''}" role="img" aria-label="Plaque ${esc(p)}"><span class="plaque-ue" aria-hidden="true"><svg viewBox="0 0 20 20" fill="#FFD617">${ETOILES}</svg>F</span><span class="plaque-num" aria-hidden="true">${esc(p)}</span><span class="plaque-fin" aria-hidden="true"></span></span>`;
}
export const plaqueDe = id => voitures().find(x => x.id === id)?.plaque || '';

export function voitures(){ try { return JSON.parse(localStorage.getItem(CLE)) || []; } catch { return []; } }
function sauver(l){
  try { localStorage.setItem(CLE, JSON.stringify(l)); }
  catch { throw new Error('Mémoire du téléphone pleine : la modification n\'a pas été gardée. Efface l\'enregistrement des valeurs en direct ou d\'anciens diagnostics, puis réessaie.'); }
}
export const idVoiture = (infos, demo) => infos.vin || (infos.marque || 'voiture').toLowerCase() + (demo ? '-demo' : '');

// à chaque connexion : ajoute la voiture ou met à jour son kilométrage
export function noterConnexion(infos, demo){
  const l = voitures(), id = idVoiture(infos, demo);
  let v = l.find(x => x.id === id);
  if (!v){
    v = { id, vin: infos.vin || '', marque: infos.marque || '', nom: (infos.marque || 'Ma voiture') + (demo ? ' (démo)' : ''), demo: !!demo,
      km: null, kmDate: null, entretien: {} };
    l.push(v);
  }
  if (infos.marque && !v.marque) v.marque = infos.marque;
  if (infos.km && (!v.km || infos.km >= v.km)){ v.km = Math.round(infos.km); v.kmDate = aujourdhui(); v.kmLu = true; }
  v.vu = Date.now();
  try { sauver(l); } catch {} // mémoire pleine : la connexion continue, la voiture n'est simplement pas notée
  return v;
}

const reglage = (v, e) => ({ km: e.km, mois: e.mois, ...(v.intervalles?.[e.k] || {}) });

// état d'un poste d'entretien : 'pas-suivi', 'inconnu' (jamais noté), 'ok', 'bientot', 'depasse'
export function etatPoste(v, e){
  const r = reglage(v, e), fait = v.entretien?.[e.k];
  if (!r.km && !r.mois) return { etat: 'pas-suivi', r };
  if (!fait) return { etat: 'inconnu', r };
  let resteKm = null, resteJours = null, echeance = null;
  if (r.km && fait.km != null && v.km != null) resteKm = fait.km + r.km - v.km;
  if (r.mois){ echeance = new Date(fait.date + 'T12:00'); echeance.setMonth(echeance.getMonth() + r.mois); resteJours = Math.round((echeance - Date.now()) / 864e5); }
  const depasse = (resteKm != null && resteKm < 0) || (resteJours != null && resteJours < 0);
  const bientot = (resteKm != null && resteKm < Math.min(1500, r.km * 0.1)) || (resteJours != null && resteJours < 30);
  return { etat: depasse ? 'depasse' : bientot ? 'bientot' : 'ok', r, fait, resteKm, resteJours, echeance };
}
function texteEcheance(s){
  const p = [];
  if (s.resteKm != null) p.push(s.resteKm < 0 ? `dépassé de ${nf(-s.resteKm)} km` : `dans ${nf(s.resteKm)} km`);
  if (s.echeance) p.push(s.resteJours < 0 ? `prévu en ${moisFr(s.echeance)}` : `avant ${moisFr(s.echeance)}`);
  return p.join(' ou ');
}

// rappels à afficher ailleurs (carte de la voiture connectée)
export function rappels(id){
  const v = voitures().find(x => x.id === id);
  if (!v) return [];
  return ENTRETIEN.map(e => ({ e, s: etatPoste(v, e) })).filter(x => x.s.etat === 'depasse' || x.s.etat === 'bientot')
    .map(x => `${x.e.nom} : ${x.s.etat === 'depasse' ? 'à faire' : 'bientôt'} (${texteEcheance(x.s)})`)
    .concat((v.echeances || []).map(x => ({ x, s: etatEcheance(x) })).filter(({ s }) => s.etat !== 'ok')
      .map(({ x, s }) => `${x.nom} : ${s.etat === 'depasse' ? 'dépassée' : 'bientôt'} (${s.texte})`));
}

// ---------- échéances (dates à ne pas rater : assurance, garantie, vignette d'autoroute…) ----------
export const SUGGESTIONS_ECHEANCES = ['Assurance', 'Garantie constructeur', 'Extension de garantie', 'Vignette autoroute Suisse', 'Vignette autoroute Autriche',
  'Fin de location (LOA / LLD)', 'Abonnement télépéage', 'Contrôle anti-pollution', 'Révision constructeur'];
export function etatEcheance(x){
  const j = Math.round((new Date(x.date + 'T12:00') - Date.now()) / 864e5);
  const texte = `le ${dateFr(x.date)} · ` + (j < 0 ? `dépassée depuis ${-j} jour${-j > 1 ? 's' : ''}` : j === 0 ? 'aujourd\'hui' : `dans ${j} jour${j > 1 ? 's' : ''}`);
  return { etat: j < 0 ? 'depasse' : j <= 30 ? 'bientot' : 'ok', jours: j, texte };
}
const dansUnAn = d => { const x = new Date((d || aujourdhui()) + 'T12:00'); x.setFullYear(x.getFullYear() + 1); return x.toISOString().slice(0, 10); };

// ---------- sauvegarde : toutes les données de Voyant (clés « voyant: ») dans un fichier ----------
const clesVoyant = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter(k => k?.startsWith('voyant:'));
export function paquetSauvegarde(){
  const donnees = {};
  for (const k of clesVoyant()) donnees[k] = localStorage.getItem(k);
  return { app: 'voyant', format: 1, date: new Date().toISOString(), donnees };
}
export function lireSauvegarde(texte){
  let p;
  try { p = JSON.parse(texte); } catch { throw new Error('Ce fichier n\'est pas une sauvegarde Voyant (illisible).'); }
  if (p?.app !== 'voyant' || p.format !== 1 || typeof p.donnees !== 'object' || !p.donnees) throw new Error('Ce fichier n\'est pas une sauvegarde Voyant.');
  const donnees = {};
  for (const [k, v] of Object.entries(p.donnees)) if (k.startsWith('voyant:') && typeof v === 'string') donnees[k] = v;
  const compte = k => { try { return JSON.parse(donnees[k] || '[]').length || 0; } catch { return 0; } };
  return { donnees, date: p.date, voitures: compte(CLE), diagnostics: compte('voyant:historique') };
}
export function restaurer(donnees){
  for (const k of clesVoyant()) localStorage.removeItem(k);
  for (const [k, v] of Object.entries(donnees)) localStorage.setItem(k, v);
}

// diagnostics de cette voiture dans l'historique général
export function historiqueDe(v, h){
  return h.filter(x => x.voiture ? x.voiture === v.id : v.vin ? x.vin === v.vin : x.marque === v.marque && !!x.demo === v.demo);
}

const ETATS_ECH = { ok: ['À venir', 'c0'], bientot: ['Bientôt', 'c1'], depasse: ['Dépassée', 'c3'] };
const ETATS = { ok: ['À jour', 'c0'], bientot: ['Bientôt', 'c1'], depasse: ['À faire', 'c3'], inconnu: ['Pas encore noté', ''], 'pas-suivi': ['Pas suivi', ''] };

// ---------- interface de l'onglet ----------
export function monterGarage({ feuille, toast, historique, iphone, imprimer, apresChangement, journal }){
  const zone = document.getElementById('garageContenu');
  let choisi = null;

  function afficher(idActif){
    const l = voitures().sort((a, b) => (b.vu || 0) - (a.vu || 0));
    if (idActif) choisi = idActif;
    if (!l.find(x => x.id === choisi)) choisi = l[0]?.id || null;
    const v = l.find(x => x.id === choisi);
    const parts = [];
    if (l.length > 1) parts.push(`<div class="choix voitures" role="group" aria-label="Voitures">${l.map(x =>
      `<button type="button" data-g="choisir" data-id="${esc(x.id)}" aria-pressed="${x.id === choisi}">${esc(x.nom)}${x.plaque ? `<small>${esc(x.plaque)}</small>` : ''}</button>`).join('')}</div>`);
    if (!v){
      parts.push(`<div class="carte"><h2>Aucune voiture pour l'instant</h2>
        <p>Connecte le boîtier une première fois : ta voiture apparaîtra ici, avec son suivi d'entretien et ses diagnostics.</p>
        <button class="bouton large" type="button" data-g="ajouter">Ajouter une voiture à la main</button></div>`);
    } else {
      const hist = historiqueDe(v, historique());
      parts.push(`<div class="carte"><div class="titre-ligne"><h2>${esc(v.nom)}</h2><button class="bouton petit" type="button" data-g="modifier">Modifier</button></div>
        ${v.plaque ? `<div class="plaque-ligne">${plaqueHtml(v.plaque)}</div>` : `<button class="lien" type="button" data-g="modifier">Ajouter la plaque d'immatriculation</button>`}
        <dl class="dl-voiture">${v.marque ? `<dt>Marque</dt><dd>${esc(v.marque)}</dd>` : ''}${v.vin ? `<dt>VIN</dt><dd class="mono">${esc(v.vin)}</dd>` : ''}
        <dt>Kilométrage</dt><dd>${v.km != null ? esc(nf(v.km) + ' km') + `<span class="note"> · ${v.kmLu ? 'lu dans la voiture' : 'noté'} le ${esc(dateFr(v.kmDate))}</span>` : 'pas encore noté'}</dd></dl>
        <button class="bouton large" type="button" data-g="km">Noter le kilométrage</button></div>`);
      parts.push(`<section class="bloc"><h2 class="titre-bloc">Entretien</h2>
        <p class="note">Intervalles habituels : règle-les d'après le carnet d'entretien de ta voiture. Les rappels apparaissent aussi dans l'onglet Diagnostic.</p>
        <ul class="entretien">${ENTRETIEN.map(e => {
          const s = etatPoste(v, e), [txt, cl] = ETATS[s.etat];
          const detail = s.etat === 'pas-suivi' ? 'Règle un intervalle pour le suivre.'
            : s.etat === 'inconnu' ? `Tous les ${[s.r.km && nf(s.r.km) + ' km', s.r.mois && s.r.mois + ' mois'].filter(Boolean).join(' ou ')}. Note la dernière fois qu'il a été fait.`
            : `Fait le ${dateFr(s.fait.date)}${s.fait.km != null ? ' à ' + nf(s.fait.km) + ' km' : ''} · prochain ${texteEcheance(s)}`
              + (s.r.km && v.km == null ? ' · note le kilométrage pour suivre les km' : '');
          return `<li><div class="ligne1"><b>${esc(e.nom)}</b><span class="pastille ${cl}">${txt}</span></div>
            <p class="note">${esc(detail)}</p>
            <div class="boutons-ligne"><button class="bouton petit" type="button" data-g="fait" data-k="${e.k}">Noter comme fait</button>
            <button class="bouton petit discret" type="button" data-g="regler" data-k="${e.k}">Intervalle</button></div></li>`;
        }).join('')}</ul></section>`);
      const ech = (v.echeances || []).slice().sort((a, b) => a.date.localeCompare(b.date));
      parts.push(`<section class="bloc"><h2 class="titre-bloc">Échéances</h2>
        <p class="note">Les dates à ne pas rater. Un rappel apparaît dans l'onglet Diagnostic 30 jours avant. Le contrôle technique se suit dans Entretien.</p>
        ${ech.length ? `<ul class="entretien">${ech.map(x => { const s = etatEcheance(x), [txt, cl] = ETATS_ECH[s.etat];
          return `<li><div class="ligne1"><b>${esc(x.nom)}</b><span class="pastille ${cl}">${txt}</span></div>
            <p class="note">${esc(s.texte)}</p>
            <div class="boutons-ligne"><button class="bouton petit" type="button" data-g="renouveler" data-e="${esc(x.id)}">Renouveler</button>
            <button class="bouton petit discret" type="button" data-g="ech-modifier" data-e="${esc(x.id)}">Modifier</button></div></li>`; }).join('')}</ul>` : ''}
        <button class="bouton large discret" type="button" data-g="ech-ajouter">Ajouter une échéance</button></section>`);
      parts.push(`<section class="bloc"><h2 class="titre-bloc">Diagnostics (${hist.length})</h2>
        ${hist.length ? `<ul class="hist">${hist.slice(0, 20).map(x => x.type === 'effacement'
          ? `<li class="eff"><div class="ligne1"><span>${esc(new Date(x.date).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }))}</span></div><span>Défauts effacés</span></li>`
          : `<li><div class="ligne1"><span>${esc(new Date(x.date).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }))}</span></div>
            <span class="pastille c${x.n}">${esc(x.titre)}</span><span class="codesH">${x.codes.length ? esc(x.codes.join(' · ')) : 'Aucun défaut'}</span></li>`).join('')}</ul>`
          : '<p class="note">Aucun diagnostic enregistré pour cette voiture.</p>'}
        ${iphone() ? '' : `<button class="bouton large" type="button" data-g="pdf"><svg><use href="#i-pdf"/></svg>Exporter l'historique (PDF)</button>`}
        </section>`);
      parts.push(`<div class="boutons-ligne"><button class="bouton petit discret" type="button" data-g="ajouter">Ajouter une voiture</button>
        <button class="bouton petit discret" type="button" data-g="supprimer">Retirer cette voiture</button></div>`);
    }
    const theme = localStorage.getItem('voyant:theme') || 'violet';
    parts.push(`<section class="bloc"><h2 class="titre-bloc">Apparence</h2><div class="choix" role="group" aria-label="Thème">${[['violet', 'Violet'], ['sombre', 'Sombre'], ['clair', 'Clair'], ['auto', 'Auto']]
      .map(([k, t]) => `<button type="button" data-g="theme" data-t="${k}" aria-pressed="${theme === k}">${t}</button>`).join('')}</div></section>`);
    parts.push(`<section class="bloc"><h2 class="titre-bloc">Sauvegarde</h2>
      <p class="note">Tout est gardé dans ce navigateur : si tu le désinstalles ou vides ses données, tout est perdu. Exporte un fichier de temps en temps (dans Fichiers ou iCloud Drive), il sert aussi à passer sur un autre téléphone.</p>
      <div class="boutons"><button class="bouton" type="button" data-g="exporter">Exporter</button>
      <button class="bouton" type="button" data-g="importer">Importer</button></div>
      <input id="gFichier" type="file" accept="application/json,.json" hidden></section>`);
    if (journal){
      const n = journal.lignes(), d = (journal.debut().match(/ouvert le (.*?) \(/) || [])[1];
      parts.push(`<section class="bloc"><h2 class="titre-bloc">Dépannage</h2>
        <p class="note">Le journal technique garde tout ce que Voyant a échangé avec la voiture, même après une coupure ou la fermeture de l'appli${n ? ` (${n.toLocaleString('fr-FR')} lignes${d ? ', depuis le ' + esc(d) : ''})` : ''}. Si quelque chose ne marche pas, envoie-le-moi.</p>
        <div class="boutons"><button class="bouton" type="button" data-g="journal"${n ? '' : ' disabled'}><svg><use href="#i-partage"/></svg>Partager le journal</button>
        <button class="bouton discret" type="button" data-g="journal-vider"${n ? '' : ' disabled'}>Vider</button></div></section>`);
    }
    zone.innerHTML = parts.join('');
  }

  const garder = l => { try { sauver(l); return true; } catch (e){ toast(e.message, true); return false; } };
  const modifier = fn => { const l = voitures(), v = l.find(x => x.id === choisi); if (!v) return; fn(v, l); if (!garder(l)) return; afficher(); apresChangement(); };
  const champPlaque = valeur => champ('gPlaque', 'Plaque d\'immatriculation (facultatif)', 'text', valeur, ' placeholder="AB-123-CD" maxlength="12" autocapitalize="characters" autocomplete="off" spellcheck="false" class="saisie-plaque"');
  const champ = (id, label, type, valeur, extra = '') => `<label class="champ"><span>${label}</span><input id="${id}" type="${type}" value="${esc(valeur ?? '')}"${extra}></label>`;
  const lire = id => document.getElementById(id)?.value.trim();

  zone.addEventListener('click', async e => {
    const b = e.target.closest('[data-g]'); if (!b) return;
    const a = b.dataset.g, v = voitures().find(x => x.id === choisi);
    if (a === 'choisir'){ choisi = b.dataset.id; afficher(); }
    if (a === 'exporter') return exporter();
    if (a === 'importer') return document.getElementById('gFichier').click();
    if (a === 'journal') return journal.partager();
    if (a === 'journal-vider'){ if (await journal.vider()) afficher(); return; }
    if (a === 'theme') appliquerTheme(b.dataset.t), afficher();
    if (a === 'ajouter'){
      const ok = await feuille({ titre: 'Ajouter une voiture', corps: champ('gNom', 'Nom', 'text', '', ' placeholder="Ex. Clio de Théo"') + champPlaque('') + champ('gKm', 'Kilométrage (facultatif)', 'number', '', ' inputmode="numeric" min="0"'),
        boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Ajouter', valeur: true, classe: 'principal' }] });
      const nom = lire('gNom'), km = +lire('gKm'), plaque = formaterPlaque(lire('gPlaque'));
      if (!ok || !nom) return;
      const l = voitures(), id = 'manuel-' + Date.now();
      l.push({ id, vin: '', marque: '', nom, plaque, demo: false, km: km > 0 ? km : null, kmDate: km > 0 ? aujourdhui() : null, entretien: {}, vu: Date.now() });
      if (!garder(l)) return; afficher(id); apresChangement();
    }
    if (!v) return;
    if (a === 'modifier'){
      const ok = await feuille({ titre: 'Modifier la voiture', corps: champ('gNom', 'Nom', 'text', v.nom) + champPlaque(v.plaque),
        boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Enregistrer', valeur: true, classe: 'principal' }] });
      const nom = lire('gNom'), plaque = formaterPlaque(lire('gPlaque'));
      if (ok && nom) modifier(x => { x.nom = nom; x.plaque = plaque; });
    }
    if (a === 'km'){
      const ok = await feuille({ titre: 'Kilométrage actuel', corps: champ('gKm', 'Kilomètres au compteur', 'number', v.km, ' inputmode="numeric" min="0"'),
        boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Enregistrer', valeur: true, classe: 'principal' }] });
      const km = +lire('gKm');
      if (ok && km > 0) modifier(x => { x.km = Math.round(km); x.kmDate = aujourdhui(); x.kmLu = false; });
    }
    if (a === 'fait'){
      const p = ENTRETIEN.find(x => x.k === b.dataset.k), avant = v.entretien?.[p.k];
      const ok = await feuille({ titre: p.nom, corps: `<p>Quand a-t-il été fait pour la dernière fois ?</p>`
        + champ('gDate', 'Date', 'date', avant?.date || aujourdhui(), ` max="${aujourdhui()}"`) + champ('gKm', 'Kilométrage à ce moment (facultatif)', 'number', avant?.km ?? v.km, ' inputmode="numeric" min="0"'),
        boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Enregistrer', valeur: true, classe: 'principal' }] });
      const date = lire('gDate'), km = lire('gKm');
      if (!ok || !date) return;
      modifier(x => {
        x.entretien = { ...x.entretien, [p.k]: { date, km: km ? Math.round(+km) : null } };
        if (km && (x.km == null || +km > x.km)){ x.km = Math.round(+km); x.kmDate = date; x.kmLu = false; }
      });
      toast(`${p.nom} : noté.`);
    }
    if (a === 'regler'){
      const p = ENTRETIEN.find(x => x.k === b.dataset.k), r = reglage(v, p);
      const ok = await feuille({ titre: p.nom, corps: `<p class="note">Laisse vide ce qui ne compte pas. Regarde le carnet d'entretien : les intervalles changent selon le moteur.</p>`
        + champ('gKm', 'Tous les … km', 'number', r.km, ' inputmode="numeric" min="0"') + champ('gMois', 'Ou tous les … mois', 'number', r.mois, ' inputmode="numeric" min="0"'),
        boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Enregistrer', valeur: true, classe: 'principal' }] });
      if (!ok) return;
      const km = +lire('gKm') || null, mois = +lire('gMois') || null;
      modifier(x => { x.intervalles = { ...x.intervalles, [p.k]: { km, mois } }; });
    }
    if (a === 'supprimer'){
      const ok = await feuille({ titre: `Retirer « ${v.nom} » ?`, corps: '<p>Son suivi d\'entretien sera effacé de ce téléphone. Les diagnostics restent dans l\'historique général.</p>',
        boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Retirer', valeur: true, classe: 'danger' }] });
      if (ok && garder(voitures().filter(x => x.id !== v.id))){ choisi = null; afficher(); apresChangement(); }
    }
    if (a === 'ech-ajouter' || a === 'ech-modifier'){
      const x = (v.echeances || []).find(e => e.id === b.dataset.e);
      const ok = await feuille({ titre: x ? 'Modifier l\'échéance' : 'Nouvelle échéance',
        corps: champ('gEchNom', 'Quoi', 'text', x?.nom || '', ' list="gEchListe" placeholder="Ex. Assurance"')
          + `<datalist id="gEchListe">${SUGGESTIONS_ECHEANCES.map(t => `<option value="${esc(t)}">`).join('')}</datalist>`
          + champ('gEchDate', 'Date limite', 'date', x?.date || dansUnAn())
          + (x ? '<p class="note">Pour la retirer, vide le champ « Quoi » puis enregistre.</p>' : ''),
        boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Enregistrer', valeur: true, classe: 'principal' }] });
      const nom = lire('gEchNom'), date = lire('gEchDate');
      if (!ok) return;
      if (x && !nom) return modifier(y => { y.echeances = y.echeances.filter(e => e.id !== x.id); });
      if (!nom || !date) return toast('Indique le nom et la date.');
      modifier(y => { y.echeances = (y.echeances || []).filter(e => e.id !== x?.id).concat({ id: x?.id || 'e' + Date.now(), nom: nom.slice(0, 60), date }); });
    }
    if (a === 'renouveler'){
      const x = (v.echeances || []).find(e => e.id === b.dataset.e); if (!x) return;
      const ok = await feuille({ titre: `Renouveler : ${x.nom}`, corps: champ('gEchDate', 'Nouvelle date limite', 'date', dansUnAn(x.date)),
        boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Enregistrer', valeur: true, classe: 'principal' }] });
      const date = lire('gEchDate');
      if (ok && date){ modifier(y => { y.echeances = y.echeances.map(e => e.id === x.id ? { ...e, date } : e); }); toast(`${x.nom} : renouvelée.`); }
    }
    if (a === 'pdf') imprimer(htmlImpression(v, historiqueDe(v, historique())), 'Historique ' + v.nom);
  });

  // export : feuille de partage de l'iPhone (Enregistrer dans Fichiers) si possible, sinon téléchargement
  async function exporter(){
    const nom = `voyant-sauvegarde-${aujourdhui()}.json`, json = JSON.stringify(paquetSauvegarde());
    const fichier = new File([json], nom, { type: 'application/json' });
    if (navigator.canShare?.({ files: [fichier] })){
      try { await navigator.share({ files: [fichier], title: 'Sauvegarde Voyant' }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    const lien = document.createElement('a');
    lien.href = URL.createObjectURL(fichier); lien.download = nom; document.body.append(lien); lien.click(); lien.remove();
    setTimeout(() => URL.revokeObjectURL(lien.href), 10000);
    toast('Sauvegarde téléchargée.');
  }

  zone.addEventListener('change', async e => {
    if (e.target.id !== 'gFichier') return;
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    let s;
    try {
      if (f.size > 5e6) throw new Error('Fichier trop gros pour une sauvegarde Voyant.');
      s = lireSauvegarde(await f.text());
    } catch (err) { return toast(err.message, true); }
    const quand = s.date ? new Date(s.date).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' }) : 'date inconnue';
    const ok = await feuille({ titre: 'Remplacer les données ?',
      corps: `<p>Sauvegarde du ${esc(quand)} : ${s.voitures} voiture${s.voitures > 1 ? 's' : ''}, ${s.diagnostics} diagnostic${s.diagnostics > 1 ? 's' : ''}.</p>
        <p class="avert">Les voitures, l'entretien, l'historique et les réglages d'origine des options de ce téléphone seront remplacés par ceux du fichier. La page va se recharger : le boîtier sera déconnecté.</p>`,
      boutons: [{ texte: 'Annuler', valeur: false }, { texte: 'Remplacer', valeur: true, classe: 'danger' }] });
    if (!ok) return;
    restaurer(s.donnees);
    location.reload();
  });

  return { afficher };
}

// page imprimable : entretien et diagnostics d'une voiture
function htmlImpression(v, hist){
  const lignes = ENTRETIEN.map(e => ({ e, s: etatPoste(v, e) })).filter(x => x.s.fait);
  return `<h1>${esc(v.nom)}</h1>${v.plaque ? `<p>${plaqueHtml(v.plaque)}</p>` : ''}
    <p>${[v.marque, v.vin && 'VIN ' + v.vin, v.km != null && nf(v.km) + ' km'].filter(Boolean).map(esc).join(' · ')}</p>
    <p class="note">Historique exporté le ${esc(dateFr(aujourdhui()))} avec Voyant.</p>
    <h2>Entretien</h2>
    ${lignes.length ? `<table><tr><th>Poste</th><th>Dernière fois</th><th>Prochain</th></tr>${lignes.map(({ e, s }) =>
      `<tr><td>${esc(e.nom)}</td><td>${esc(dateFr(s.fait.date))}${s.fait.km != null ? ' · ' + esc(nf(s.fait.km)) + ' km' : ''}</td><td>${esc(texteEcheance(s))}</td></tr>`).join('')}</table>`
      : '<p>Aucun entretien noté.</p>'}
    ${v.echeances?.length ? `<h2>Échéances</h2><table><tr><th>Quoi</th><th>Date limite</th></tr>${v.echeances.slice().sort((a, b) => a.date.localeCompare(b.date))
      .map(x => `<tr><td>${esc(x.nom)}</td><td>${esc(dateFr(x.date))}</td></tr>`).join('')}</table>` : ''}
    <h2>Diagnostics</h2>
    ${hist.length ? `<table><tr><th>Date</th><th>Résultat</th><th>Codes</th></tr>${hist.map(x => `<tr><td>${esc(new Date(x.date).toLocaleString('fr-FR', { dateStyle: 'medium', timeStyle: 'short' }))}</td>
      <td>${esc(x.type === 'effacement' ? 'Défauts effacés' : x.titre)}</td><td>${esc(x.type === 'effacement' ? '' : x.codes.join(', ') || 'Aucun')}</td></tr>`).join('')}</table>`
      : '<p>Aucun diagnostic enregistré.</p>'}`;
}

// thème : violet (par défaut), sombre, clair ou automatique (réglage du téléphone)
export function appliquerTheme(t = 'violet'){
  localStorage.setItem('voyant:theme', t);
  if (t !== 'auto') document.documentElement.dataset.theme = t; else delete document.documentElement.dataset.theme;
  const forcee = { sombre: '#0F1215', clair: '#F4F5F7', violet: '#140C26' }[t];
  document.querySelectorAll('meta[name="theme-color"]').forEach(m => {
    m.content = forcee || (m.media.includes('light') ? '#F4F5F7' : '#0F1215');
  });
  dispatchEvent(new Event('voyant:theme'));
}
