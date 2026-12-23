const store = {}; globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; },
  key: i => Object.keys(store)[i] ?? null, get length(){ return Object.keys(store).length; } };
// fetch('data/…') du navigateur → fichiers du dossier public
import { readFile } from 'node:fs/promises';
const vraiFetch = globalThis.fetch;
globalThis.fetch = async u => /^data\//.test(u) ? { ok: true, json: async () => JSON.parse(await readFile(new URL('../public/' + u, import.meta.url), 'utf8')) } : vraiFetch(u);
const R = new URL('../public/js/', import.meta.url).href;
const { Elm, Voiture, decouper, codeDtc } = await import(R + 'obd.js');
const { TransportDemo } = await import(R + 'demo.js');
const { lireVin } = await import(R + 'marques.js');
const { Codage, optionsPour } = await import(R + 'options.js');
const { fiche, nbFiches } = await import(R + 'codes.js');
const ok = (c, m) => { if (!c) { console.log('ÉCHEC', m); process.exitCode = 1; } else console.log('ok  ', m); };

// découpage de trames
ok(JSON.stringify(decouper('014\r0:490201564631\r1:35525252304C30\r2:48343931323334\r3:35360000000000')[0].slice(0,4)) === '[73,2,1,86]', 'trames multiples');
ok(codeDtc(0x03, 0x01) === 'P0301' && codeDtc(0xC1, 0x00) === 'U0100' && codeDtc(0, 0) === null, 'codes DTC');

const t = new TransportDemo(); await t.ouvrir();
const log = []; const elm = new Elm(t, l => log.push(l));
const v = new Voiture(elm);
await v.connecter(() => {});
ok(v.can && v.protocole === '6', 'protocole CAN 6 : ' + v.nomProtocole);
const vin = await v.vin(); ok(vin === 'VF15RRL0H49123456', 'VIN ' + vin);
ok(lireVin(vin).marque === 'Renault', 'marque Renault');
const e = await v.etat(); ok(e.voyant && e.nb === 2 && e.moniteurs.length === 7, `état : voyant ${e.voyant}, ${e.nb} codes, ${e.moniteurs.length} tests, pas prêts : ${e.moniteurs.filter(m=>!m.pret).map(m=>m.nom)}`);
ok(JSON.stringify(await v.codes('03')) === '["P0301","P0420"]', 'codes mémorisés');
ok(JSON.stringify(await v.codes('07')) === '["P0171"]', 'codes en attente');
ok(JSON.stringify(await v.codes('0A')) === '["P0301"]', 'codes permanents');
const f = await v.conditions(); ok(f && f.code === 'P0301' && f.valeurs.length >= 5, 'conditions figées : ' + f?.valeurs.map(x => x.nom + ' ' + x.valeur.toFixed(x.d)).join(', '));
const rpm = await v.valeur(0x0C); ok(rpm && rpm.valeur > 700, 'régime ' + rpm?.valeur);
ok(e.moniteurs.find(m => m.nom.startsWith('Récupération'))?.pret === false && e.moniteurs.filter(m => m.continu).length === 3, 'tests fusionnés (moteur + boîte automatique)');
ok(await v.energie() === 'Essence', 'énergie : essence');
const km = await v.valeur(0xA6); ok(km && Math.abs(km.valeur - 87412.3) < 0.01, 'kilométrage ' + km?.valeur);
const rates = await v.ratesCylindres();
ok(rates?.length === 4 && rates[0].moyenne === 18 && rates[0].trajet === 42 && rates[2].moyenne === 1, 'ratés par cylindre : ' + rates?.map(c => `${c.n}:${c.trajet}/${c.moyenne}`).join(' '));
ok(decouper('41010000\r410100').length === 2, 'deux calculateurs, deux réponses');
ok((await v.tension()) > 12, 'tension');
console.log('fiches :', nbFiches());
const fi = await fiche('P0301'); ok(fi.connu && fi.gravite === 3, 'fiche P0301 : ' + fi.titre);
const fu = await fiche('P1234'); ok(!fu.connu, 'fiche code constructeur : ' + fu.titre);

// options
const gamme = optionsPour('Renault');
const c = new Codage(v, gamme, vin, { demo: true, journal: l => log.push(l) });
const opts = await c.lireTout(() => {});
ok(opts.length === 9, 'options trouvées : ' + opts.map(o => `${o.nom}=${o.choix[c.valeurs[o.id]]}`).join(' | '));
ok(!opts.some(o => o.id === 'ss-moteur'), 'un seul Stop & Start (boîtier habitacle)');
const ss = opts.find(o => o.id === 'ss-uch');
await c.changer(ss, 0); ok(c.valeurs['ss-uch'] === 0 && t.uch['00AD'] === 0x80, 'Stop & Start désactivé (octet 00AD = ' + t.uch['00AD'].toString(16) + ')');
ok(c.origine(ss) === 1, 'origine gardée : actif');
const bl = opts.find(o => o.id === 'bip-limiteur');
await c.changer(bl, 1); ok(t.clu['0140'] === 0x01, 'bip limiteur → toujours');
const vi = opts.find(o => o.id === 'vitres');
await c.changer(vi, 0); ok((t.uch['1B'] & 0x80) === 0, 'vitres au verrouillage → non');
await c.changer(ss, 1); ok(t.uch['00AD'] === 0x00, 'Stop & Start réactivé');
// v17 : écriture sans réponse (liaison qui hoquette) → la relecture tranche
{
  const dem = c.demander.bind(c);
  c.demander = async (req, d) => /^2E/.test(req) ? (await dem(req, d), { refus: -1 }) : dem(req, d); // écrit, mais réponse perdue
  let err = null; try { await c.changer(ss, 0); } catch (e){ err = e; }
  ok(!err && t.uch['00AD'] === 0x80 && c.valeurs['ss-uch'] === 0, 'écriture passée sans réponse : vérifiée par relecture, pas d\'erreur' + (err ? ' (' + err.message + ')' : ''));
  c.demander = async (req, d) => /^2E/.test(req) ? { refus: -1 } : dem(req, d); // rien n'arrive au calculateur
  err = null; try { await c.changer(ss, 1); } catch (e){ err = e; }
  ok(err && /pas changé/.test(err.message) && t.uch['00AD'] === 0x80, 'écriture perdue : signalée, réglage inchangé');
  c.demander = async (req, d) => /^2E/.test(req) ? { refus: 0x22 } : dem(req, d);
  err = null; try { await c.changer(ss, 1); } catch (e){ err = e; }
  ok(err && /refuse/.test(err.message), 'vrai refus du calculateur : signalé');
  delete c.demander;
  await c.changer(ss, 1); ok(t.uch['00AD'] === 0x00, 'Stop & Start remis');
}
// après codage, le diagnostic standard doit remarcher
ok(JSON.stringify(await v.codes('03')) === '["P0301","P0420"]', 'diagnostic OK après les options (en-tête remis)');
ok(t.entete === '7DF', 'en-tête OBD standard');
// autres calculateurs
const { lireCalculateurs, effacerCalculateurs, cibles } = await import(R + 'calculateurs.js');
const cib = await cibles('Renault');
ok(cib.some(c => c.tx === '740' && c.rx === '760' && c.nom === 'ABS / ESP') && !cib.some(c => c.tx === '7E0'), 'adresses Renault : ' + cib.map(c => c.tx).join(' '));
ok((await cibles('Marque inconnue')).length > 5, 'adresses communes pour une marque inconnue');
const calc = await lireCalculateurs(v, 'Renault');
const abs = calc.find(c => c.tx === '740'), uch = calc.find(c => c.tx === '745');
ok(abs?.codes[0]?.code === 'C0035' && abs.codes[0].type === 'pas de signal' && abs.codes[0].statuts.join() === 'present,memorise', 'ABS : C0035 pas de signal, présent + mémorisé');
ok(uch?.type === 'kwp' && uch.codes[0]?.code === 'B1201', 'boîtier habitacle en KWP (17 FF 00) : B1201');
ok(calc.filter(c => c.lisible && !c.codes.length).map(c => c.nom).join(', ').includes('Airbag'), 'sans défaut : ' + calc.filter(c => c.lisible && !c.codes.length).map(c => c.nom).join(', '));
ok(JSON.stringify(await v.codes('03')) === '["P0301","P0420"]', 'diagnostic OK après les autres calculateurs');
ok(await effacerCalculateurs(v, calc) === 2, 'effacement des 2 calculateurs en défaut');
ok((await lireCalculateurs(v, 'Renault')).every(c => !c.codes.length), 'plus aucun défaut calculateur juste après');
const { fiche: fi2 } = await import(R + 'codes.js');
ok((await fi2('P1101', 'Škoda')).titre.startsWith('Oxygen Sensor'), 'code constructeur Škoda → base Volkswagen');
// tension pendant un démarrage simulé
t.simuler('arret'); const repos = await v.tension(); t.simuler('demarrage'); await new Promise(r => setTimeout(r, 400));
const creux = await v.tension(); await new Promise(r => setTimeout(r, 1200)); const marche = await v.tension();
ok(repos > 12.3 && creux < 10.5 && marche > 13.5, `batterie : repos ${repos}, démarrage ${creux}, moteur tournant ${marche}`);
// effacement
ok(await v.effacer(), 'effacement');
ok((await v.ratesCylindres())?.[0].trajet === 0, 'compteurs de ratés remis à zéro');
ok((await v.codes('03')).length === 0 && (await v.etat()).voyant === false, 'plus de codes après effacement');
console.log('\nextrait du journal :\n' + log.filter(l => l.startsWith('#')).join('\n'));

// voiture récente « OBD sur UDS » (SAE J1979-2) : ne répond plus à 01 00
{
  const tu = new TransportDemo({ uds: true }); await tu.ouvrir();
  const vu = new Voiture(new Elm(tu, () => {}));
  await vu.connecter(() => {});
  ok(vu.uds === 'obd' && vu.protocole === '6', 'OBD sur UDS détecté : ' + vu.nomProtocole);
  ok(vu.pids.has(0x0C) && vu.pids.has(0xA6), 'valeurs disponibles par 22 F4xx');
  ok((await vu.valeur(0x0C))?.valeur > 700, 'régime en OBD sur UDS');
  ok(await vu.vin() === 'VF15RRL0H49123456', 'VIN en OBD sur UDS (22 F8 02)');
  ok(await vu.etat() === null && await vu.conditions() === null && await vu.ratesCylindres() === null, 'pas d\'état classique : déduit des défauts');
  const { lireMoteurUds } = await import(R + 'calculateurs.js');
  const du = await lireMoteurUds(vu);
  ok(du?.length === 2 && du[0].code === 'P0301' && du[0].voyant && du[0].statuts.includes('memorise') && du[1].statuts.join() === 'attente', 'défauts moteur en UDS : ' + du?.map(d => d.code + ' ' + d.statuts).join(', '));
  ok((await vu.valeur(0x0C))?.valeur > 700, 'valeurs OK après la lecture UDS');
  ok(await vu.effacer() && (await lireMoteurUds(vu)).length === 0, 'effacement en UDS');
  ok(Math.abs((await vu.santeBatterie()) - 99.6) < 0.1, 'santé de la batterie de traction (22 F4 B2) : 99,6 %');
}
// rien ne répond : message d'aide
{
  const tn = new TransportDemo({ uds: true }); await tn.ouvrir();
  tn.obdUds = () => 'CAN ERROR'; tn.moteurUds = () => 'CAN ERROR'; // personne sur le réseau
  const vn = new Voiture(new Elm(tn, () => {}));
  let msg = ''; try { await vn.connecter(() => {}); } catch (e){ msg = e.message; }
  ok(/ne répond pas/.test(msg) && /Moto/.test(msg), 'voiture muette : message d\'aide');
}

// garage : voitures, entretien, rappels
{
  const G = await import(R + 'garage.js');
  const v1 = G.noterConnexion({ vin: 'VF15RRL0H49123456', marque: 'Renault', km: 87412.3 }, false);
  ok(v1.km === 87412 && v1.nom === 'Renault', 'voiture ajoutée au garage avec son kilométrage');
  G.noterConnexion({ vin: 'VF15RRL0H49123456', marque: 'Renault', km: 87000 }, false);
  ok(G.voitures().length === 1 && G.voitures()[0].km === 87412, 'pas de doublon, le kilométrage ne recule pas');
  const l = G.voitures(); l[0].entretien = { vidange: { date: '2026-01-10', km: 73000 }, ct: { date: '2024-11-01', km: null } };
  localStorage.setItem('voyant:voitures', JSON.stringify(l));
  const vid = G.etatPoste(G.voitures()[0], G.ENTRETIEN.find(e => e.k === 'vidange'));
  ok(vid.etat === 'bientot' && vid.resteKm === 588, 'vidange : bientôt, encore 588 km');
  ok(G.etatPoste(G.voitures()[0], G.ENTRETIEN.find(e => e.k === 'ct')).etat === 'depasse', 'contrôle technique dépassé');
  ok(G.etatPoste(G.voitures()[0], G.ENTRETIEN.find(e => e.k === 'distribution')).etat === 'pas-suivi', 'distribution pas suivie par défaut');
  const rp = G.rappels('VF15RRL0H49123456');
  ok(rp.length === 2 && rp.some(x => x.startsWith('Vidange')) && rp.some(x => x.startsWith('Contrôle technique')), 'rappels : ' + rp.join(' | '));
  const h = [{ voiture: 'VF15RRL0H49123456', date: 1 }, { vin: 'VF15RRL0H49123456', date: 2 }, { vin: 'WBS8M9C50J5K12345', date: 3 }];
  ok(G.historiqueDe(G.voitures()[0], h).length === 2, 'historique filtré par voiture');
  ok(G.formaterPlaque('ab123cd') === 'AB-123-CD' && G.formaterPlaque(' Ab 123 Cd ') === 'AB-123-CD', 'plaque SIV mise en forme');
  ok(G.formaterPlaque('123abc75') === '123 ABC 75' && G.formaterPlaque('') === '', 'plaque ancien format, plaque vide');
  // échéances
  const iso = j => new Date(Date.now() + j * 864e5).toISOString().slice(0, 10);
  ok(G.etatEcheance({ date: iso(10) }).etat === 'bientot' && G.etatEcheance({ date: iso(90) }).etat === 'ok' && G.etatEcheance({ date: iso(-3) }).etat === 'depasse', 'état des échéances');
  const l2 = G.voitures(); l2[0].echeances = [{ id: 'e1', nom: 'Assurance', date: iso(12) }, { id: 'e2', nom: 'Garantie constructeur', date: iso(400) }];
  localStorage.setItem('voyant:voitures', JSON.stringify(l2));
  const rp2 = G.rappels('VF15RRL0H49123456');
  ok(rp2.some(x => x.startsWith('Assurance : bientôt')) && !rp2.some(x => x.startsWith('Garantie')), 'rappel d\'échéance à 12 jours, pas à 400');
  // sauvegarde : export, import, restauration
  localStorage.setItem('voyant:historique', JSON.stringify([{ date: 1 }, { date: 2 }])); localStorage.setItem('autre-appli', 'x');
  const paquet = G.paquetSauvegarde();
  ok(paquet.app === 'voyant' && paquet.donnees['voyant:voitures'] && !('autre-appli' in paquet.donnees), 'export : seulement les données de Voyant');
  const lu = G.lireSauvegarde(JSON.stringify(paquet));
  ok(lu.voitures === 1 && lu.diagnostics === 2, 'import : sauvegarde reconnue (1 voiture, 2 diagnostics)');
  let refus = 0; for (const t of ['pas du json', '{"app":"autre"}', '{"app":"voyant","format":1,"donnees":null}']) { try { G.lireSauvegarde(t); } catch { refus++; } }
  ok(refus === 3, 'import : fichiers invalides refusés');
  localStorage.setItem('voyant:theme', 'clair'); G.restaurer(lu.donnees);
  ok(localStorage.getItem('voyant:theme') === null && G.voitures().length === 1 && localStorage.getItem('autre-appli') === 'x', 'restauration : remplace les données de Voyant seulement');
  ok(G.plaqueHtml('AB-123-CD').includes('AB-123-CD') && G.plaqueHtml('<b>') .includes('&lt;b&gt;'), 'plaque affichée et échappée');
}

// valise : base constructeur, calculateurs, identification, valeurs, tests d'actionneurs
{
  const V = await import(R + 'valise.js');
  ok(V.mesure([0x00, 0xC8], { len: 16, div: 10, unit: 'celsius' }).v === '20' && V.mesure([0x81], { len: 8, sign: true, unit: 'degrees' }).v === '-127', 'décodage OBDb (échelle, signe)');
  ok(V.mesure([0x01], { len: 8, unit: 'offon' }).v === 'Marche' && V.mesure([0xFF], { len: 8, nullmax: 255 }) === null, 'décodage OBDb (booléen, valeur absente)');
  ok(V.modeleDuVin('VF15RRL0H49123456', 'Renault') === 'Clio' && V.anneeDuVin('VF15RRL0H49123456') === 2004 && V.anneeDuVin('VF1RJA00X66123456') === 2006, 'modèle et année d\'après le VIN');
  ok(await V.marqueBase('Citroën') === 'Citroen' && await V.marqueBase('BMW') === 'BMW', 'marque reconnue dans la base');
  const liste = await V.calculateursValise('Renault', 'Renault-Clio', 2017);
  const abs = liste.find(c => c.tx === '740');
  ok(liste[0].tx === '7E0' && abs && abs.mesures.length > 10, `calculateurs Clio : ${liste.length}, ABS avec ${abs?.mesures.length} demandes`);
  const bmw = await V.calculateursValise('BMW', 'BMW-M4', 2018);
  ok(bmw.find(c => c.ext === '12')?.mesures.length > 20, 'M4 : valeurs du moteur (adresse étendue 12)');
  await v.retablir();
  const cABS = new V.Calculateur(v, abs);
  ok((await cABS.identifier()).some(([k, x]) => k === 'Référence pièce' && x === '8201234567'), 'identification UDS (démo)');
  const lus = await cABS.lire(abs.mesures[0]);
  ok(Array.isArray(lus) && lus.length > 0, 'valeur constructeur lue : ' + lus.map(x => x.n + ' = ' + x.v + (x.u || '')).join(', ').slice(0, 80));
  await cABS.terminer();
  const act = new V.Actionneurs(v);
  const info = await act.entrer();
  ok(info.famille === 'T4' && info.verifie && !info.commandes.some(c => /démarreur|super-condamnation/i.test(c.n)), 'actionneurs : boîtier T4 reconnu, tests risqués exclus');
  const cmd = info.commandes.find(c => c.n === 'Feux de détresse');
  ok(await act.lancer(cmd) === 'marche' && act.on.size === 1, 'actionneur maintenu (feux de détresse)');
  await act.sortir();
  ok(act.on.size === 0 && act.timer === null, 'actionneurs : tout arrêté en sortant');
  // boîtier habitacle en direct, commandes en plus, animations lumineuses
  ok(info.commandes.some(c => c.id === 0x17 && c.p === '01') && info.commandes.some(c => c.id === 0x38), 'T4 : lève-vitres sans contact et pare-brise chauffant');
  ok(V.ANIMATIONS.length === 10 && V.ANIMATIONS.filter(x => x.steps.some(st => st.ids.includes('LOCK'))).every(x => x.confirm), 'animations : 10, verrouillage toujours confirmé');
  const act2 = new V.Actionneurs(v); await act2.entrer();
  const et = await act2.etats();
  const puce = n => et.groupes.flatMap(([, l]) => l).find(([x]) => x === n)?.[1];
  ok(puce('Porte conducteur ouverte') === 1 && puce('Coffre ouvert') === 0 && puce('Commodo : position') === 1, 'états en direct : porte conducteur ouverte, feux de position');
  ok(et.valeurs.some(([k, x]) => /batterie/.test(k) && x === '12,4 V') && et.valeurs.filter(([k]) => /Pneu/.test(k)).length === 4, 'états en direct : batterie et 4 pneus : ' + et.valeurs.map(x => x[1]).join(', '));
  const envoyes = []; const avant = v.elm.envoyer.bind(v.elm); v.elm.envoyer = (c, d) => { envoyes.push(c); return avant(c, d); };
  const morts = await act2.animer({ repeat: 1, steps: [{ ids: ['G', 0x25], s: 0.05 }, { ids: ['B'], s: 0.05 }, { ids: [], s: 0.05 }] });
  ok(!morts && envoyes.includes('30082000') && envoyes.includes('302520') && envoyes.includes('30082002') && envoyes.includes('302511') && envoyes.at(-1) === '300811', 'animation : clignotant, feux stop, warnings, tout éteint à la fin');
  v.elm.envoyer = avant;
  await act2.sortir();
  // tableau de bord Renault
  const clu = liste.find(c => c.tx === '743');
  ok(clu && V.compteurPossible('Renault', clu) && !V.compteurPossible('Peugeot', clu), 'tests du tableau de bord : Renault seulement');
  const k = new V.Compteur(v); const o = await k.ouvrir();
  ok(o.verifie && await k.tester({ id: 3, p: [1, 2], ms: 30 }) === 2, 'tableau de bord identifié (GK5, logiciel 0062), test de l\'écran en 2 étapes');
  await k.fermer();
}

// Kadjar essence : Stop & Start dans le boîtier de servitude (USM), boîtier habitacle non T4 jamais touché
{
  const tk = new TransportDemo({ kadjar: true }); await tk.ouvrir();
  const envoyes = [], ek = new Elm(tk, () => {}); const av = ek.envoyer.bind(ek); ek.envoyer = (q, d) => { envoyes.push(q); return av(q, d); };
  const vk = new Voiture(ek); await vk.connecter(() => {});
  const jk = [], ck = new Codage(vk, optionsPour('Renault'), 'VF1RFE00X12345678', { demo: true, journal: l => jk.push(l) });
  const ok2 = await ck.lireTout(() => {});
  ok(ok2.length === 1 && ok2[0].id === 'ss-usm' && ok2[0].choix[ck.valeurs['ss-usm']] === 'Actif', 'Kadjar : Stop & Start trouvé dans l\'USM (' + ok2.map(o => o.id).join() + ')');
  const lus745 = envoyes.filter((q, i) => /^2[12]/.test(q) && envoyes.slice(0, i).reverse().find(x => x.startsWith('ATSH')) === 'ATSH745');
  ok(lus745.join() === '2180', 'boîtier habitacle non reconnu : plus rien ne lui est demandé (' + lus745.join() + ')');
  ok(jk.some(l => /USM\), diag 1, fournisseur 414, logiciel DB40/.test(l)), 'USM identifié avant toute lecture');
  await ck.changer(ok2[0], 0);
  ok(tk.usm === 0x80 && ck.valeurs['ss-usm'] === 0, 'Kadjar : Stop & Start désactivé (0153 = 80)');
  await ck.changer(ok2[0], 1); ok(tk.usm === 0x00, 'Kadjar : Stop & Start réactivé');
  // version inconnue : rien n'est lu ni écrit
  const tk2 = new TransportDemo({ kadjar: true }); await tk2.ouvrir();
  tk2.servitude = function (c){ const s = this.sessionUds('usm', c); if (s) return s; return c === '2180' ? '6180' + '8201234567' + '63' + '343134' + '0102030405' + 'FFFF0001' : '7F' + c.slice(0, 2) + '31'; };
  const vk2 = new Voiture(new Elm(tk2, () => {})); await vk2.connecter(() => {});
  const ck2 = new Codage(vk2, optionsPour('Renault'), 'x', { demo: true });
  ok((await ck2.lireTout(() => {})).length === 0, 'USM de version inconnue : option absente, rien envoyé');
}

// recherches : défauts en 19 02 AF (repli FF), base OBDb à jour et traduite, « l'essentiel » de la boîte EDC
{
  const C = await import(R + 'calculateurs.js'), V = await import(R + 'valise.js');
  const faux = refuse => ({ envoyes: [], async demander(q){ this.envoyes.push(q); return q === '1902AF' && refuse ? { refus: 0x31 } : { ok: [0x59, 0x02, 0xFF] }; } });
  const f1 = faux(false), f2 = faux(true);
  ok((await C.demanderDefautsUds(f1)).q === '1902AF' && f1.envoyes.join() === '1902AF', 'défauts UDS : masque AF (comme DDT4all)');
  ok((await C.demanderDefautsUds(f2)).q === '1902FF' && f2.envoyes.join() === '1902AF,1902FF', 'masque AF refusé : on revient à FF');
  const idx = JSON.parse(await readFile(new URL('../public/data/obdb/index.json', import.meta.url)));
  ok(idx.Renault.m.some(m => m[0] === 'R 5 E Tech' && m[1]) && idx.Skoda.m.some(m => m[0] === 'Karoq' && m[1]), 'base OBDb à jour : Renault 5 E-Tech, Skoda Karoq');
  const liste = await V.calculateursValise('Renault', 'Renault-Clio', 2016), edc = liste.find(c => c.tx === '7E1');
  const noms = new Set(edc.mesures.flatMap(m => m.s.map(s => s.n)));
  ok(noms.has('Température embrayage 1') && noms.has('Point de léchage embrayage 2') && noms.has('Nombre de launch control'), 'boîte EDC : noms en français');
  const ess = V.essentiels(edc);
  ok(ess.length > 3 && ess.length < 20, `l'essentiel de la boîte EDC : ${ess.length} demandes sur ${edc.mesures.length}`);
  await v.retablir();
  const cal = new V.Calculateur(v, edc), lus = [];
  for (const m of ess) for (const x of await cal.lire(m) || []) if (V.ESSENTIEL.test(x.n)) lus.push(x);
  await cal.terminer();
  ok(lus.some(x => x.n === 'Température embrayage 1' && x.v === '90'), 'température embrayage 1 lue : ' + lus.filter(x => /embrayage/.test(x.n)).map(x => x.n + ' = ' + x.v).join(', '));
}

// autres marques : CAN 29 bits, boîtiers habitacle, ligne K
{
  const V = await import(R + 'valise.js'), C = await import(R + 'calculateurs.js'), K = await import(R + 'kline.js');
  const t = new TransportDemo(); await t.ouvrir();
  const envoyes = [], e = new Elm(t, () => {}); const avant = e.envoyer.bind(e); e.envoyer = (c, d) => { envoyes.push(c); return avant(c, d); };
  const v2 = new Voiture(e); await v2.connecter(() => {});
  envoyes.length = 0; await v2.adresser('DA40', '40');
  ok(['ATSP7', 'ATCP18', 'ATSHDA40F1', 'ATCRA18DAF140', 'ATFCSH18DA40F1'].every(c => envoyes.includes(c)), '29 bits : ' + envoyes.slice(0, 5).join(' '));
  envoyes.length = 0; await v2.adresser('DA42', '', '', { tst: 'F2' });
  ok(envoyes.includes('ATSHDA42F2') && envoyes.includes('ATCRA18DAF242') && !envoyes.includes('ATSP7'), '29 bits, testeur F2 (USM Renault récents)');
  envoyes.length = 0; await v2.retablir(); await v2.adresser('745', '765');
  ok(envoyes.includes('ATSP6') && envoyes.includes('ATSH745'), 'retour en 11 bits après un calculateur 29 bits');
  ok(C.famille('Citroen') === 'psa' && C.famille('Hyundai') === 'kia' && C.famille('MINI') === 'bmw' && !C.famille('Tesla'), 'familles de marques');
  const pg = await V.calculateursValise('Peugeot', null, 2020);
  ok(pg.some(c => c.tx === '752' && /BSI/.test(c.nom)) && pg.some(c => c.tx === 'DA40'), 'Peugeot : BSI (752) et boîtier 29 bits');
  const kia = await V.calculateursValise('Kia', null, 2018);
  ok(kia.some(c => c.tx === '770' && /IPM/.test(c.nom)), 'Kia : boîtier habitacle IPM');
  const etats = [...pg, ...kia].flatMap(c => c.mesures.flatMap(m => m.s.map(s => s.n)));
  ok(etats.length > 0 && etats.some(n => /porte|feu|ceinture/i.test(n)), `états de carrosserie traduits (${etats.length}) : ` + etats.slice(0, 3).join(', '));
  ok(K.ligneKPossible('BMW') && K.ligneKPossible('Kia') && K.ligneKPossible('Renault') && !K.ligneKPossible('Peugeot'), 'ligne K proposée : BMW, Kia / Hyundai, Clio II');
  const lk = new K.LigneK(v2);
  const trouves = await lk.chercher('BMW');
  envoyes.length = 0; await lk.fin();
  ok(trouves.length === 0 && envoyes.includes('ATZ') && v2.adresse == null && (await v2.valeur(0x0C))?.valeur > 0, 'ligne K : rien trouvé sur la démo, retour au mode OBD normal');
}

// boîtier lent : une réponse arrivée après le délai ne doit pas être prise pour la réponse suivante
{
  const ft = { onData: null, async ecrire(c){ c = c.trim(); if (!c) return setTimeout(() => this.onData('STOPPED\r\r>'), 20);
    setTimeout(() => this.onData((c === 'LENT' ? '4100BE3EB813' : c === 'ATRV' ? '12.6V' : 'OK') + '\r\r>'), c === 'LENT' ? 400 : 20); } };
  const e2 = new Elm(ft);
  const r1 = await e2.envoyer('LENT', 150), r2 = await e2.envoyer('ATRV', 1000);
  ok(r1 === 'TIMEOUT' && r2.startsWith('12.6V'), 'réponse en retard ignorée, la suivante est la bonne : ' + JSON.stringify(r2));
  e2.tuer();
  ok((await e2.envoyer('ATRV', 1000)).startsWith('ERROR'), 'connexion perdue : plus rien n\'est envoyé');
}

// connexion plus solide : protocole retenu, mode rapide, contact coupé puis mis
{
  ok(JSON.parse(localStorage.getItem('voyant:ligne')).p === '6', 'protocole retenu pour la prochaine fois');
  const td = new TransportDemo(); await td.ouvrir();
  const vd = new Voiture(new Elm(td, () => {})); await vd.connecter(() => {});
  ok(vd.rapide && (await vd.valeur(0x0C))?.valeur > 0, 'mode rapide (01 0C 1) : ' + vd.rapide);
  const tc = new TransportDemo({ contactCoupe: true }); await tc.ouvrir();
  const vc = new Voiture(new Elm(tc, () => {})); await vc.connecter(() => {});
  ok(vc.endormie && /contact coupé/.test(vc.nomProtocole), 'contact coupé : réseau CAN trouvé, pas d\'erreur');
  ok(!(await vc.reveiller()), 'contact toujours coupé : pas encore de réponse');
  tc.contactCoupe = false;
  ok(await vc.reveiller() && !vc.endormie && vc.pids.size > 5, 'contact mis : la voiture répond toute seule');
}

// essai complet (lecture seule), Stop & Start des marques à moteur Renault, traductions, version
{
  const { essaiComplet, texteEssai, ETAPES } = await import(R + 'essai.js');
  const te = new TransportDemo(); await te.ouvrir();
  const envoyes = [], ee = new Elm(te, () => {}); const av = ee.envoyer.bind(ee); ee.envoyer = (q, d) => { envoyes.push(q); return av(q, d); };
  const ve = new Voiture(ee); await ve.connecter(() => {});
  const infos = { vin: await ve.vin(), marque: 'Renault', boitier: 'Démo', version: 'ELM327 v2.3', protocole: ve.nomProtocole };
  const avantUch = JSON.stringify(te.uch), avantClu = JSON.stringify(te.clu), suivis = [];
  const res = await essaiComplet({ v: ve, infos, voitureId: 'x', demo: true, journal: () => {} }, (i, r) => suivis.push(i + r.etat));
  const etats = Object.fromEntries(res.etapes.map(x => [x.id, x.etat]));
  ok(res.etapes.length === ETAPES.length && res.etapes.every(x => x.etat === 'ok'), 'essai complet sur la Clio de démo : ' + res.etapes.map(x => x.id + '=' + x.etat + (x.erreur ? ' (' + x.erreur + ')' : '')).join(' '));
  ok(!envoyes.some(q => /^(14|04|2E|3B|31)/.test(q) || /^30[0-9A-F]{2}(00|20)/.test(q)), 'essai : aucun effacement, réglage ni test envoyé');
  ok(JSON.stringify(te.uch) === avantUch && JSON.stringify(te.clu) === avantClu && JSON.stringify(await ve.codes('03')) === '["P0301","P0420"]', 'essai : voiture inchangée, défauts toujours là');
  const ess = res.etapes.find(x => x.id === 'essentiel');
  ok(ess.lignes.some(([n, val]) => /Température embrayage 1/.test(n) && val.startsWith('90')), 'essai : boîte EDC lue (' + ess.lignes.length + ' valeurs)');
  const txt = texteEssai(res, 'voyant-test');
  ok(txt.includes('8 étape(s) réussie(s) sur 8') && txt.includes('✓ Boîtier habitacle (Renault)') && suivis.length >= 16, 'rapport d\'essai texte');
  // un calculateur qui ne répond pas fait échouer son étape, pas les suivantes
  const tm = new TransportDemo(); await tm.ouvrir(); tm.habitacle = () => 'NO DATA';
  const vm = new Voiture(new Elm(tm, () => {})); await vm.connecter(() => {});
  const rm = await essaiComplet({ v: vm, infos, voitureId: 'x', demo: true, journal: () => {} });
  const em = Object.fromEntries(rm.etapes.map(x => [x.id, x]));
  ok(em.habitacle.etat === 'echec' && /ne répond pas/.test(em.habitacle.erreur) && em.compteur.etat === 'ok', 'essai : boîtier habitacle muet → étape en échec, la suite continue');
  ok(etats.options === 'ok', 'essai : options lues');

  // Nissan à moteur Renault (Bosch, version de la liste) : Stop & Start dans le calculateur moteur
  const tn = new TransportDemo(); await tn.ouvrir(); tn.ssMoteur = 0x00;
  const vieux = tn.moteurUds.bind(tn);
  const asc = s => Array.from(s, c => c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')).join('');
  tn.moteurUds = function (c){
    const s = this.sessionUds('moteur', c); if (s) return s;
    if (c === '22F1A0') return '62F1A001';
    if (c === '22F18A') return '62F18A' + asc('Robert Bosch GmbH');
    if (c === '22F194') return '62F194' + asc('170B0042');
    if (c === '2229F5') return '6229F5' + this.ssMoteur.toString(16).padStart(2, '0').toUpperCase();
    const w = c.match(/^2E29F5([0-9A-F]{2})$/); if (w){ this.ssMoteur = parseInt(w[1], 16); return '6E29F5'; }
    return vieux(c);
  };
  const vn = new Voiture(new Elm(tn, () => {})); await vn.connecter(() => {});
  const jn = [], cn = new Codage(vn, optionsPour('Nissan'), 'SJNFAAJ11U1234567', { demo: true, journal: l => jn.push(l) });
  const on = await cn.lireTout(() => {});
  ok(on.length === 1 && on[0].id === 'ss-moteur' && jn.some(l => /Calculateur moteur, diag 1, fournisseur Robert Bosch GmbH, logiciel 170B/.test(l)), 'Nissan : Stop & Start du moteur Renault trouvé (' + on.map(o => o.id) + ')');
  await cn.changer(on[0], 0); ok(tn.ssMoteur === 0x01, 'Nissan : Stop & Start désactivé (29F5 = 01)');
  // même Nissan, moteur d'une autre version : rien n'est lu ni écrit dans le moteur
  tn.moteurUds = function (c){ const s = this.sessionUds('moteur', c); if (s) return s; if (c === '22F1A0') return '62F1A001'; if (c === '22F18A') return '62F18A' + asc('Robert Bosch GmbH'); if (c === '22F194') return '62F194' + asc('9999'); return '7F' + c.slice(0, 2) + '31'; };
  const cn2 = new Codage(vn, optionsPour('Nissan'), 'x', { demo: true });
  ok((await cn2.lireTout(() => {})).length === 0, 'Nissan à moteur inconnu : option absente, rien envoyé');
  const { ssAutresPour } = await import(R + 'options.js');
  ok(ssAutresPour('Peugeot').trouve && /Diagbox/.test(ssAutresPour('Peugeot').lignes[0][2]) && !ssAutresPour('Marque X').trouve, 'guide Stop & Start : méthode de la marque en premier');

  // traductions : Peugeot, Citroën et autres marques
  const p = JSON.parse(await readFile(new URL('../public/data/obdb/Peugeot.json', import.meta.url)));
  const np = p.c.flatMap(c => c.s.map(s => s.n));
  ok(np.includes('État du Stop & Start') || np.includes('Tension batterie de servitude') || np.includes('Rapport engagé'), 'Peugeot : noms en français (' + np.slice(0, 3).join(', ') + '…)');
  // version de l'appli = cache du service worker
  const app = await readFile(new URL('../public/js/app.js', import.meta.url), 'utf8'), sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  ok(app.match(/const VERSION = '([^']+)'/)[1] === sw.match(/const CACHE = '([^']+)'/)[1] && sw.includes("'js/essai.js'"), 'version de l\'appli = cache, essai.js en cache');
}

// v16 : chercher un code, contrôle avant achat, valeurs en direct enregistrées
{
  const { analyserRecherche, chercherFiches } = await import(R + 'codes.js');
  const a = s => analyserRecherche(s);
  ok(a('p0420').code === 'P0420' && a('C0035-31').code === 'C0035' && a('C0035-31').panne === 0x31 && a('0420').sansLettre && a(' U 0100 ').code === 'U0100', 'recherche : codes tapés de plusieurs façons');
  ok(a('df001').sorte === 'df' && a('4A2B10').sorte === 'hexa' && a('ca').sorte === 'court' && a('').sorte === 'vide', 'recherche : code Renault DF, code hexadécimal, trop court, vide');
  const cat = chercherFiches(a('Catalyseur').mots), rates = chercherFiches(a('ratés cylindre 3').mots);
  ok(cat.liste.length > 0 && cat.liste.every(x => /catalyseur/i.test(x.titre) || x.rang === 1) && rates.liste.some(x => x.code === 'P0303'), 'recherche par mots, sans accents : catalyseur (' + cat.liste.length + '), ratés cylindre 3 → P0303');

  const { lireCalculateurs, vinOctets } = await import(R + 'calculateurs.js');
  const { analyserOccasion, lireKm } = await import(R + 'occasion.js');
  const oc = [...'VF15RRL0H49123456'].map(c => c.charCodeAt(0));
  ok(vinOctets(oc) === 'VF15RRL0H49123456' && vinOctets(new Array(17).fill(0)) === 'vierge' && vinOctets(new Array(17).fill(0x30)) === 'vierge' && vinOctets([0x41, 0x42]) === null && vinOctets(oc.map((x, i) => i === 3 ? 0x01 : x)) === null, 'VIN des calculateurs : valide, vierge, illisible');
  ok(lireKm('87 400') === 87400 && lireKm('87.400 km') === 87400 && lireKm('') === null && lireKm('abc') === null, 'kilométrage tapé');

  // Clio de démo : tableau de bord d'une autre voiture, ABS et habitacle au bon VIN
  const to = new TransportDemo(); await to.ouvrir();
  const envoyes = [], eo = new Elm(to, () => {}); const av = eo.envoyer.bind(eo); eo.envoyer = (q, d) => { envoyes.push(q); return av(q, d); };
  const vo = new Voiture(eo); await vo.connecter(() => {});
  const calcs = await lireCalculateurs(vo, 'Renault', () => {}, { vin: true });
  const parTx = Object.fromEntries(calcs.map(k => [k.tx, k.vin]));
  ok(parTx['740'] === 'VF15RRL0H49123456' && parTx['745'] === 'VF15RRL0H49123456' && parTx['743'] === 'VF15R4N0H48765432', 'VIN lus : ABS (22 F190), habitacle (21 81), tableau de bord');
  ok(!envoyes.some(q => /^(14|04|2E|3B|31|30)/.test(q)), 'contrôle avant achat : rien d\'écrit, rien d\'effacé');
  const etat = await vo.etat(), codes = new Map();
  for (const [svc, st] of [['03', 'memorise'], ['07', 'attente'], ['0A', 'permanent']]) for (const c of await vo.codes(svc) || []){ if (!codes.has(c)) codes.set(c, { code: c, statuts: [] }); codes.get(c).statuts.push(st); }
  const compteurs = {}; for (const p of [0x31, 0x30, 0x4E, 0x21, 0xA6]) compteurs[p] = await vo.valeur(p);
  const o = analyserOccasion({ etat, codes: [...codes.values()], compteurs, calculateurs: calcs, vin: 'VF15RRL0H49123456', kmAffiche: 87400 });
  const titres = o.points.map(p => p.titre);
  ok(o.n === 3 && titres.some(t => /Combiné d'instruments venu d'une autre voiture/.test(t)) && titres.includes('Voyant moteur allumé') && titres.includes('Kilométrage cohérent'),
    'démo : ' + o.titre + ' (' + titres.join(' | ') + ')');
  ok(!titres.includes('Panne effacée, réparation pas vérifiée') && titres.includes('Pas d\'effacement récent') && titres.includes('Test des vapeurs d\'essence pas fini') && !titres.includes('Tests antipollution pas finis'), 'démo : P0301 permanent et mémorisé, effacé il y a 1 240 km → pas d\'effacement caché ; vapeurs d\'essence pas fini = normal');

  // scénarios : effacé juste avant la visite, panne effacée non réparée, compteur trafiqué, voiture saine
  const c = (pid, v) => ({ [pid]: { valeur: v } });
  const mons = pret => [{ nom: 'Catalyseur', pret }, { nom: 'Sondes lambda', pret }, { nom: 'Ratés d\'allumage', pret: true, continu: true }];
  const efface = analyserOccasion({ etat: { voyant: false, moniteurs: mons(false) }, codes: [{ code: 'P0420', statuts: ['permanent'] }], compteurs: { ...c(0x31, 12), ...c(0x30, 2), ...c(0x4E, 25) }, calculateurs: [], vin: '' });
  ok(efface.n === 2 && efface.points[0].n === 2 && efface.points.some(p => p.titre === 'Défauts effacés il y a peu' && /12 km/.test(p.texte) && /2 tests antipollution/.test(p.texte)) && efface.points.some(p => /P0420/.test(p.texte)), 'effacé juste avant la visite : ' + efface.titre);
  const trafique = analyserOccasion({ etat: { voyant: false, moniteurs: mons(true) }, compteurs: { ...c(0x31, 3000), ...c(0x30, 200) }, calculateurs: [], kmAffiche: 1500 });
  ok(trafique.n === 3 && trafique.points.some(p => p.titre === 'Kilométrage impossible'), 'compteur trafiqué : plus de km depuis l\'effacement que le compteur');
  const a6 = analyserOccasion({ compteurs: { ...c(0xA6, 182000), ...c(0x31, 65535) }, calculateurs: null, kmAffiche: 95000 });
  ok(a6.n === 3 && a6.points.some(p => p.titre === 'Le compteur affiche moins que le moteur') && a6.points.some(p => /sans réseau CAN/.test(p.texte)), 'kilométrage du moteur plus grand que le compteur');
  const moteurChange = analyserOccasion({ calculateurs: [{ nom: 'ABS / ESP', vin: 'VF1AAAAA012345678', codes: [] }, { nom: 'Airbag', vin: 'VF1AAAAA012345678', codes: [] }], vin: 'VF1BBBBB012345678' });
  ok(moteurChange.points.some(p => p.titre === 'Calculateur moteur venu d\'une autre voiture'), 'deux calculateurs d\'accord contre le moteur : c\'est le moteur qui vient d\'ailleurs');
  const sain = analyserOccasion({ etat: { voyant: false, moniteurs: mons(true) }, compteurs: { ...c(0x31, 9000), ...c(0x30, 250) }, calculateurs: [{ nom: 'ABS / ESP', vin: 'VF1AAAAA012345678', codes: [] }, { nom: 'Airbag', vin: 'vierge', codes: [] }], vin: 'VF1AAAAA012345678', kmAffiche: 60000 });
  ok(sain.n === 1 && sain.points.some(p => p.titre === 'Airbag jamais programmé') && sain.points.some(p => p.titre === 'Même VIN partout'), 'calculateur vierge : à vérifier');
  ok(analyserOccasion({ etat: { voyant: false, moniteurs: mons(true) }, compteurs: c(0x31, 9000), calculateurs: [{ nom: 'ABS / ESP', vin: 'VF1AAAAA012345678', codes: [] }], vin: 'VF1AAAAA012345678' }).titre === 'Rien de suspect', 'voiture saine : rien de suspect');

  // valeurs en direct : enregistrement, fichier CSV, courbe
  const { Enregistrement, tracer, reduire, graduations } = await import(R + 'direct.js');
  const en = new Enregistrement({ voiture: 'x', marque: 'Renault', debut: 1_000_000 });
  en.ajouter(1_000_000, [{ pid: 0x0C, nom: 'Régime moteur', valeur: 780.25, unite: 'tr/min', d: 0 }, { pid: 0x42, nom: 'Tension du calculateur', valeur: 14.123, unite: 'V', d: 1 }]);
  en.ajouter(1_000_500, [{ pid: 0x0C, nom: 'Régime moteur', valeur: 2450, unite: 'tr/min', d: 0 }]);
  en.arreter(1_001_000);
  const csv = en.csv(), lignes = csv.replace('﻿', '').trim().split('\r\n');
  ok(csv.startsWith('﻿') && lignes[0] === 'Temps (s);Heure;Régime moteur (tr/min);Tension du calculateur (V)' && /^0;[\d:]+;780,3;14,12$/.test(lignes[1]) && /^0,5;[\d:]+;2450;$/.test(lignes[2]), 'fichier CSV : ' + lignes.slice(0, 3).join(' / '));
  const re = Enregistrement.depuis(JSON.parse(JSON.stringify(en.versObjet())));
  ok(re && !re.actif && re.nb === 3 && re.points(0x0C).length === 2 && re.points(0x42).length === 1 && re.csv() === csv, 'enregistrement gardé sur le téléphone et relu à l\'identique');
  const pts = Array.from({ length: 5000 }, (_, i) => [i * 10, i === 2500 ? 999 : Math.sin(i / 50)]);
  const red = reduire(pts, 0, 50000, 200);
  ok(red.length <= 400 && red.some(p => p[1] === 999), 'courbe réduite à 2 points par pixel, pic gardé (' + red.length + ' points)');
  const g = graduations(11.8, 14.4);
  ok(g.lo <= 11.8 && g.hi >= 14.4 && g.l.length >= 3 && g.l.length <= 6, 'graduations rondes : ' + g.l.join(' '));
  const tr = tracer([[0, 89], [1000, 90], [20000, 91]], { largeur: 320, t0: 0, t1: 20000, repere: [-40, 108], d: 0, nom: 'Température du moteur' });
  ok(/<path class="trait" d="M[\d.]+ [\d.]+L[\d.]+ [\d.]+M/.test(tr.html) && !/limite/.test(tr.html), 'courbe : trait coupé après 10 s sans mesure, limite lointaine pas dessinée');
  ok(/limite 108/.test(tracer([[0, 100], [1000, 104]], { largeur: 320, t0: 0, t1: 1000, repere: [-40, 108], d: 0 }).html), 'courbe : limite proche dessinée');
  const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  ok(sw.includes("'js/occasion.js'") && sw.includes("'js/direct.js'"), 'nouveaux modules en cache');
}

// v17 : fiabilité — une lecture ratée n'est jamais « aucun défaut »
{
  const { lectureRatee } = await import(R + 'obd.js');
  const rates = ['TIMEOUT', 'CAN ERROR', 'ERROR connexion perdue', '', '?', 'BUS INIT: ...ERROR', 'STOPPED', 'UNABLE TO CONNECT', 'BUFFER FULL'];
  const bons = ['NO DATA', 'SEARCHING...\rNO DATA', '43 00', '43 01 03 01', 'BUS INIT: ...OK\rNO DATA', '7F 03 11'];
  ok(rates.every(lectureRatee) && !bons.some(lectureRatee), 'lecture ratée reconnue (délai, erreur, coupure), NO DATA accepté');
  let n = 0;
  const fausse = rep => new Voiture({ envoyer: async () => { n++; return typeof rep === 'function' ? rep() : rep; }, journal(){} });
  n = 0; ok(await fausse('CAN ERROR').codes('03') === null && n === 2, 'codes : erreur du boîtier → non lu (null) après 2 essais');
  n = 0; ok(JSON.stringify(await fausse('NO DATA').codes('03')) === '[]' && n === 1, 'codes : NO DATA → aucun défaut');
  let k = 0; n = 0;
  ok(JSON.stringify(await fausse(() => k++ ? '43 01 04 20' : 'TIMEOUT').codes('03')) === '["P0420"]' && n === 2, 'codes : 2e essai réussi après un délai dépassé');
  const sw = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  ok(/setTimeout\(ok, 3500\)/.test(sw) && /voyant-v1[7-9]/.test(sw) && sw.includes("'js/j1939.js'"), 'hors ligne : copie gardée servie si le réseau traîne, module poids lourds en cache');
}

// v18 : tous les véhicules — poids lourds J1939, recherche de tous les calculateurs, numéros de série récents
{
  const { lireJ1939, decoderDm, ficheJ1939, nomAdresse } = await import(R + 'j1939.js');
  const { TransportDemoCamion, TransportDemo: TD } = await import(R + 'demo.js');
  const { balayer, reponsesPresence, definirTrouves, cibles } = await import(R + 'calculateurs.js');
  // décodage J1939 : trame simple et transfert en plusieurs trames
  const ms = lireJ1939('00A\r1C EB FF 00 01 44 FF 24 0D 02 05 E1\r1C EB FF 00 02 06 12 01 FF FF FF FF\r18 FE CA 0B 04 FF 15 03 05 01 FF FF\rNO DATA');
  const mo = ms.find(m => m.sa === 0), ab = ms.find(m => m.sa === 0x0B);
  const dm = decoderDm(mo.octets);
  ok(ab.pgn === 0xFECA && dm.lampes.mil && dm.lampes.alerte && !dm.lampes.stop && JSON.stringify(dm.codes.map(c => [c.spn, c.fmi, c.n])) === '[[3364,2,5],[1761,18,1]]',
    'J1939 : DM1 réassemblé, voyants et SPN/FMI décodés');
  ok(decoderDm([0, 0xFF, 0, 0, 0, 0, 0xFF, 0xFF]).codes.length === 0, 'J1939 : « aucun défaut » reconnu');
  ok(decoderDm([0, 0xFF, 0x00, 0x00, 0xE0, 0x01]).codes[0].spn === 0x70000, 'J1939 : SPN sur 19 bits');
  const f = ficheJ1939(110, 0); ok(f.connu && /refroidissement/.test(f.titre) && f.gravite === 3 && /trop haute/.test(f.explication), 'J1939 : fiche en français (SPN 110 FMI 0)');
  ok(!ficheJ1939(9999, 7).connu && nomAdresse(0x0B) === 'Freins (ABS / EBS)', 'J1939 : SPN inconnu et nom des calculateurs');
  // camion de démo : connexion automatique, lecture seule
  const tc = new TransportDemoCamion(); await tc.ouvrir();
  const vc = new Voiture(new Elm(tc, () => {}));
  await vc.connecter(() => {});
  ok(vc.j1939 === 'A' && /J1939/.test(vc.nomProtocole), 'camion : norme J1939 trouvée toute seule (' + vc.nomProtocole + ')');
  ok(await vc.vin() === 'YS2R4X20009123456' && lireVin('YS2R4X20009123456').marque === 'Scania', 'camion : VIN lu (Scania)');
  const d1 = await vc.defautsJ1939(1), d2 = await vc.defautsJ1939(2);
  ok(d1.length === 4 && d1.find(k => k.sa === 0).codes.length === 2 && d1.find(k => k.sa === 0x0B).codes[0].spn === 789, 'camion : défauts actifs de 4 calculateurs');
  ok(d2.find(k => k.sa === 0).codes[0].spn === 157, 'camion : défaut passé (DM2)');
  const cc = await vc.compteursJ1939();
  ok(Math.abs(cc['Heures de fonctionnement du moteur'].valeur - 12345.6) < 0.01 && Math.round(cc['Distance totale'].valeur) === 612345
    && cc['Température du moteur'].valeur === 84 && Math.abs(cc['Niveau d\'AdBlue'].valeur - 31.2) < 0.01, 'camion : heures, kilométrage, température, AdBlue');
  ok(await vc.effacer() === false && await vc.codes('03') === null && (await vc.valeur(0x0C)) === null, 'camion : pas d\'effacement ni de question de voiture');
  ok(!tc.ecritures.some(c => /^(04|14|2E|31|27)/.test(c)), 'camion : aucune écriture ni effacement envoyé');
  // voiture : la Clio de démo ne passe pas pour un camion
  const tv = new TD(); await tv.ouvrir(); const ecr = [], e0 = tv.ecrire.bind(tv); tv.ecrire = t => (ecr.push(t.trim().toUpperCase()), e0(t));
  const vv = new Voiture(new Elm(tv, () => {})); await vv.connecter(() => {});
  ok(!vv.j1939 && vv.protocole === '6', 'voiture : pas confondue avec un camion');
  // recherche de tous les calculateurs
  ok(JSON.stringify(reponsesPresence('7E8027E00\r7BD037F3E12\rNO DATA', false)) === '["7E8","7BD"]' && JSON.stringify(reponsesPresence('18DAF160027E00', true)) === '["60"]', 'recherche : réponses de présence reconnues');
  let pas = 0;
  const tr = await balayer(vv, 'Renault', () => { pas++; });
  const radar = tr.find(c => c.tx === '7B5');
  ok(radar && radar.rx === '7BD' && radar.nom === 'RADAR AV' && tr.some(c => c.tx === 'DA60' && c.rx === '60') && tr.some(c => c.tx === '745' && c.rx === '765' && c.nom === 'Boîtier habitacle') && tr.find(c => c.tx === '740').nom === 'ABS / ESP' && pas > 400,
    'recherche : ' + tr.length + ' calculateurs trouvés, dont le radar hors base (nom lu) et un 29 bits');
  ok(ecr.length > 900 && !ecr.some(c => /^(04|14|2E|31|27|10)/.test(c)), 'recherche : aucune écriture (' + ecr.length + ' questions)');
  ok(JSON.stringify(await vv.codes('03')) === '["P0301","P0420"]', 'recherche : diagnostic normal ensuite (boîtier remis en état)');
  definirTrouves(tr.filter(c => c.tx !== '7E0'));
  ok((await cibles('Renault')).some(c => c.tx === '7B5' && c.nom === 'RADAR AV'), 'recherche : calculateur trouvé ajouté aux lectures');
  definirTrouves([]);
  // numéros de série récents
  ok(lireVin('VYS1A2B3C4D567890').marque === 'Renault' && lireVin('VYS1A2B3C4D567890').pays === 'France' && lireVin('XP7YGCEK0PB123456').pays === 'Allemagne'
    && lireVin('LFZ63AL50RD123456').marque === 'Leapmotor' && lireVin('HXMAA1234PB123456').pays === 'Chine', 'VIN : nouvelles marques et usines');
}

// v19 : Mégane 3 / Scénic 3 (boîtier habitacle BCM95) ; un boîtier T4 n'est reconnu que par sa version exacte
{
  const O = await import(R + 'options.js'), V = await import(R + 'valise.js');
  const id = (diag, fournisseur, logiciel, version) => ({ diag, fournisseur, logiciel, version });
  ok(O.estBcm95(id(4, '001', '140E', '2400')) && !O.estT4(id(4, '001', '140E', '2400')), 'BCM95 (Scénic 3) reconnu, et plus pris pour un boîtier de Clio 4');
  ok(!O.estT4(id(4, '001', '0001', '0000')) && !O.estT4(id(4, '001', '1409', '0000')) && !O.estT4(id(4, '021', '0002', '0000')) && O.estT4(id(12, '021', '0016', '0001')),
    'T4 : version exacte exigée (boîtiers Kadjar, Laguna 3, Twingo 2 refusés ; Clio 4 acceptée)');
  ok(!O.estBcm95(id(4, '001', '140E', '9999')) && !O.estBcm95(id(5, '001', '140E', '2400')), 'BCM95 de version inconnue : refusé');
  const i95 = O.identRenault([0x61, 0x80, 0x82, 0, 0xFE, 0x1B, 0x22, 4, 0x30, 0x30, 0x31, 1, 2, 3, 4, 5, 0x14, 0x0E, 0x24, 0x00]);
  ok(i95.logiciel === '140E' && i95.version === '2400' && i95.fournisseur === '001', 'identification 21 80 : version lue (octets 19 et 20, comme DDT4All)');

  const ts = new TransportDemo({ scenic: true }); await ts.ouvrir();
  const env = [], es = new Elm(ts, () => {}); const av = es.envoyer.bind(es); es.envoyer = (q, d) => { env.push(q); return av(q, d); };
  const vs = new Voiture(es); await vs.connecter(() => {});
  ok(await vs.vin() === 'VF1JZ1R0H45123456', 'Scénic 3 de démo : VIN lu');
  const js = [], cs = new Codage(vs, optionsPour('Renault'), 'VF1JZ1R0H45123456', { demo: true, journal: l => js.push(l) });
  const os = await cs.lireTout(() => {});
  const nomVal = o => `${o.id}=${o.choix[cs.valeurs[o.id]]}`;
  ok(os.map(nomVal).sort().join() === ['accompagnement-bcm95=Non', 'goutte-bcm95=Oui', 'relock-bcm95=Activé', 'ss-upc=Actif', 'warnings-bcm95=Oui'].join(),
    'Scénic 3 : options trouvées (' + os.map(nomVal).join(' | ') + ')');
  ok(js.some(l => /Boîtier BCM95 \(Mégane 3, Scénic 3\), logiciel 140E, version 2400/.test(l)), 'Scénic 3 : boîtier habitacle identifié avant toute lecture');
  ok(!env.some(q => /^(2200AD|211B|2139|215E|215B|220121|22011B|220134|220140)$/.test(q)), 'Scénic 3 : aucun réglage de la Clio 4 demandé (boîtier ni compteur)');
  const opt = k => os.find(o => o.id === k);
  await cs.changer(opt('accompagnement-bcm95'), 1);
  ok((ts.b95['0A'][0] & 0x01) === 1 && ts.b95['0A'][0] === 0x19 && cs.valeurs['accompagnement-bcm95'] === 1, 'éclairage d\'accompagnement activé (3B 3A 01), autres réglages du groupe intacts');
  await cs.changer(opt('relock-bcm95'), 0); ok(ts.b95['0B'][0] === 0, 'reverrouillage automatique désactivé (3B 15 00)');
  await cs.changer(opt('relock-bcm95'), 1); ok(ts.b95['0B'][0] === 2, 'reverrouillage automatique remis à 2 minutes');
  await cs.changer(opt('goutte-bcm95'), 0); ok(ts.b95['07'][0] === 0x90, 'balayage anti-gouttes désactivé (3B 50 00), essuie-glace toujours configuré');
  await cs.changer(opt('warnings-bcm95'), 0); ok(ts.b95['09'][0] === 0x01, 'warnings au freinage désactivés (3B 1B 00), le reste du groupe intact');
  await cs.changer(opt('ss-upc'), 0); ok(ts.upc === 0x01, 'Scénic 3 : Stop & Start désactivé dans l\'UPC (0752 = 01)');
  ok(ts.ecritures95.join() === '3B3A01,3B1500,3B1502,3B5000,3B1B00', 'Scénic 3 : seules les écritures demandées sont parties (' + ts.ecritures95.join() + ')');
  ok(cs.origine(opt('accompagnement-bcm95')) === 0 && cs.origine(opt('relock-bcm95')) === 1, 'Scénic 3 : réglages d\'origine gardés');
  // une option de Clio 4 forcée sur ce boîtier : refusée avant d'écrire
  let er = null; try { await cs.changer(optionsPour('Renault').options.find(o => o.id === 'vitres'), 1); } catch (e){ er = e; }
  ok(er && /n'existe pas/.test(er.message) && !env.some(q => /^3B44/.test(q)), 'réglage de Clio 4 sur un Scénic 3 : refusé, rien envoyé');
  ok(Array.isArray(await vs.codes('03')) && vs.protocole === '6', 'Scénic 3 : diagnostic normal après les options');
  // Valise : états en direct seulement
  const A = new V.Actionneurs(vs, () => {}); const info = await A.entrer();
  ok(info.famille === 'BCM95' && info.commandes.length === 0 && info.lignes.some(([k, x]) => k === 'Logiciel' && /2400/.test(x)), 'Valise : BCM95 reconnu, aucune commande proposée');
  const et = await A.etats();
  const puce = n => et.groupes.flatMap(([, l]) => l).find(([x]) => x === n)?.[1];
  ok(puce('Porte conducteur ouverte') === 1 && puce('Porte passager ouverte') === 0 && puce('Commodo : position') === 1 && puce('Commodo : clignotant gauche') === 1
    && puce('Clignotant gauche allumé') === 1 && puce('Commodo : route') === 0, 'Valise : états du Scénic 3 (porte, feux, clignotant)');
  ok(et.valeurs.some(([k, x]) => /batterie/.test(k) && x === '12,4 V') && et.valeurs.some(([k, x]) => /extérieure/.test(k) && x === '8 °C')
    && et.valeurs.some(([k, x]) => /Vitesse/.test(k) && x === '0 km/h'), 'Valise : batterie, température extérieure, vitesse : ' + et.valeurs.map(x => x[1]).join(', '));
  const n0 = ts.ecritures95.length; er = null; try { await A.lancer({ n: 'Feux de détresse', id: 0x08, hold: true }); } catch (e){ er = e; }
  ok(er && ts.ecritures95.length === n0 && !env.some(q => /^30/.test(q)), 'Valise : aucune commande envoyée au BCM95');
  ok((await A.animer(V.ANIMATIONS[0], () => true)) === 0 && !env.some(q => /^30/.test(q)), 'Valise : pas d\'animation sur ce boîtier');
  await A.sortir();
  ok(A.timer === null && env.includes('1081'), 'Valise : session du BCM95 fermée proprement');
  // Valise : un boîtier d'un autre modèle avec diag 4 / 001 (Kadjar CMF1) n'est plus pris pour un T4
  const tk = new TransportDemo(); await tk.ouvrir();
  const h0 = tk.habitacle.bind(tk); tk.habitacle = c => c === '2180' ? multi20('8200FE1B22', 4, '001', '0001', '0000') : h0(c);
  const vk = new Voiture(new Elm(tk, () => {})); await vk.connecter(() => {});
  const Ak = new V.Actionneurs(vk, () => {}); er = null; try { await Ak.entrer(); } catch (e){ er = e; }
  ok(er && /inconnu/.test(er.message), 'Valise : boîtier inconnu (diag 4, 001, 0001) refusé, aucune commande');
  if (Ak.timer) await Ak.sortir();
  const ck = new Codage(vk, optionsPour('Renault'), 'x', { demo: true });
  ok(!(await ck.lireTout(() => {})).some(o => o.calc === 'uch'), 'Options : aucun réglage de boîtier habitacle sur ce boîtier inconnu');
}
function multi20(ref, diag, f, logiciel, version){
  const h = '6180' + ref + diag.toString(16).padStart(2, '0') + [...f].map(c => c.charCodeAt(0).toString(16)).join('') + '0102030405' + logiciel + version;
  const n = h.length / 2, l = [n.toString(16).toUpperCase().padStart(3, '0'), '0:' + h.slice(0, 12)];
  for (let i = 12, k = 1; i < h.length; i += 14, k++) l.push(k.toString(16).toUpperCase() + ':' + h.slice(i, i + 14).padEnd(14, '0'));
  return l.join('\r').toUpperCase();
}
