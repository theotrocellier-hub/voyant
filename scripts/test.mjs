const store = {}; globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => { store[k] = String(v); } };
// fetch('data/…') du navigateur → fichiers du dossier public
import { readFile } from 'node:fs/promises';
const vraiFetch = globalThis.fetch;
globalThis.fetch = async u => /^data\//.test(u) ? { json: async () => JSON.parse(await readFile(new URL('../public/' + u, import.meta.url), 'utf8')) } : vraiFetch(u);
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
ok((await v.codes('03')).length === 0 && (await v.etat()).voyant === false, 'plus de codes après effacement');
console.log('\nextrait du journal :\n' + log.filter(l => l.startsWith('#')).join('\n'));
