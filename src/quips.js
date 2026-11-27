const pick = (a) => a[Math.floor(Math.random() * a.length)];

export const CULPRIT_RELEASE = [
  (n) => `${n} shifts weight slightly. A decision has been made.`,
  (n) => `${n} stares straight ahead with the serenity of a monk.`,
  (n) => `${n} coughs at exactly the wrong moment to cover it.`,
  (n) => `${n} whispers "sorry" to nobody in particular.`,
  (n) => `${n} commits.`,
];

export const DOG_RELEASE = [
  () => `The Dog sighs contentedly. This should worry you.`,
  () => `The Dog looks at you. You look at the dog. Something has changed.`,
];

const REACT = {
  1: [
    (n) => `${n}: "...do you smell that?"`,
    (n) => `${n} sniffs the air like a sommelier.`,
    (n) => `${n}: "Is something burning? No. Not burning."`,
  ],
  2: [
    (n) => `${n}: "Oh no."`,
    (n) => `${n}: "Okay, WHO."`,
    (n) => `${n} slowly turns to look at everyone.`,
    (n) => `${n} breathes through the mouth. Now they can taste it.`,
  ],
  3: [
    (n) => `${n}: "WHAT DID YOU EAT"`,
    (n) => `${n} pulls shirt over nose. It does not help (fabric doesn't filter gases).`,
    (n) => `${n} gags audibly.`,
    (n) => `${n} is reconsidering every relationship in this room.`,
  ],
  4: [
    (n) => `${n}'s eyes are watering. This is a medical event now.`,
    (n) => `${n} has started praying.`,
    (n) => `${n}: "I can SEE it."`,
  ],
  5: [(n) => `${n} has left their body. Their soul is outside, where the air is free.`],
};

const CULPRIT_REACT = [
  (n) => `${n}: "Wow. Someone needs to see a doctor."`,
  (n) => `${n} (suspiciously calm): "Ew, gross."`,
  (n) => `${n}: "Whoever smelt it dealt it."`,
  (n) => `${n} cracks a tiny smile. Then catches themself.`,
];

const DOG_REACT = [() => `The Dog leaves the room with visible disappointment in all of you.`, () => `The Dog sneezes in protest.`];

export function reaction(level, name, { isCulprit, isDog }) {
  if (isDog) return pick(DOG_REACT)();
  if (isCulprit && level <= 3 && Math.random() < 0.7) return pick(CULPRIT_REACT)(name);
  return pick(REACT[Math.min(5, level)] || REACT[1])(name);
}

export function release(name, isDog) {
  return isDog ? pick(DOG_RELEASE)() : pick(CULPRIT_RELEASE)(name);
}

export const ENV_FLAVOR = {
  car: ['🚗 Child locks engaged. Windows controlled by the driver only.', '🎵 The radio plays something upbeat. It feels like mockery.'],
  bed: ['🕒 It is 3:12 AM.', '🌙 Somewhere, a neighbor is sleeping peacefully. Not here.'],
  elevator: ['🎵 Elevator music: a pan-flute cover of a song you used to love.', '🔧 Sign: "Ventilation under maintenance". Dated 2011.'],
  airplane: ['🔔 "Ladies and gentlemen, we\'ve reached our cruising altitude."', '🧑‍✈️ Remaining flight time: 5h 47m.'],
};

export function verdict(peakOu) {
  if (peakOu < 1) return 'Nobody noticed. A perfect crime.';
  if (peakOu < 5) return 'A faint scandal. Deniable.';
  if (peakOu < 25) return 'Noticed. Discussed. Forgiven, eventually.';
  if (peakOu < 150) return 'This will be brought up at holidays for years.';
  if (peakOu < 1000) return 'Friendships have ended over less.';
  return 'Geneva Convention adjacent.';
}
