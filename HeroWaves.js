// HeroWaves.js - the sea state of the hero. The sea strip, the water line and the carrier use the same model.
// The live wave height and mean period (HeroWeather.js) set a JONSWAP spectrum, the usual spectrum for the North Sea.
// Many small waves with random phases add up, so high waves come in sets with calm water between them.
// On top, the sea state itself changes slowly (heroWaveMood). That part is illustrative and not measured.
// The functions are pure. HeroSea.jsx also sends them to its worker as text, so they use no other code.

const heroWaveRandom = seed => () => {
  seed = (seed + 0x6D2B79F5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// The wave number (1/m) for the angular speed w (rad/s) in 76 m of water: w^2 = g k tanh(k d).
const heroWaveNumber = w => {
  let k = w * w / 9.81;
  for (let i = 0; i < 12; i++) k = (k + w * w / (9.81 * Math.tanh(k * 76))) / 2;
  return k;
};

// The waves of one sea state. height is the significant height (m) and period is the mean period (s).
// a: amplitude (m), w: rad/s, k: 1/m, phase: rad, turn: the angle from the main direction (rad). The longest wave is first.
// The sum of a^2 / 2 is (height / 4)^2, which is the definition of the significant height.
const heroWaveSpectrum = (height, period, count, reach = 4.2, seed = 11) => {
  const random = heroWaveRandom(seed), peak = 2 * Math.PI / (1.2 * period), low = 0.72, ratio = Math.pow(reach / low, 1 / count);
  const waves = Array.from({ length: count }, (_, i) => {
    const r = low * Math.pow(ratio, i + 0.15 + 0.7 * random()), width = r < 1 ? 0.07 : 0.09;
    const energy = Math.pow(r, -5) * Math.exp(-1.25 * Math.pow(r, -4)) * Math.pow(3.3, Math.exp(-Math.pow((r - 1) / width, 2) / 2));
    // Short waves spread more to the sides than long waves.
    const turn = (random() + random() - 1) * Math.min(1.3, 0.75 + 0.3 * Math.abs(r - 1));
    return { a: Math.sqrt(energy * r * (ratio - 1)), w: r * peak, k: heroWaveNumber(r * peak), phase: 2 * Math.PI * random(), turn };
  });
  const rms = Math.sqrt(waves.reduce((sum, wave) => sum + wave.a * wave.a / 2, 0));
  return waves.map(wave => ({ ...wave, a: wave.a / rms * height / 4 }));
};

// The slow change of the sea, as a factor on the live wave height: about 0.6 in a calm spell and 1.5 in a rough one.
// seconds is the clock time, so the sea strip and the water line change together.
const heroWaveMood = seconds => Math.exp(0.29 * Math.sin(2 * Math.PI * seconds / 83) + 0.17 * Math.sin(2 * Math.PI * seconds / 139 + 1.3));
