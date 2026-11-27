// Flatus chemistry, psychophysics and other unnecessarily rigorous numbers.
//
// Sources (real ones, we checked):
//  - Suarez, Springfield & Levitt (1998), Gut 43:100-104 — mean sulfur gas
//    concentrations in human flatus: H2S ~1.06 µmol/L (~26 ppm),
//    methanethiol ~0.21 µmol/L (~5 ppm), dimethyl sulfide ~0.07 µmol/L (~1.7 ppm).
//  - Typical single flatus volume 33–125 mL (Tomlin et al. 1991).
//  - Odour detection thresholds from Nagata (2003), the standard olfactometry table:
//    H2S 0.41 ppb, methanethiol 0.07 ppb (!), dimethyl sulfide 3.0 ppb.
//  - Resting minute ventilation ~7.5 L/min.

export const R = 8.314;
export const MOLAR = { N2: 0.028014, H2: 0.002016, CO2: 0.04401, CH4: 0.01604, O2: 0.032 };
export const AIR_M = 0.02896;
export const T_ROOM = 295.15; // 22 °C
export const T_BODY = 309.65; // 36.5 °C — fresh from the oven
export const P_SEA = 101325;
export const P_CABIN = 75300; // airliner cabin altitude ~8000 ft

export function gasDensity(M, T = T_ROOM, P = P_SEA) {
  return (P * M) / (R * T);
}
export function airDensity(P = P_SEA) {
  return gasDensity(AIR_M, T_ROOM, P);
}
export function molarMass(comp) {
  let m = 0;
  for (const k in comp) m += comp[k] * MOLAR[k];
  return m;
}
export function flatusDensity(comp, P = P_SEA) {
  return gasDensity(molarMass(comp), T_BODY, P);
}

export const DIETS = {
  salad: {
    label: '🥗 Kale salad (smug)',
    h2s: 6,
    comp: { N2: 0.62, H2: 0.12, CO2: 0.18, CH4: 0.04, O2: 0.04 },
  },
  normal: {
    label: '🍝 Average human',
    h2s: 26,
    comp: { N2: 0.59, H2: 0.21, CO2: 0.09, CH4: 0.07, O2: 0.04 },
  },
  burrito: {
    label: '🌯 Bean burrito',
    h2s: 60,
    comp: { N2: 0.38, H2: 0.32, CO2: 0.17, CH4: 0.1, O2: 0.03 },
  },
  eggs: {
    label: '🥚 Eggs & dark beer',
    h2s: 140,
    comp: { N2: 0.42, H2: 0.1, CO2: 0.4, CH4: 0.05, O2: 0.03 },
  },
  thanksgiving: {
    label: '🦃 Thanksgiving leftovers',
    h2s: 320,
    comp: { N2: 0.35, H2: 0.22, CO2: 0.3, CH4: 0.11, O2: 0.02 },
  },
};

export const DELIVERIES = {
  sbd: { label: '🤫 Silent but deadly', duration: 2.6, area: 4.0, pulses: 1, sound: false },
  standard: { label: '💨 Standard issue', duration: 0.9, area: 1.2, pulses: 1, sound: true },
  trumpet: { label: '🎺 Trumpet', duration: 0.45, area: 0.45, pulses: 1, sound: true },
  machinegun: { label: '🔫 Machine gun', duration: 1.6, area: 0.7, pulses: 6, sound: true },
};

export const UNDERWEAR = {
  commando: { label: 'None (commando)', odor: 1.0, spread: 0.0, velocity: 1.0 },
  cotton: { label: 'Cotton boxers', odor: 1.0, spread: 0.03, velocity: 0.55 },
  jeans: { label: 'Cotton + jeans', odor: 0.97, spread: 0.06, velocity: 0.3 },
  charcoal: {
    // Ohge et al. 2005 (Am J Gastroenterol): activated-charcoal underwear
    // removed ~55–90% of sulfur gases. They are real. You can buy them.
    label: 'Activated-charcoal undies',
    odor: 0.12,
    spread: 0.04,
    velocity: 0.5,
  },
};

// Odour thresholds (ppb)
const THRESH = { h2s: 0.41, mt: 0.07, dms: 3.0 };

/** Odour units of *pure* flatus (multiples of detection threshold). */
export function pureOdorUnits(h2sPpm) {
  const mt = h2sPpm * 0.2;
  const dms = h2sPpm * 0.066;
  return (h2sPpm * 1000) / THRESH.h2s + (mt * 1000) / THRESH.mt + (dms * 1000) / THRESH.dms;
}

/**
 * Odour half-life (s). Sulfur odorants are sticky: they adsorb onto fabric, skin and
 * upholstery and slowly oxidise, so the smell fades faster than the gas itself dilutes.
 * Sulfur-rich farts carry more mercaptans/sulfides and saturate surfaces, so they linger.
 */
export function odorHalfLife(h2sPpm) {
  return 12 * Math.pow(Math.max(1, h2sPpm), 0.45);
}

export const BREATH_ML_PER_S = 125; // 7.5 L/min resting
export const AVOGADRO = 6.022e23;
export const MOLAR_VOLUME_ML = 24450;

export function h2sMolecules(inhaledFlatusMl, h2sPpm) {
  return (inhaledFlatusMl / MOLAR_VOLUME_ML) * AVOGADRO * h2sPpm * 1e-6;
}

// Perceived odour levels (OU after nose-blindness)
export const LEVELS = [
  { ou: 0, face: '😌', name: 'blissfully unaware' },
  { ou: 1, face: '🤨', name: 'faint whiff' },
  { ou: 5, face: '😒', name: 'distinct' },
  { ou: 25, face: '🤢', name: 'strong' },
  { ou: 150, face: '🤮', name: 'very strong' },
  { ou: 1000, face: '💀', name: 'eye-watering' },
];
export function levelOf(ou) {
  let l = 0;
  for (let i = 0; i < LEVELS.length; i++) if (ou >= LEVELS[i].ou) l = i;
  return l;
}

export function fmtSci(n) {
  if (n === 0) return '0';
  if (n < 1e4) return n.toFixed(n < 10 ? 2 : 0);
  const e = Math.floor(Math.log10(n));
  const m = n / 10 ** e;
  const words = { 6: 'million', 9: 'billion', 12: 'trillion', 15: 'quadrillion', 18: 'quintillion' };
  const e3 = Math.floor(e / 3) * 3;
  if (words[e3]) return `${(n / 10 ** e3).toFixed(1)} ${words[e3]}`;
  return `${m.toFixed(1)}e${e}`;
}
