#!/usr/bin/env python3
"""Prépare data/obdb/body.json : les états du boîtier habitacle (portes, feux, ceintures, vitres, clés)
connus pour chaque marque, à partir des fichiers déjà préparés par build-data.py (data/obdb/*.json).

Usage : python3 tools/build-body.py data/obdb

Pour chaque marque, on réunit les commandes de lecture « habitacle » de tous ses modèles. Quand plusieurs
modèles décrivent la même requête (même adresse, même identifiant), on garde la définition la plus répandue
(après traduction des noms, ce qui fusionne « Trunk ajar? » et « Trunk ajar »). Les filtres d'années sont
propres à chaque modèle : ils sont retirés ici (l'appli utilise le fichier du modèle quand il est choisi).
Une marque dont la liste est identique à celle d'une autre pointe vers elle (ex. "Citroen": "Chrysler").

Format : {"makes": {marque: [commandes] | "autre marque"}, "fr": {nom anglais: nom français}, "map": {valeur: valeur}}
« fr » et « map » servent à l'appli quand elle lit le fichier du modèle choisi (noms restés en anglais).

Données : OBDb (github.com/OBDb), licence CC BY-SA 4.0. Lecture seule : uniquement des services 21 / 22.
"""
import collections
import json
import os
import sys

BODY = ('Doors', 'Lights', 'Seatbelts', 'Windows', 'Keys')
KEEP = ('r', 'eax', 'tst', 'pri', 'din', 'dout', 'fcm1', 'proto', 'tmo')

FR = {
    # Ouvrants
    'Bonnet open?': 'Capot ouvert', 'Boot lock': 'Verrouillage du coffre',
    'Central door locking button': 'Bouton de verrouillage central', 'Central locking LED on?': 'Témoin de verrouillage central',
    'Charge flap closed': 'Trappe de recharge fermée', 'Charger port door status': 'Trappe de recharge (état)',
    'Charging lid open': 'Trappe de recharge ouverte', 'Door open alert active?': 'Alerte porte ouverte',
    'Door open, LH rear': 'Porte arrière gauche ouverte', 'Door open, RH rear': 'Porte arrière droite ouverte',
    'Door open, bonnet': 'Capot ouvert', 'Door open, boot': 'Coffre ouvert', 'Door open, driver': 'Porte conducteur ouverte',
    'Door open, passenger': 'Porte passager ouverte', 'Driver Door Ajar': 'Porte conducteur ouverte',
    'Driver door ajar': 'Porte conducteur ouverte', 'Driver door locked': 'Porte conducteur verrouillée',
    'Driver door open': 'Porte conducteur ouverte', 'Driver door open (estimated)?': 'Porte conducteur ouverte (estimation)',
    'Driver door open?': 'Porte conducteur ouverte', "Driver's door": 'Porte conducteur',
    'Drivers door rear mirror x-axis': 'Rétroviseur conducteur, axe horizontal',
    'Drivers door rear mirror y-axis': 'Rétroviseur conducteur, axe vertical',
    'Front left door locked?': 'Porte avant gauche verrouillée', 'Front left door open': 'Porte avant gauche ouverte',
    'Front left door open?': 'Porte avant gauche ouverte', 'Front passenger door open?': 'Porte passager ouverte',
    'Front right door locked?': 'Porte avant droite verrouillée', 'Front right door open': 'Porte avant droite ouverte',
    'Front right door open?': 'Porte avant droite ouverte', 'Hood Ajar?': 'Capot ouvert', 'Hood ajar': 'Capot ouvert',
    'Hood ajar?': 'Capot ouvert', 'Hood latched?': 'Capot fermé', 'Hood open': 'Capot ouvert',
    'Hood position': 'Position du capot', 'Hood switch': 'Contacteur de capot', 'Left hand rear door': 'Porte arrière gauche',
    'Lock Status': 'Verrouillage', 'Lock status': 'Verrouillage', 'Locked': 'Verrouillé',
    'Passenger Door Ajar?': 'Porte passager ouverte', 'Passenger door ajar': 'Porte passager ouverte',
    'Passenger door ajar?': 'Porte passager ouverte', 'Passenger door open': 'Porte passager ouverte',
    'Passenger door rear mirror x-axis': 'Rétroviseur passager, axe horizontal', "Passenger's door": 'Porte passager',
    'Porte arrière droit': 'Porte arrière droite', 'Rear Left Door Ajar?': 'Porte arrière gauche ouverte',
    'Rear Right Door Ajar?': 'Porte arrière droite ouverte', 'Rear driver door open': 'Porte arrière côté conducteur ouverte',
    'Rear left door ajar': 'Porte arrière gauche ouverte', 'Rear left door ajar?': 'Porte arrière gauche ouverte',
    'Rear left door open': 'Porte arrière gauche ouverte', 'Rear left door open?': 'Porte arrière gauche ouverte',
    'Rear passenger door open': 'Porte arrière côté passager ouverte', 'Rear right door ajar': 'Porte arrière droite ouverte',
    'Rear right door ajar?': 'Porte arrière droite ouverte', 'Rear right door open': 'Porte arrière droite ouverte',
    'Rear right door open?': 'Porte arrière droite ouverte', 'Rear window open?': 'Lunette arrière ouverte',
    'Smart key': 'Clé mains libres', 'Tailgate ajar': 'Hayon ouvert', 'Tailgate lock': 'Verrouillage du hayon',
    'Tailgate open': 'Hayon ouvert', 'Tailgate open?': 'Hayon ouvert', 'Trunk Ajar?': 'Coffre ouvert', 'Trunk ajar': 'Coffre ouvert',
    'Trunk ajar?': 'Coffre ouvert', 'Trunk open': 'Coffre ouvert', 'Trunk open?': 'Coffre ouvert',
    'Vehicle lock': 'Verrouillage du véhicule', 'Vehicle locked': 'Véhicule verrouillé', 'Vehicle unlocked': 'Véhicule déverrouillé',
    # Clés
    'Keyless operating system button': 'Bouton du système mains libres',
    # Éclairage
    'Brake light': 'Feux stop', 'Brake light reading valid?': 'Lecture des feux stop valide',
    'Brake light switch': 'Contacteur de feux stop', 'Brake lights on?': 'Feux stop allumés',
    'Check engine SW': 'Commande du voyant moteur', 'Check engine switch': 'Commande du voyant moteur',
    'Cruise control stop light switch 1': 'Contacteur stop du régulateur 1',
    'Cruise control stop light switch 2': 'Contacteur stop du régulateur 2', 'Defog light': 'Antibrouillard',
    'Defog light on': 'Antibrouillard allumé', 'Diagnostic light request': 'Demande de voyant de diagnostic',
    'Dipped beam on?': 'Feux de croisement allumés', 'Exterior lighting state': 'Éclairage extérieur',
    'Exterior lights state code': 'Code éclairage extérieur', 'Focus Exterior Lighting State': 'Éclairage extérieur',
    'Focus exterior lighting state': 'Éclairage extérieur', 'Hazard switch': 'Bouton warning',
    'Hazard switch (raw)': 'Bouton warning (brut)', 'Hazard switch LED on?': 'Témoin du bouton warning',
    'Hazard switch history': 'Historique du bouton warning', 'Headlight high beam': 'Feux de route',
    'Headlight high beam on': 'Feux de route allumés', 'Headlight low beam': 'Feux de croisement',
    'Headlight low beam on': 'Feux de croisement allumés', 'Headlight switch': 'Commodo des feux',
    'Headlight switch (raw >2)': 'Commodo des feux (brut)', 'Headlight switch, raw': 'Commodo des feux (brut)',
    'Headlights on': 'Phares allumés', 'High beam on?': 'Feux de route allumés', 'High beam status': 'Feux de route',
    'Highbeam Status': 'Feux de route', 'Highbeam status': 'Feux de route', 'Left turn signal': 'Clignotant gauche',
    'Left turn signal on?': 'Clignotant gauche', 'Left turn signal on? (raw >1)': 'Clignotant gauche (brut)',
    'Left turn signal on?, raw': 'Clignotant gauche (brut)', 'Left turn signal on?, raw >1': 'Clignotant gauche (brut)',
    'Light assistance, number of reflectors': 'Assistance feux de route : réflecteurs détectés',
    'Light assistance, number of street lamps': 'Assistance feux de route : lampadaires détectés',
    'Light assistance, status active': 'Assistance feux de route active',
    'Light assistance, total brightness': 'Assistance feux de route : luminosité',
    'Lighting stalk position': 'Position du commodo des feux', 'Low beams on': 'Feux de croisement allumés',
    'Number plate lights on?': 'Éclairage de plaque allumé', 'Oil pressure switch': "Manocontact de pression d'huile",
    'P-seatbelt buckle SW': 'Boucle de ceinture passager', 'P-seatbelt buckle switch': 'Boucle de ceinture passager',
    'Rear fog light on?': 'Antibrouillard arrière allumé', 'Reverse lights on?': 'Feux de recul allumés',
    'Rheostat': "Rhéostat d'éclairage du tableau de bord", 'Right turn signal': 'Clignotant droit',
    'Right turn signal on?': 'Clignotant droit', 'Right turn signal on? (raw >3)': 'Clignotant droit (brut)',
    'Right turn signal on?, raw': 'Clignotant droit (brut)', 'Stop light relay': 'Relais des feux stop',
    'Stop light switch': 'Contacteur de feux stop', 'Stop warning light': 'Voyant STOP',
    'Tail cancel SW': 'Annulation des feux de position', 'Tail cancel switch': 'Annulation des feux de position',
    'Warning light': "Voyant d'alerte", 'Warning light management, OBD': 'Gestion du voyant OBD',
    # Ceintures
    'Buckle switch, left side': 'Boucle de ceinture, côté gauche', 'Buckle switch, right side': 'Boucle de ceinture, côté droit',
    'Driver seatbelt latched?': 'Ceinture conducteur bouclée', "Driver's seat belt switch": 'Contacteur de ceinture conducteur',
    'Front passenger seatbelt': 'Ceinture passager avant', 'Front seat belt retractors': 'Enrouleurs de ceintures avant',
    'P-seatbelt buckle': 'Boucle de ceinture passager', 'Passenger seat belt switch': 'Contacteur de ceinture passager',
    'Passenger seatbelt latched?': 'Ceinture passager bouclée', 'Rear centre seatbelt': 'Ceinture arrière centre',
    'Rear left seatbelt': 'Ceinture arrière gauche', 'Rear left seatbelt latched?': 'Ceinture arrière gauche bouclée',
    'Rear middle seatbelt latched?': 'Ceinture arrière centre bouclée', 'Rear right seatbelt': 'Ceinture arrière droite',
    'Rear right seatbelt latched?': 'Ceinture arrière droite bouclée', 'Reverse beep': 'Bip de marche arrière',
    'Seat belt beep, driver': 'Bip de ceinture conducteur', 'Seat belt beep, passenger': 'Bip de ceinture passager',
    'Seat belt beep, reminder': 'Rappel sonore de ceinture', 'Seat belt beeps': 'Bips de ceinture',
    'Seatbelt warning': 'Alerte ceinture',
    # Vitres
    'Driver window': 'Vitre conducteur', 'Power windows allowed': 'Lève-vitres autorisés',
    'Rear window lock LED': 'Témoin de blocage des vitres arrière',
    'Passenger door rear mirror y-axis': 'Rétroviseur passager, axe vertical',
    # déjà en français dans les données
    'Ceinture conducteur': 'Ceinture conducteur', 'Feux de croisement': 'Feux de croisement', 'Feux stop': 'Feux stop',
}
# erreurs de nom dans les données d'origine : (adresse, requête, nom) -> nom corrigé
FIX = {('741', '22A4A8', 'Passenger door rear mirror x-axis'): 'Passenger door rear mirror y-axis'}
FR_BY_PATH = {('Doors', 'Rear window open'): 'Lunette arrière ouverte', ('Windows', 'Rear window open'): 'Vitre arrière ouverte'}
MAP_FR = {'Auto': 'Auto', 'Buckled': 'Bouclée', 'Unbuckled': 'Débouclée', 'Complete': 'Complet', 'Incomplete': 'Incomplet',
          'Dipped beam': 'Croisement', 'Position lights': 'Position', 'Front and rear': 'Avant et arrière',
          'Front only': 'Avant seulement', 'Lights Off': 'Éteints', 'Lights On': 'Allumés', 'Locked': 'Verrouillé',
          'Unlocked': 'Déverrouillé', 'Off': 'Arrêt', 'On': 'Marche'}


def fr(p, n):
    return FR_BY_PATH.get((p, n)) or FR.get(n) or n


def default_r(h):
    return '%X' % (int(h, 16) + 8) if len(h) <= 3 else None


def map_ok(f):
    """Une table de valeurs dont une clé ne tient pas dans la taille du champ est fausse (ex. Ford 22407E)."""
    if 'map' not in f:
        return True
    try:
        return all(0 <= int(k) < 2 ** f.get('len', 8) for k in f['map'])
    except ValueError:
        return False


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    d = sys.argv[1]
    idx = json.load(open(os.path.join(d, 'index.json'), encoding='utf-8'))
    untranslated = collections.Counter()
    lists = {}
    for make in sorted(idx):
        v = idx[make]
        files = ([v['f']] if v['f'] else []) + [m[1] for m in v['m'] if m[1]]
        variants = collections.defaultdict(collections.Counter)   # (h, eax, q) -> {définition: nb de fichiers}
        order = []
        for name in dict.fromkeys(files):
            data = json.load(open(os.path.join(d, name + '.json'), encoding='utf-8'))
            seen = set()
            for c in data['c']:
                if not c['q'].startswith(('21', '22')):
                    continue
                sig = []
                for s in c['s']:
                    if s.get('p') not in BODY or not map_ok(s['f']):
                        continue
                    s = dict(s, n=FIX.get((c['h'], c['q'], s['n']), s['n']))
                    f = dict(s['f'])
                    if 'map' in f:
                        f['map'] = {k: MAP_FR.get(str(x), x) for k, x in f['map'].items()}
                    n = fr(s['p'], s['n'])
                    if s['n'] not in FR and (s['p'], s['n']) not in FR_BY_PATH:
                        untranslated[n] += 1
                    sig.append({'n': n, 'p': s['p'], 'f': f})
                if not sig:
                    continue
                key = (c['h'], c.get('eax'), c['q'])
                opt = {k: c[k] for k in KEEP if c.get(k) not in (None, False, '')}
                if c['h'] == '6F1' and c.get('eax') and not opt.get('r'):
                    opt['r'] = '%X' % (0x600 + int(c['eax'], 16))   # BMW : réponse sur 0x600 + adresse du calculateur
                if opt.get('r') == default_r(c['h']):
                    del opt['r']
                body = json.dumps({'s': sorted(sig, key=lambda x: (x['f'].get('bix', 0), x['n'])), **opt}, sort_keys=True, ensure_ascii=False)
                if (key, body) in seen:
                    continue
                seen.add((key, body))
                if key not in variants:
                    order.append(key)
                variants[key][body] += 1
        out = []
        for key in order:
            body, _ = variants[key].most_common(1)[0]
            c = json.loads(body)
            # un même nom ne doit apparaître qu'une fois par requête
            names, sig = set(), []
            for s in c['s']:
                if s['n'] in names:
                    continue
                names.add(s['n'])
                sig.append(s)
            out.append({'h': key[0], 'q': key[2], **({'eax': key[1]} if key[1] else {}),
                        **{k: c[k] for k in KEEP if k in c and k != 'eax'}, 's': sig})
        if out:
            lists[make] = out
    # marques identiques → alias vers la première
    res, canon = {}, {}
    for make in sorted(lists):
        j = json.dumps(lists[make], sort_keys=True, ensure_ascii=False)
        if j in canon:
            res[make] = canon[j]
        else:
            canon[j] = make
            res[make] = lists[make]
    fr_rt = {n: t for n, t in FR.items() if n != t}
    fr_rt.update({p + '|' + n: t for (p, n), t in FR_BY_PATH.items()})
    path = os.path.join(d, 'body.json')
    with open(path, 'w', encoding='utf-8') as fh:
        json.dump({'makes': res, 'fr': fr_rt, 'map': {k: v for k, v in MAP_FR.items() if k != v}}, fh,
                  ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    n_cmd = sum(len(x) for x in res.values() if isinstance(x, list))
    print('%s : %d marques (%d listes propres), %d commandes, %d octets' % (path, len(res), len(canon), n_cmd, os.path.getsize(path)))
    if untranslated:
        print('Noms non traduits :', ', '.join(sorted(untranslated)))


if __name__ == '__main__':
    main()
