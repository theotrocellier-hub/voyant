// Marque et pays de fabrication à partir du numéro de série (VIN) : les 3 premiers caractères (WMI, norme ISO 3780).
// Les codes à 3 caractères passent avant ceux à 2 caractères.

const WMI = {
  // France
  VF1: 'Renault', VF2: 'Renault', VF6: 'Renault Trucks', VF3: 'Peugeot', VF7: 'Citroën', VR1: 'DS', VR3: 'Peugeot', VR7: 'Citroën', VXK: 'Opel',
  VF9: 'Bugatti', VFA: 'Alpine', VN1: 'Renault', VNK: 'Toyota', VNV: 'Nissan', VF8: 'Matra',   // Roumanie, Slovénie, Slovaquie, Tchéquie, Hongrie, Pologne
  UU1: 'Dacia', VSS: 'Seat', VSK: 'Nissan', VSX: 'Opel', VWV: 'Volkswagen', VS6: 'Ford', VS7: 'Citroën', VSE: 'Suzuki',
  TMB: 'Škoda', TMA: 'Hyundai', TRU: 'Audi', TSM: 'Suzuki', TMT: 'Tatra', TK9: 'SOR',   SUP: 'Daewoo', SUU: 'Solaris', SUF: 'Fiat', SB1: 'Toyota', U5Y: 'Kia', U6Y: 'Kia', VWA: 'Nissan', XLR: 'DAF',
  // Allemagne
  WAU: 'Audi', WA1: 'Audi', WUA: 'Audi', WBA: 'BMW', WBS: 'BMW M', WBY: 'BMW i', WMW: 'Mini', WBX: 'BMW', WB1: 'BMW Motorrad',
  WDB: 'Mercedes-Benz', WDD: 'Mercedes-Benz', WDC: 'Mercedes-Benz', WMX: 'Mercedes-AMG', W1K: 'Mercedes-Benz', W1N: 'Mercedes-Benz', W1V: 'Mercedes-Benz',
  W1W: 'Mercedes-Benz', WDF: 'Mercedes-Benz', WME: 'Smart', W0L: 'Opel', W0V: 'Opel', W0S: 'Opel', WF0: 'Ford', WVW: 'Volkswagen', WVG: 'Volkswagen',
  WV1: 'Volkswagen Utilitaires', WV2: 'Volkswagen Utilitaires', WV3: 'Volkswagen Utilitaires', WP0: 'Porsche', WP1: 'Porsche', W09: 'Ruf', WMA: 'MAN', WKK: 'Setra',
  // Italie, Espagne, Suède, Royaume-Uni, Pays-Bas, Belgique, Autriche
  ZFA: 'Fiat', ZFC: 'Fiat', ZFF: 'Ferrari', ZAR: 'Alfa Romeo', ZLA: 'Lancia', ZHW: 'Lamborghini', ZAM: 'Maserati', ZFE: 'Fiat', ZCF: 'Iveco',
  ZAP: 'Piaggio', ZDM: 'Ducati', ZD4: 'Aprilia', ZGA: 'Iveco', ZA9: 'Bugatti', ZPB: 'Lamborghini', ZBN: 'Benelli',
  VSA: 'Mercedes-Benz',   YV1: 'Volvo', YV4: 'Volvo', YV2: 'Volvo Camions', YS2: 'Scania', YS3: 'Saab', YK1: 'Saab', YSM: 'Polestar', LPS: 'Polestar',
  SAL: 'Land Rover', SAJ: 'Jaguar', SCC: 'Lotus', SCF: 'Aston Martin', SCB: 'Bentley', SCA: 'Rolls-Royce', SFD: 'Alexander Dennis', SAR: 'Rover',
  SAX: 'Rover', SDB: 'Peugeot', SFA: 'Ford', SHH: 'Honda', SHS: 'Honda', SJN: 'Nissan', SKF: 'Vauxhall', SMT: 'Triumph', SBM: 'McLaren', SAD: 'Jaguar',
  XL9: 'Spyker', XLE: 'Scania', XMC: 'Mitsubishi', XTA: 'Lada', XTT: 'UAZ', X7L: 'Renault', X4X: 'BMW', Z94: 'Hyundai',   WAG: 'Neoplan', VAN: 'MAN', VAG: 'Magna Steyr', NM0: 'Ford', NMT: 'Toyota', NM4: 'Tofaş', NLA: 'Honda', NLH: 'Hyundai', NLE: 'Mercedes-Benz',
  // Japon
  JHM: 'Honda', JHL: 'Honda', JHG: 'Honda', JH4: 'Acura', JN1: 'Nissan', JN8: 'Nissan', JNK: 'Infiniti', JNR: 'Infiniti', JT2: 'Toyota', JT3: 'Toyota',
  JTD: 'Toyota', JTE: 'Toyota', JTH: 'Lexus', JTJ: 'Lexus', JTK: 'Toyota', JTM: 'Toyota', JTN: 'Toyota', JM1: 'Mazda', JM0: 'Mazda', JMZ: 'Mazda',
  JMB: 'Mitsubishi', JMY: 'Mitsubishi', JA3: 'Mitsubishi', JA4: 'Mitsubishi', JF1: 'Subaru', JF2: 'Subaru', JS1: 'Suzuki', JS2: 'Suzuki', JS3: 'Suzuki',
  JSA: 'Suzuki', JDA: 'Daihatsu', JAL: 'Isuzu', JAA: 'Isuzu', JYA: 'Yamaha', JKA: 'Kawasaki', JH2: 'Honda', JMA: 'Mitsubishi',
  // Corée
  KMH: 'Hyundai', KM8: 'Hyundai', KMF: 'Hyundai', KMJ: 'Hyundai', KNA: 'Kia', KNC: 'Kia', KND: 'Kia', KNE: 'Kia', KNM: 'Renault Korea',
  KPT: 'SsangYong', KPA: 'SsangYong', KL1: 'Chevrolet', KLA: 'Daewoo', KLY: 'Daewoo', KMT: 'Genesis', KMY: 'Daelim',
  // Chine
  LBV: 'BMW', LDC: 'Dongfeng Peugeot-Citroën', LFV: 'FAW-Volkswagen', LSV: 'SAIC Volkswagen', LSG: 'SAIC General Motors', LVS: 'Ford',
  LVG: 'GAC Toyota', LHG: 'Honda', LGB: 'Dongfeng Nissan', LJD: 'Kia', LBE: 'Hyundai', LRW: 'Tesla', LGX: 'BYD', LC0: 'BYD', LYV: 'Volvo',
  LVV: 'Chery', LNB: 'BAIC', LGW: 'Great Wall', LSJ: 'MG', LS5: 'Changan', LB3: 'Geely', LMG: 'GAC', LRB: 'Buick',
  L6T: 'Geely', LVR: 'Changan Mazda', LVH: 'Honda', LTV: 'Toyota', LFM: 'Toyota',   LWV: 'Fiat', LZW: 'Wuling',   // Inde, Turquie, Maroc, Afrique du Sud, Iran
  MA1: 'Mahindra', MA3: 'Suzuki', MAJ: 'Ford', MAK: 'Honda', MAL: 'Hyundai', MAT: 'Tata', MBH: 'Suzuki', MBJ: 'Toyota', MCA: 'Fiat',
  MEE: 'Renault', MEX: 'Volkswagen', MDH: 'Nissan', MP1: 'Isuzu', MR0: 'Toyota', MMB: 'Mitsubishi', MMC: 'Mitsubishi',
  MM8: 'Mazda', MNB: 'Ford', MNT: 'Nissan', MHF: 'Toyota', MHR: 'Honda', MPA: 'Isuzu',   MLH: 'Honda',
  AAV: 'Volkswagen', AFA: 'Ford', ADM: 'General Motors', AHT: 'Toyota', ADR: 'Renault', ACV: 'Isuzu',     // Amérique du Nord
  '1FA': 'Ford', '1FB': 'Ford', '1FC': 'Ford', '1FD': 'Ford', '1FM': 'Ford', '1FT': 'Ford', '1FU': 'Freightliner', '1FV': 'Freightliner',
  '1G1': 'Chevrolet', '1GC': 'Chevrolet', '1GN': 'Chevrolet', '1G4': 'Buick', '1G6': 'Cadillac', '1GY': 'Cadillac', '1GT': 'GMC', '1GK': 'GMC',
  '1C3': 'Chrysler', '1C4': 'Chrysler / Jeep / Dodge', '1C6': 'Ram', '1B3': 'Dodge', '1D7': 'Dodge', '1J4': 'Jeep', '1J8': 'Jeep',
  '1HG': 'Honda', '1HF': 'Honda', '1N4': 'Nissan', '1N6': 'Nissan', '1LN': 'Lincoln', '1ME': 'Mercury', '1VW': 'Volkswagen', '1YV': 'Mazda',
  '1ZV': 'Ford', '1XK': 'Kenworth', '1XP': 'Peterbilt', '1M1': 'Mack', '1HD': 'Harley-Davidson', '1NX': 'Toyota',
  '2FA': 'Ford', '2FM': 'Ford', '2FT': 'Ford', '2G1': 'Chevrolet', '2GC': 'Chevrolet', '2GN': 'Chevrolet', '2HG': 'Honda', '2HK': 'Honda',
  '2HM': 'Hyundai', '2T1': 'Toyota', '2T2': 'Lexus', '2T3': 'Toyota', '2C3': 'Chrysler', '2C4': 'Chrysler', '2D3': 'Dodge', '2V4': 'Volkswagen',
  '3FA': 'Ford', '3G1': 'Chevrolet', '3GN': 'Chevrolet', '3GC': 'Chevrolet', '3HG': 'Honda', '3MZ': 'Mazda', '3MV': 'Mazda', '3N1': 'Nissan',
  '3N6': 'Nissan', '3VW': 'Volkswagen', '3C4': 'Chrysler', '3C6': 'Ram', '3D7': 'Dodge', '3KP': 'Kia', '3TM': 'Toyota', '3TY': 'Toyota',
  '4F2': 'Mazda', '4JG': 'Mercedes-Benz', '4S3': 'Subaru', '4S4': 'Subaru', '4T1': 'Toyota', '4T3': 'Toyota', '4US': 'BMW', '4V4': 'Volvo Camions',
  '5FN': 'Honda', '5J6': 'Honda', '5J8': 'Acura', '5N1': 'Nissan', '5NP': 'Hyundai', '5NM': 'Hyundai', '5TD': 'Toyota', '5TF': 'Toyota',
  '5UX': 'BMW', '5YJ': 'Tesla', '7SA': 'Tesla', '5XY': 'Kia', '5XX': 'Kia', '5YM': 'BMW M', '55S': 'Mercedes-Benz', '58A': 'Lexus', '7FA': 'Honda',
  '7MM': 'Mazda', '7PD': 'Rivian', '5L1': 'Lincoln', '6F1': 'Ford', '6G1': 'Holden', '6G2': 'Pontiac', '6T1': 'Toyota', '6MM': 'Mitsubishi',
  // Amérique du Sud
  '8AP': 'Fiat', '8AF': 'Ford', '8AG': 'Chevrolet', '8AJ': 'Toyota', '8AD': 'Peugeot', '8AC': 'Mercedes-Benz', '8A1': 'Renault', '8AW': 'Volkswagen',
  '93H': 'Honda', '93Y': 'Renault', '93U': 'Audi', '93W': 'Fiat', '93R': 'Toyota', '935': 'Citroën', '936': 'Peugeot', '9BD': 'Fiat', '9BF': 'Ford',
  '9BG': 'Chevrolet', '9BW': 'Volkswagen', '9BR': 'Toyota', '9BM': 'Mercedes-Benz', '9BH': 'Hyundai', '9C2': 'Honda', '9FB': 'Renault', '9GA': 'Chevrolet',
  '94D': 'Nissan', '988': 'Jeep',
  // ajouts 2026 : nouvelles marques (Chine, électriques), usines récentes (source : tableau WMI de Wikibooks)
  VYS: 'Renault', VS5: 'Renault', VS8: 'Peugeot', VYF: 'Fiat', VXF: 'Fiat', VYC: 'Lancia', VYE: 'Jeep', VXE: 'Opel', ZAS: 'Alfa Romeo', ZAA: 'Alfa Romeo', ZFB: 'Fiat', ZN6: 'Maserati', ZSG: 'Ferrari', ZAC: 'Jeep', ZS1: 'Leapmotor', WMZ: 'Mini', WB5: 'BMW i', WU1: 'Audi', W1A: 'Smart', WEL: 'e.GO', SJA: 'Bentley', SLA: 'Rolls-Royce', SD7: 'Aston Martin', SC6: 'Ineos', SDP: 'MG', SJK: 'Infiniti', SKA: 'Vauxhall', SCR: 'LEVC', TMC: 'Hyundai', TCC: 'Smart', VCF: 'Fisker', YSR: 'Polestar', YH4: 'Fisker', XW8: 'Volkswagen', XW7: 'Toyota', X9L: 'Lada', Y9Z: 'Lada', Y4K: 'Geely', VJR: 'Ligier', VH8: 'Microcar', XP7: 'Tesla', LFZ: 'Leapmotor', L1N: 'XPeng', HJN: 'NIO', HLX: 'Li Auto', LW4: 'Li Auto', HXM: 'Xiaomi', HES: 'Smart', HAC: 'GAC', LNA: 'GAC', LM8: 'Seres', LS6: 'Changan', LS4: 'Changan', LDP: 'Dongfeng', LGJ: 'Dongfeng', LPE: 'BYD', LNN: 'Chery', LUR: 'Chery', LVT: 'Chery', LVU: 'Chery', HJR: 'Jetour', LVX: 'Aiways', LUZ: 'Neta', LFP: 'Hongqi', LFB: 'Hongqi', LSH: 'Maxus', LSF: 'Maxus', LSK: 'Maxus', LK6: 'Wuling', LPA: 'DS', LHM: 'Renault', LVY: 'Volvo', LTP: 'NEVS', LLV: 'Livan', LME: 'Skyworth', LND: 'JMEV', LDN: 'Soueast', LVP: 'DFSK', LVZ: 'DFSK', LH1: 'Haima', LJ8: 'Zotye', KMU: 'Genesis', KPB: 'SsangYong', KL7: 'Chevrolet', KL8: 'Chevrolet', JM3: 'Mazda', JM4: 'Mazda', JM6: 'Mazda', JM7: 'Mazda', JTL: 'Toyota', JTP: 'Toyota', JTG: 'Toyota', JT6: 'Lexus', JT8: 'Lexus', JD1: 'Daihatsu', JD2: 'Daihatsu', JE4: 'Mitsubishi', JMF: 'Mitsubishi', JMP: 'Mitsubishi', JMR: 'Mitsubishi', JST: 'Suzuki', JN3: 'Nissan', '50E': 'Lucid', '7UU': 'Lucid', '7FC': 'Rivian', '7G2': 'Tesla', SFZ: 'Tesla', '7JD': 'Volvo', '7JR': 'Volvo', '7SY': 'Polestar', '7YA': 'Hyundai', '5LM': 'Lincoln', '5UM': 'BMW M', '5N3': 'Infiniti', '5FR': 'Acura', '5KB': 'Honda', '5GA': 'Buick', '7SV': 'Toyota', '7MU': 'Toyota', '50G': 'Karma', '7WA': 'Scout', '98M': 'BMW', '99A': 'Audi', '99J': 'Jaguar Land Rover', '99L': 'BYD', '95P': 'Hyundai', '98R': 'Chery', '8AK': 'Suzuki', '8AN': 'Nissan', '8BC': 'Citroën', '8G1': 'Renault', '8GD': 'Peugeot', '8GG': 'Chevrolet', '9FC': 'Mazda', '93C': 'Chevrolet', '8C3': 'Honda',
};
// codes à 2 caractères (constructeurs qui utilisent beaucoup de 3e caractères différents)
const WMI2 = { WD: 'Mercedes-Benz', W1: 'Mercedes-Benz', WV: 'Volkswagen', VF: 'Constructeur français', JT: 'Toyota', JN: 'Nissan', JH: 'Honda',
  KM: 'Hyundai', KN: 'Kia', SA: 'Constructeur britannique', ZF: 'Fiat', YV: 'Volvo', TM: 'Škoda', '1G': 'General Motors', '1F': 'Ford',
  '2G': 'General Motors', '3G': 'General Motors', '5Y': 'Tesla', LS: 'SAIC', LF: 'FAW' };

// pays d'après le 1er caractère (et le 2e pour l'Europe)
function pays(v){
  const a = v[0], b = v[1];
  if ('12345'.includes(a)) return a === '2' ? 'Canada' : a === '3' ? 'Mexique' : 'États-Unis';
  if (a === '6') return 'Australie'; if (a === '7') return 'Nouvelle-Zélande / États-Unis';
  if (a === '8') return 'Amérique du Sud'; if (a === '9') return 'Brésil / Amérique du Sud';
  if (a === 'H') return 'Chine'; // nouvelle plage chinoise (Xiaomi, Li Auto, NIO…)
  if (a === 'J') return 'Japon'; if (a === 'K') return 'Corée du Sud'; if (a === 'L') return 'Chine';
  if (a === 'M') return 'Inde / Asie du Sud-Est'; if (a === 'N') return b <= 'E' ? 'Iran / Pakistan' : 'Turquie';
  if (a === 'A') return 'Afrique'; if (a === 'S') return b <= 'M' ? 'Royaume-Uni' : b <= 'T' ? 'Allemagne' : 'Pologne';
  if (a === 'T') return b <= 'H' ? 'Suisse' : b <= 'P' ? 'Tchéquie' : b <= 'V' ? 'Hongrie' : 'Portugal';
  if (a === 'U') return b === '5' || b === '6' ? 'Slovaquie' : 'Roumanie';
  if (a === 'V') return b <= 'E' ? 'Autriche' : b <= 'R' ? 'France' : b <= 'W' ? 'Espagne' : 'XYZ012'.includes(b) ? 'France' : 'Croatie / Estonie';
  if (a === 'W') return 'Allemagne'; if (a === 'X') return b >= 'L' && b <= 'R' ? 'Pays-Bas' : b >= 'S' || b <= '9' ? 'Russie / Asie centrale' : b <= 'E' ? 'Bulgarie' : 'Grèce'; if (a === 'Y') return b <= 'E' ? 'Belgique' : b <= 'K' ? 'Finlande' : 'Suède';
  if (a === 'Z') return 'Italie';
  return '';
}

export function lireVin(vin){
  const v = (vin || '').toUpperCase();
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(v)) return { marque: '', pays: '' };
  const usine = { XP7: 'Allemagne' }[v.slice(0, 3)]; // Tesla, usine de Berlin
  return { marque: WMI[v.slice(0, 3)] || WMI2[v.slice(0, 2)] || '', pays: usine || pays(v) };
}

// marques proposées quand le VIN n'est pas lisible (vieilles voitures, certains modèles)
export const MARQUES = ['Alfa Romeo', 'Alpine', 'Audi', 'BMW', 'BYD', 'Chevrolet', 'Citroën', 'Cupra', 'Dacia', 'DS', 'Fiat', 'Ford', 'Genesis', 'Honda', 'Hyundai',
  'Infiniti', 'Isuzu', 'Jaguar', 'Jeep', 'Kia', 'Lada', 'Lancia', 'Land Rover', 'Leapmotor', 'Lexus', 'Maserati', 'Mazda', 'Mercedes-Benz', 'MG', 'Mini', 'Mitsubishi',
  'Nissan', 'Opel', 'Peugeot', 'Polestar', 'Porsche', 'Renault', 'Seat', 'Škoda', 'Smart', 'SsangYong', 'Subaru', 'Suzuki', 'Tesla', 'Toyota', 'Volkswagen', 'Volvo', 'Autre'];
