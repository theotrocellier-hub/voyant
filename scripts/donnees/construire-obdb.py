#!/usr/bin/env python3
"""Prépare les données constructeur de Voyant (public/data/obdb/ et public/data/calculateurs.json).

Source : OBDb (https://github.com/OBDb, licence CC BY-SA 4.0), un dépôt par marque et par modèle,
fichier signalsets/v3/default.json. Outil repris d'OBD iCar Pro (tools/build-data.py), sans la partie codes défaut.

Usage :
  1. télécharger les fichiers OBDb : scripts/donnees/telecharger-obdb.sh <dossier>
     (crée <dossier>/makes et <dossier>/models)
  2. python3 scripts/donnees/construire-obdb.py <dossier>/models <dossier>/makes <sortie>
  3. python3 scripts/donnees/construire-carrosserie.py <sortie>/obdb
  4. copier <sortie>/obdb/* dans public/data/obdb/ et <sortie>/obdb/ecus.json dans public/data/calculateurs.json

Traductions : NAMES et PATTERNS ci-dessous, puis traductions.json (noms Renault, « # » = un nombre recopié).
"""
import json, os, re, sys

MODELS, MAKES, OUT = sys.argv[1:4]

# ---------- Traduction des noms de mesures les plus fréquents ----------
# « # » remplace un nombre (ou un repère comme A1) ; il est recopié tel quel dans la traduction.
POS = {'front left': 'avant gauche', 'front right': 'avant droit', 'rear left': 'arrière gauche', 'rear right': 'arrière droit',
       'fl': 'avant gauche', 'fr': 'avant droit', 'rl': 'arrière gauche', 'rr': 'arrière droit'}
NAMES = {
  'odometer': 'Kilométrage', "odometer, in the cluster's unit": 'Kilométrage (unité du combiné)', 'odometer unit': 'Unité du kilométrage',
  'vehicle speed': 'Vitesse du véhicule', 'engine oil temperature': 'Température d\'huile moteur', 'oil temperature': 'Température d\'huile',
  'current gear': 'Rapport engagé', 'gear': 'Rapport', 'selected gear': 'Rapport sélectionné', 'shift gear': 'Rapport demandé',
  'engine torque': 'Couple moteur', 'battery voltage': 'Tension batterie', '12v battery voltage': 'Tension batterie 12 V',
  'auxiliary battery voltage': 'Tension batterie auxiliaire', 'transmission fluid temperature': 'Température huile de boîte',
  'automatic transmission fluid temperature': 'Température huile de boîte auto', 'steering wheel angle': 'Angle du volant',
  'steering angle': 'Angle de braquage', 'fuel level': 'Niveau de carburant', 'fuel temperature': 'Température carburant',
  'accelerator pedal position': 'Position pédale d\'accélérateur', 'relative accelerator pedal position': 'Position relative pédale d\'accélérateur',
  'accelerator position': 'Position accélérateur', 'intake air temperature': 'Température air d\'admission',
  'ambient air temperature': 'Température extérieure', 'ambient temperature': 'Température extérieure', 'outside temperature': 'Température extérieure',
  'outside air temperature': 'Température extérieure', 'engine oil pressure': 'Pression d\'huile moteur', 'oil pressure, actual value': 'Pression d\'huile réelle',
  'coolant temperature': 'Température liquide de refroidissement', 'engine coolant temperature': 'Température liquide de refroidissement',
  'brake pressure': 'Pression de freinage', 'barometric pressure': 'Pression atmosphérique', 'engine rpm': 'Régime moteur', 'engine speed': 'Régime moteur',
  'battery temperature': 'Température batterie', '12v battery temperature': 'Température batterie 12 V', 'battery current': 'Courant batterie',
  '12v battery current': 'Courant batterie 12 V', 'torque converter slip': 'Glissement du convertisseur', 'turbine speed': 'Régime turbine',
  'cabin temperature': 'Température habitacle', 'acceleration': 'Accélération', 'hv battery current': 'Courant batterie haute tension',
  'hv battery voltage': 'Tension batterie haute tension', 'hv battery charge': 'Charge batterie haute tension', 'time since engine start': 'Temps depuis le démarrage',
  'lateral acceleration': 'Accélération latérale', 'longitudinal acceleration': 'Accélération longitudinale', 'boost pressure': 'Pression de suralimentation',
  'boost pressure, actual': 'Pression de suralimentation réelle', 'turbo boost pressure': 'Pression turbo', 'engine run time': 'Temps de fonctionnement moteur',
  'brake booster pressure': 'Dépression du servofrein', 'cylinder head temperature': 'Température culasse', 'fuel cut': 'Coupure d\'injection',
  'parking brake': 'Frein de stationnement', 'fuel rail pressure': 'Pression rampe d\'injection', 'state of charge': 'État de charge',
  'camshaft speed': 'Régime arbre à cames', 'mass air flow': 'Débit d\'air', 'brake switch': 'Contacteur de frein', 'cruise control speed': 'Vitesse du régulateur',
  'control module temperature': 'Température du calculateur', 'control module voltage': 'Tension du calculateur', 'computer supply voltage': 'Tension d\'alimentation calculateur',
  'air conditioning pressure': 'Pression de climatisation', 'air conditioning high side pressure': 'Pression clim (haute pression)',
  'air conditioning compressor torque': 'Couple compresseur de clim', 'air conditioning compressor': 'Compresseur de clim', 'refrigerant pressure': 'Pression fluide frigorigène',
  'output speed': 'Régime de sortie de boîte', 'output shaft speed': 'Régime arbre de sortie', 'transmission output shaft speed': 'Régime arbre de sortie de boîte',
  'variable valve timing oil temperature': 'Température huile du calage variable', 'torque limitation': 'Limitation de couple', 'fuel pressure': 'Pression carburant',
  'stop light': 'Feux stop', 'spare tire pressure': 'Pression roue de secours', 'spare tire temperature': 'Température roue de secours',
  'torque converter clutch slip speed': 'Glissement embrayage du convertisseur', 'brake pedal': 'Pédale de frein', 'exhaust gas temperature': 'Température des gaz d\'échappement',
  'diesel particulate filter differential pressure': 'Pression différentielle du FAP', 'knock adjust': 'Correction cliquetis', 'knock feedback': 'Retour cliquetis',
  'exhaust gas recirculation temperature': 'Température EGR', 'fuel remaining': 'Carburant restant', 'manifold pressure': 'Pression collecteur', 'catalyst temperature': 'Température catalyseur',
  'injector pulse width': 'Temps d\'injection', 'yaw rate': 'Vitesse de lacet', 'ignition advance': 'Avance à l\'allumage', 'engine load': 'Charge moteur',
  'misfire rpm': 'Régime des ratés', 'misfire load': 'Charge lors des ratés', 'misfire margin': 'Marge de ratés', 'fuel level input': 'Niveau de carburant (capteur)',
  'throttle position': 'Position papillon', 'engine oil level': 'Niveau d\'huile moteur', 'oil level': 'Niveau d\'huile', 'high fuel pressure, actual': 'Haute pression carburant réelle',
  'charge air temperature': 'Température air suralimenté', 'fuel tank pressure': 'Pression réservoir', 'generator load signal': 'Charge de l\'alternateur',
  'coolant fan activation': 'Commande du ventilateur', 'distance to service': 'Distance avant révision', 'days to service': 'Jours avant révision',
  'fuel range': 'Autonomie', 'electric range': 'Autonomie électrique', 'state of health': 'État de santé batterie', 'driver seatbelt': 'Ceinture conducteur',
  'passenger seatbelt': 'Ceinture passager', 'driver door': 'Porte conducteur', 'passenger door': 'Porte passager', 'trunk': 'Coffre', 'hood': 'Capot',
  'headlights': 'Phares', 'high beams': 'Feux de route', 'low beams': 'Feux de croisement', 'fog lights': 'Antibrouillards', 'turn signal left': 'Clignotant gauche',
  'turn signal right': 'Clignotant droit', 'hazard lights': 'Feux de détresse', 'reverse gear': 'Marche arrière', 'ignition': 'Contact', 'engine running': 'Moteur tournant',
  'dpf soot load': 'Charge en suie du FAP', 'dpf soot mass': 'Masse de suie du FAP', 'dpf regeneration': 'Régénération du FAP', 'adblue level': 'Niveau AdBlue',
  'fuel consumption': 'Consommation', 'average consumption': 'Consommation moyenne', 'instant fuel consumption': 'Consommation instantanée',
  'battery state of charge': 'État de charge batterie', 'charging power': 'Puissance de charge', 'charging current': 'Courant de charge', 'charging voltage': 'Tension de charge',
  'minimum cell voltage': 'Tension cellule minimale', 'maximum cell voltage': 'Tension cellule maximale', 'wheel speed': 'Vitesse de roue',
}
PATTERNS = [
  (r'^(front left|front right|rear left|rear right|fl|fr|rl|rr) (tire|tyre) pressure$', lambda m: 'Pression pneu ' + POS[m[1].lower()]),
  (r'^(front left|front right|rear left|rear right|fl|fr|rl|rr) (tire|tyre) temperature$', lambda m: 'Température pneu ' + POS[m[1].lower()]),
  (r'^(front left|front right|rear left|rear right|fl|fr|rl|rr) wheel speed$', lambda m: 'Vitesse roue ' + POS[m[1].lower()]),
  (r'^(front left|front right|rear left|rear right|fl|fr|rl|rr) (door)$', lambda m: 'Porte ' + POS[m[1].lower()]),
  (r'^(front left|front right|rear left|rear right|fl|fr|rl|rr) window( position)?$', lambda m: 'Vitre ' + POS[m[1].lower()]),
  (r'^(front left|front right|rear left|rear right|fl|fr|rl|rr) (tire|tyre) sensor id$', lambda m: 'Identifiant capteur pneu ' + POS[m[1].lower()]),
  (r'^misfires?(?: count| counter)?,? cylinder (\S+)$', lambda m: f'Ratés d\'allumage, cylindre {m[1]}'),
  (r'^cylinder (\S+) misfire count$', lambda m: f'Ratés d\'allumage, cylindre {m[1]}'),
  (r'^misfires current, cylinder (\S+)$', lambda m: f'Ratés d\'allumage en cours, cylindre {m[1]}'),
  (r'^knock retard,? cylinder (\S+)$', lambda m: f'Retard anti-cliquetis, cylindre {m[1]}'),
  (r'^knock counter, cylinder (\S+)$', lambda m: f'Compteur de cliquetis, cylindre {m[1]}'),
  (r'^ignition timing, cylinder (\S+)$', lambda m: f'Avance à l\'allumage, cylindre {m[1]}'),
  (r'^injector pulse width, cylinder (\S+)$', lambda m: f'Temps d\'injection, cylindre {m[1]}'),
  (r'^injection duration cylinder (\S+)$', lambda m: f'Durée d\'injection, cylindre {m[1]}'),
  (r'^exhaust gas temperature(?: sensor)? (\S+)$', lambda m: f'Température gaz d\'échappement {m[1]}'),
  (r'^catalyst temperature,? bank (\S+),? sensor (\S+)$', lambda m: f'Température catalyseur, banc {m[1]} capteur {m[2]}'),
  (r'^(?:individual )?cell voltage (\S+)$', lambda m: f'Tension cellule {m[1]}'),
  (r'^cell (\S+) voltage$', lambda m: f'Tension cellule {m[1]}'),
  (r'^hv battery temperature sensor (\S+)$', lambda m: f'Température batterie HT, capteur {m[1]}'),
  (r'^battery module (\S+) temperature$', lambda m: f'Température module batterie {m[1]}'),
  (r'^tire pressure (\S+)$', lambda m: f'Pression pneu {m[1]}'),
  (r'^(.*), variant (\S+)$', None),   # traité à part : « … (variante n) »
  (r'^compression test,? cylinder (\S+)$', lambda m: f'Test de compression, cylindre {m[1]}'),
  (r'^intake air temperature (\S+)$', lambda m: f'Température air d\'admission {m[1]}'),
  (r'^engine oil temperature, variant (\S+)$', lambda m: f'Température d\'huile moteur (variante {m[1]})'),
]
PATTERNS = [(re.compile(p, re.I), f) for p, f in PATTERNS]

TRAD = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'traductions.json'), encoding='utf-8'))
NOMBRE = re.compile(r'\b\d+\b')

def fr_name(n):
    k = n.strip().lower()
    if k in NAMES: return NAMES[k]
    g = NOMBRE.sub('#', k)
    if g in TRAD:
        nums = iter(NOMBRE.findall(k))
        # chaque « # » reprend le nombre suivant du nom d'origine (s'il n'y en a plus, il disparaît)
        return re.sub(r' {2,}', ' ', TRAD[g].replace('#', '\0')).replace('\0', '{}').format(*[next(nums, '') for _ in range(TRAD[g].count('#'))]).strip()
    for rx, f in PATTERNS:
        m = rx.match(n.strip())
        if not m: continue
        if f is None:
            inner = fr_name(m[1])
            return inner + f' (variante {m[2]})' if inner != m[1] else n
        return f(m)
    return n

# ---------- Données OBDb ----------
KEEP_OPTS = ('eax', 'tst', 'pri', 'din', 'dout', 'fcm1', 'proto', 'tmo', 'baud', 'init', 'filter')
KEEP_FMT = ('bix', 'len', 'blsb', 'sign', 'min', 'max', 'add', 'mul', 'div', 'unit', 'nullmin', 'nullmax', 'map')

def slim(j):
    out = []
    for c in j.get('commands', []):
        svc, pid = next(iter(c['cmd'].items()))
        sig = []
        for s in c['signals']:
            if s.get('hidden'): continue
            f = {k: v for k, v in s['fmt'].items() if k in KEEP_FMT}
            if 'map' in f:   # { "0": "Off" } ou { "0": {"value": ..., "description": ...} }
                f['map'] = {k: (v.get('description') or v.get('value')) if isinstance(v, dict) else v for k, v in f['map'].items()}
            e = {'n': fr_name(s['name']), 'f': f}
            if s.get('path'): e['p'] = s['path'].split('.')[0]
            sig.append(e)
        if not sig: continue
        cmd = {'h': c['hdr'], 'q': svc + pid, 's': sig}
        if c.get('rax'): cmd['r'] = c['rax']
        for k in KEEP_OPTS:
            if k in c: cmd[k] = c[k]
        out.append(cmd)
    res = {'c': out}
    if j.get('ecu'): res['e'] = j['ecu']
    return res

os.makedirs(os.path.join(OUT, 'obdb'), exist_ok=True)
def write(name, data):
    with open(os.path.join(OUT, 'obdb', name + '.json'), 'w') as fh:
        json.dump(data, fh, ensure_ascii=False, separators=(',', ':'))

MULTI = ['Alfa-Romeo', 'Aston-Martin', 'Land-Rover', 'Mercedes-Benz', 'Rolls-Royce']
make_names = sorted(f[:-5] for f in os.listdir(MAKES) if f.endswith('.json'))
LABEL = {'VauxhallOpel': 'Opel / Vauxhall', 'Landrover': 'Land Rover', 'Land-Rover': 'Land Rover', 'NissanInfiniti': 'Nissan / Infiniti', 'INFINITI': 'Infiniti',
         'Alfa-Romeo': 'Alfa Romeo', 'Mercedes-Benz': 'Mercedes-Benz', 'Rolls-Royce': 'Rolls-Royce', 'Aston-Martin': 'Aston Martin', 'smart': 'Smart', 'SEAT': 'Seat', 'FIAT': 'Fiat', 'VW': 'Volkswagen', 'Vauxhall': 'Opel / Vauxhall'}
index = {}
total = 0
for f in sorted(os.listdir(MAKES)):
    if not f.endswith('.json'): continue
    name = f[:-5]
    d = slim(json.load(open(os.path.join(MAKES, f))))
    if d['c']: write(name, d); total += 1
    index.setdefault(LABEL.get(name, name), {'f': name if d['c'] else None, 'm': []})
for f in sorted(os.listdir(MODELS)):
    if not f.endswith('.json'): continue
    repo = f[:-5]
    if repo in make_names or repo in MULTI: continue   # fichier de marque, déjà traité
    make = max((m for m in make_names + MULTI if repo.startswith(m + '-')), key=len, default=repo.split('-')[0])
    model = repo[len(make) + 1:].replace('-', ' ')
    d = slim(json.load(open(os.path.join(MODELS, f))))
    label = LABEL.get(make, make)
    entry = index.setdefault(label, {'f': None, 'm': []})
    if d['c']:
        write(repo, d); total += 1
        entry['m'].append([model, repo, len(d['c'])])
    else:
        entry['m'].append([model, None, 0])
# fusionne les doublons de marque (FIAT/Fiat, SEAT/Seat, Landrover/Land-Rover…)
merged = {}
for k, v in index.items():
    key = k.lower().replace('-', ' ')
    cur = merged.setdefault(key, {'n': k, 'f': None, 'm': []})
    cur['f'] = cur['f'] or v['f']
    cur['m'].extend(v['m'])
idx = {}
for v in sorted(merged.values(), key=lambda x: x['n'].lower()):
    seen = {}
    for m in v['m']:
        if m[0] not in seen or (m[1] and not seen[m[0]][1]): seen[m[0]] = m
    models = sorted(seen.values(), key=lambda m: m[0].lower())
    if not models and not v['f']: continue
    idx[v['n']] = {'f': v['f'], 'm': models}
with open(os.path.join(OUT, 'obdb', 'index.json'), 'w') as fh:
    json.dump(idx, fh, ensure_ascii=False, separators=(',', ':'))
print('fichiers OBDb :', total, '· marques :', len(idx), '· modèles :', sum(len(v['m']) for v in idx.values()))

# ---------- Calculateurs connus par marque (pour la lecture des défauts de tous les calculateurs) ----------
ecus = {}
for label, v in idx.items():
    files = [v['f']] + [m[1] for m in v['m'] if m[1]]
    groups, types = {}, {}
    for f in files:
        if not f: continue
        j = json.load(open(os.path.join(OUT, 'obdb', f + '.json')))
        for e in j.get('e', []):
            key = (e['hdr'], e.get('rax'), e.get('eax'))
            types[key] = e.get('type')
        for c in j['c']:
            if c['h'] == '7DF': continue
            key = (c['h'], c.get('r'), c.get('eax'))
            g = groups.setdefault(key, {})
            for s in c['s']:
                g[s.get('p', '')] = g.get(s.get('p', ''), 0) + 1
    out = {}
    for key in set(groups) | set(types):
        h, r, eax = key
        # même calculateur avec ou sans adresse de réponse explicite : on garde la version explicite
        k2 = (h, eax)
        best = max(groups.get(key, {}).items(), key=lambda x: x[1], default=('', 0))[0]
        t = types.get(key) or types.get((h, None, eax))
        prev = out.get(k2)
        if prev and prev[1] and not r: continue
        out[k2] = [h, r, eax, t or '', best]
    ecus[label] = sorted(out.values(), key=lambda x: (len(x[0]), x[0], x[2] or ''))
with open(os.path.join(OUT, 'obdb', 'ecus.json'), 'w') as fh:
    json.dump(ecus, fh, ensure_ascii=False, separators=(',', ':'))
print('calculateurs :', sum(len(v) for v in ecus.values()), '· max par marque :', max(len(v) for v in ecus.values()))
