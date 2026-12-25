/* =====================================================
   HeroWater - the water band of the hero, from the sea level down to the seabed.
   The band has three layers. Back (z 1): the water, the far seabed with a wreck and the far side of the jacket.
   Live (z 2): a canvas from another component. Front (z 3): the near side of the jacket, the seabed, the wellhead, the pipeline and the sensors.
   The band has its own scale. The rock section below it keeps its own scale.
   ===================================================== */

// ---- hero water helpers
const HERO_SEA_DEPTH = 76; // m, GEBCO 2020 at 57.5° N 2.5° E
// Platform lamps. The numbers are x in site units. The well is at x = 48.
const HERO_WATER_LAMPS = [4, 22, 44, 70, 88, 104];
// Jacket legs at the sea level and at the seabed, in site units.
const HERO_WATER_LEGS = {
  front: [[8, -5], [88, 101]],
  back: [[24, 14], [98, 110]],
};
// The X-braces sit between these levels, in metres.
const HERO_WATER_LEVELS = [0, 18, 40, HERO_SEA_DEPTH];
// x of a leg at the depth z (m). Each leg is a straight line from its top x to its seabed x.
const heroWaterLegX = (leg, z) => leg[0] + (leg[1] - leg[0]) * z / HERO_SEA_DEPTH;

// Small fixed random numbers for the mussels and the scour rock. The same dots appear on every load.
const heroWaterRandom = seed => () => {
  seed = (seed + 0x6D2B79F5) >>> 0;
  let t = seed;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// The X-braces and the horizontals of one jacket face, as one path.
const heroWaterFrame = legs => {
  let d = '';
  HERO_WATER_LEVELS.forEach((z, i) => {
    const x0 = heroWaterLegX(legs[0], z), x1 = heroWaterLegX(legs[1], z);
    if (i) d += `M${x0} ${z}H${x1}`;
    if (i < HERO_WATER_LEVELS.length - 1) {
      const z2 = HERO_WATER_LEVELS[i + 1];
      d += `M${x0} ${z}L${heroWaterLegX(legs[1], z2)} ${z2}M${x1} ${z}L${heroWaterLegX(legs[0], z2)} ${z2}`;
    }
  });
  return d;
};

// The height of the seabed at x percent of the width, in parts of 120 of the band height. The sea moves the sand into long dunes with
// a gentle side and a steep side. Two reefs stand on it. The current digs a hollow around the feet of the jacket, with a low rim.
const HERO_WATER_REEFS = [11.5, 42];
const heroWaterBed = (x, wellXPct) => {
  const dune = (length, phase) => { const p = ((x / length + phase) % 1 + 1) % 1; return p < .72 ? Math.sin(p / .72 * Math.PI / 2) ** 2 : Math.cos((p - .72) / .28 * Math.PI / 2) ** 2; };
  const near = (at, width) => Math.exp(-(((x - at) / width) ** 2));
  const open = 4 + 9 * dune(17, .35) * (.65 + .35 * Math.sin(x / 11)) + 3 * dune(5.3, .1) + 1.2 * dune(1.9, .6)
    + HERO_WATER_REEFS.reduce((sum, at) => sum + 5 * near(at, 5), 0);
  const feet = near(wellXPct + .8, 6.5), rim = near(wellXPct - 8, 2.2) + near(wellXPct + 9.6, 2.2);
  return Math.max(2.5, open * (1 - .82 * feet) + 2.5 * rim);
};
// ---- end hero water helpers

// Round dots are zero-length lines with round caps and a stroke that does not scale. They stay round in a stretched SVG.
const HERO_WATER_DOTS = (() => {
  const dot = (x, y) => `M${x.toFixed(2)} ${y.toFixed(2)}h.01`;
  const rand = heroWaterRandom(5);
  const mussels = { fine: '', coarse: '' };
  for (let i = 0; i < 44; i++) {
    const leg = rand() < 0.5 ? 0 : 1;
    const z = Math.pow(rand(), 1.5) * 24;
    const x = heroWaterLegX(HERO_WATER_LEGS.front[leg], z) + (rand() - 0.5) * 2.4;
    mussels[rand() < 0.6 ? 'fine' : 'coarse'] += dot(x, z);
  }
  // Below the mussels the legs carry anemones and soft corals.
  const growth = { pale: '', warm: '' };
  for (let i = 0; i < 46; i++) {
    const leg = rand() < 0.5 ? 0 : 1, z = 20 + rand() * 54;
    growth[rand() < 0.6 ? 'pale' : 'warm'] += dot(heroWaterLegX(HERO_WATER_LEGS.front[leg], z) + (rand() - 0.5) * 4.4, z);
  }
  const rocks = { fine: '', coarse: '' };
  [...HERO_WATER_LEGS.front, ...HERO_WATER_LEGS.back].forEach(leg => {
    for (let i = 0; i < 9; i++) {
      const dx = (rand() - 0.5) * 2, h = rand();
      const x = leg[1] + dx * 9, y = HERO_SEA_DEPTH - 2.4 - h * (1 - Math.abs(dx)) * 2.4;
      rocks[rand() < 0.55 ? 'fine' : 'coarse'] += dot(x, y);
    }
  });
  return { mussels, growth, rocks };
})();

// The three small tilted shafts of moonlight in the back layer. They are static and very faint.
const HERO_WATER_MOON = [[62, 14], [72, 12], [82, 15]];

// The seabed as a path in a box of 1000 by 30. down moves the line into the sand and flat makes it calmer.
const heroWaterBedLine = (wellXPct, down = 0, flat = 1) => 'M' + Array.from({ length: 251 }, (_, i) =>
  `${i * 4} ${(30 - Math.max(.6, heroWaterBed(i * .4, wellXPct) * flat - down)).toFixed(2)}`).join('L');
// The CSS bottom of an item that stands on the seabed. sink puts its base into the sand.
const heroWaterStand = (x, wellXPct, sink = 1.5) => `calc(var(--hero-water) * ${(heroWaterBed(x, wellXPct) / 120).toFixed(4)} - ${sink}px)`;
// Starfish on the sand: x in percent and the turn in degrees.
const HERO_WATER_STARFISH = [[12, 10], [27.5, 40], [51.5, 25], [59.8, 0], [80.4, 50], [92.6, 15]];

// The wreck of an old steam trawler. It is far away in the haze, so it has two tones and a thin edge of light.
const HeroWaterWreck = ({ style }) => (
  <svg className="hero-water__item hero-water__wreck" viewBox="0 0 126 44" width="126" height="44" fill="none" style={style}>
    <path d="M4 44L1 19Q11 25 27 26L70 30L75 37L85 32L120 36L124 44Z" fill="#17304a" />
    <path d="M37 27V14H54V28.4ZM59 29L61 17H69L69 30Z" fill="#1c3956" />
    <path d="M41 18.5h4M48 18.5h3" stroke="#0a1a2c" strokeWidth="3" />
    <path d="M24 26L19 2M20 8L37 26M19.6 5L3 21M95 33L104 15M104 15L118 35" stroke="#2a4b6b" strokeWidth="1.2" />
    <path d="M1 19Q11 25 27 26L37 27V14H54V28.4L59 29L61 17H69V30L75 37L85 32L120 36" stroke="#6f93b5" strokeOpacity=".6" strokeWidth=".9" strokeLinejoin="round" />
    <path d="M12 36L108 40" stroke="#0a1a2c" strokeOpacity=".6" strokeWidth="1" strokeDasharray="9 7" />
    <path d="M31 26v-3M45 14v-3M91 33v-3M65 17v-2.6" stroke="#c58a74" strokeWidth="1.8" strokeLinecap="round" />
  </svg>
);

// Back layer: water, moon shafts, the far seabed with the wreck, lamp light, and the far side of the jacket.
const HeroWaterBack = React.memo(({ wellXPct, wreckPct }) => {
  const [back0, back1] = HERO_WATER_LEGS.back;
  return (
    <div className="hero-water__back" aria-hidden="true">
      <svg className="hero-water__moon" viewBox="0 0 1000 76" preserveAspectRatio="none" fill="none">
        <defs>
          <linearGradient id="hero-water-moon" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#bed7f0" stopOpacity=".06" /><stop offset="1" stopColor="#bed7f0" stopOpacity="0" />
          </linearGradient>
        </defs>
        {HERO_WATER_MOON.map(([x, w]) => (
          <path key={x} d={`M${x * 10 - 5} 0H${x * 10 + 5}L${x * 10 - 18 + w * 2} 46H${x * 10 - 18 - w * 2}Z`} fill="url(#hero-water-moon)" />
        ))}
      </svg>
      {/* Two rows of low hills behind the scene give the band its depth. */}
      <svg className="hero-water__far" viewBox="0 0 1000 40" preserveAspectRatio="none">
        <path d="M0 22Q70 8 160 16T330 12T480 22T640 10T800 20T1000 9V40H0Z" fill="#12304a" fillOpacity=".75" />
        <path d="M0 30Q90 20 190 27T400 22T560 31T760 21T900 28T1000 22V40H0Z" fill="#0e2438" />
        {/* A nearer dune field, with a little light on its crests. */}
        <path d="M0 27C50 24 78 20 104 19C116 20 124 29 150 29C215 28 262 23 300 20C314 21 322 28 350 29C420 28 470 25 505 22C520 23 530 30 556 30C620 29 668 24 700 21C716 22 724 29 750 30C820 28 860 23 896 19C910 20 922 28 948 28L1000 26V40H0Z" fill="#20333f" />
        <path d="M30 26C66 23 84 20 104 19M220 27C262 24 282 21 300 20M440 27C476 25 492 23 505 22M640 27C676 24 688 22 700 21M810 28C860 23 878 21 896 19" fill="none" stroke="#7f98a4" strokeOpacity=".4" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      <HeroWaterWreck style={{ left: `${wreckPct}%` }} />
      <div className="hero-water__site" style={{ left: `${wellXPct}%` }}>
        <svg viewBox={`-140 0 540 ${HERO_SEA_DEPTH}`} preserveAspectRatio="none" fill="none">
          <defs>
            <linearGradient id="hero-water-lamp" x1="0" y1="0" x2="0" y2="1">
              <stop stopColor="#f0cd8e" stopOpacity=".14" /><stop offset="1" stopColor="#f0cd8e" stopOpacity="0" />
            </linearGradient>
          </defs>
          {/* One warm cone of about 25 m under each platform lamp. */}
          {HERO_WATER_LAMPS.map(x => <path key={x} d={`M${x - 1.5} 0H${x + 1.5}L${x + 11} 25H${x - 11}Z`} fill="url(#hero-water-lamp)" />)}
          <g opacity=".55" stroke="#22364d" vectorEffect="non-scaling-stroke">
            <path d={`M${back0[0]} 0L${back0[1]} ${HERO_SEA_DEPTH}M${back1[0]} 0L${back1[1]} ${HERO_SEA_DEPTH}`} strokeWidth="3" vectorEffect="non-scaling-stroke" />
            <path d={heroWaterFrame(HERO_WATER_LEGS.back)} strokeWidth="1" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
      </div>
    </div>
  );
});

// One sensor lander: a tripod and a dome. The small light blinks with CSS opacity only.
const HeroWaterLander = ({ index, ping = false, style }) => (
  <span className="hero-water__lander" style={{ '--i': index, ...style }}>
    {ping && <span className="hero-water__ping"><svg viewBox="0 0 200 100" preserveAspectRatio="none"><path d="M5.1 75.6A98 98 0 0 1 194.9 75.6" vectorEffect="non-scaling-stroke" /></svg></span>}
    <svg viewBox="0 0 12 10" width="12" height="10">
      <path d="M2 10L6 3.5M10 10L6 3.5M6 10V3.5" stroke="#8fa3b8" strokeWidth=".9" />
      <path d="M3.7 3.5a2.3 2.3 0 0 1 4.6 0Z" fill="#5f7389" />
    </svg>
    <i className="hero-water__light" />
  </span>
);

// Boulders with soft corals and anemones on them. The places are in percent of the width. kind picks the drawing.
const HERO_WATER_BOULDERS = [[7.5, 0, 1], [16.5, 1, 0.8], [30, 1, 1], [43.5, 0, 0.75], [57, 1, 0.9], [62.5, 0, 0.7], [84.5, 0, 0.9], [96, 1, 1.1]];
// Half of the boulders and starfish are left out on phones, where they would hide the sensors and the frame.
const HERO_WATER_WIDE_ONLY = [7.5, 30, 57, 84.5, 12, 27.5, 51.5, 80.4, 92.6];
const heroWaterWide = x => (HERO_WATER_WIDE_ONLY.includes(x) ? ' hero-water__wide' : '');
// The faults change place from visit to visit. An item within 3 % of a sensor is left out, so it never hides the sensor.
const heroWaterClear = (x, f1, f2) => Math.abs(x - f1) > 3 && Math.abs(x - f2) > 3;
const HeroWaterBoulder = ({ kind, wide, style }) => (
  <svg className={`hero-water__item${wide}`} viewBox="0 0 40 24" width="40" height="24" fill="none" style={style}>
    {kind ? <>
      <path d="M3 24Q4 15 12 14Q19 12 23 17Q30 15 34 24Z" fill="#33414f" />
      <path d="M4.5 20Q6 15 12 14Q19 12 23 17" stroke="#7f95a8" strokeOpacity=".55" strokeWidth=".8" />
      <path d="M9 15V10M9 12L7 9.6M9 12.4L11 9.4M16 13V7.6M16 10L13.8 7M16 10.6L18.4 6.8M27 17V13M27 15L25.4 12.6M27 15L28.8 12.4" stroke="#d98f73" strokeWidth="1.5" strokeLinecap="round" />
    </> : <>
      <path d="M5 24Q5 13 15 12Q26 10 31 17Q35 19 36 24Z" fill="#2d3a48" />
      <path d="M6 19Q8 13 15 12Q24 10.4 30 16" stroke="#7f95a8" strokeOpacity=".5" strokeWidth=".8" />
      {/* Plumose anemones: a pale stalk and a crown of thin arms. */}
      <path d="M13 12.4V8.2M21 11.4V6.2M27.5 14V10.6" stroke="#c9b48e" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M13 8.4L9.8 7M13 8.4L10.8 5.2M13 8.4V4.4M13 8.4L15.2 5.2M13 8.4L16.2 7M21 6.4L17.2 4.8M21 6.4L18.4 2.6M21 6.4V1.6M21 6.4L23.6 2.6M21 6.4L24.8 4.8M27.5 10.8L25 9.6M27.5 10.8L25.9 8.2M27.5 10.8V7.6M27.5 10.8L29.1 8.2M27.5 10.8L30 9.6" stroke="#f0e2c4" strokeWidth="1" strokeLinecap="round" />
    </>}
  </svg>
);

// A reef: slabs of old rock with ledges. Soft corals, sponges, a sea fan and anemones live on it and move with the water.
const HeroWaterReef = ({ style }) => (
  <svg className="hero-water__item" viewBox="0 0 128 42" width="128" height="42" fill="none" style={style}>
    <path d="M2 42Q8 33 20 32L30 25L52 23L60 17L84 16L93 23L110 25Q121 31 126 42Z" fill="#273544" />
    <path d="M10 42L16 35L44 33L50 28L78 27L88 32L112 33L120 42Z" fill="#364656" />
    <path d="M26 42L32 38L70 37L80 40L104 39L108 42Z" fill="#475768" />
    <path d="M20 32L30 25L52 23L60 17L84 16L93 23L110 25M16 35L44 33L50 28L78 27L88 32L112 33M32 38L70 37L80 40L104 39" stroke="#a3b8c8" strokeOpacity=".5" strokeWidth=".9" strokeLinejoin="round" />
    <path d="M38 24.500V32M67 17V27M99 24V32M58 28V37M92 33V39" stroke="#121d29" strokeOpacity=".7" strokeWidth="1" />
    <g strokeLinecap="round">
      <path className="hero-bed-sway" d="M70 17V11M70 14Q64 12 63 5M70 13Q67 9 68 2M70 12Q73 8 73 1M70 14Q76 12 78 5M66 10L65 7M75 10L76 7M64.500 8.500L61 7M77 9L80 7" stroke="#c77a92" strokeWidth="1.300" />
      <path className="hero-bed-sway" style={{ '--i': 1 }} d="M37 25V18M37 21L33.500 17M37 21.500L40.500 17M44 24V19.500M44 22L41.800 19.500M44 22L46.500 19" stroke="#dd946f" strokeWidth="2" />
      <path className="hero-bed-sway" style={{ '--i': 2 }} d="M101 25V17M101 17L97 15M101 17L98.500 12.500M101 17V11.500M101 17L103.500 12.500M101 17L105 15M108 26V21M108 21L105.500 19.500M108 21L107.300 18M108 21L110.300 19" stroke="#efe1c2" strokeWidth="1.200" />
      <path className="hero-bed-sway" style={{ '--i': 3 }} d="M22 32V27M22 29.500L19.500 26.500M22 29.500L24.500 26M84 28V23.500M84 26L82 23.500M84 26L86.200 23" stroke="#dd946f" strokeWidth="1.600" />
    </g>
    <path d="M54 23Q53 16 55 15Q58 14 58.500 18.500M88 23Q87 18 89 17.500Q92 17 92 23Z" fill="#c9a860" fillOpacity=".85" />
    <path d="M30 35.500h.01M34 35h.01M39 34.700h.01M61 31h.01M65 30.700h.01M96 36h.01M101 35.500h.01M74 33h.01" stroke="#d9e4ea" strokeOpacity=".7" strokeWidth="1.700" strokeLinecap="round" />
  </svg>
);

// Sea pens stand in the sand like feathers and lean with the water.
const HERO_WATER_PENS = [[25.4, 1], [26.6, .75], [32.8, .9], [57.2, 1], [58.3, .7], [59.2, .85], [81.5, .8], [94.2, 1], [95, .7]];
const HeroWaterPen = ({ index, style }) => (
  <svg className={`hero-water__item${index % 2 ? ' hero-water__wide' : ''}`} viewBox="0 0 14 26" width="14" height="26" fill="none" style={style}>
    <g className="hero-bed-sway" style={{ '--i': index }} strokeLinecap="round">
      <path d="M7 26V4" stroke="#e3c9a6" strokeWidth="1.300" />
      <path d="M7 5L5.500 3M7 5L8.500 3M7 8L4 5M7 8L10 5M7 11L3 7.500M7 11L11 7.500M7 14L3 10.500M7 14L11 10.500M7 17L3.800 14M7 17L10.200 14M7 19.500L5 17.500M7 19.500L9 17.500" stroke="#d99a86" strokeWidth="1.100" />
    </g>
  </svg>
);

// A crab that walks a short way over the sand, stops and goes back.
const HeroWaterCrab = ({ style }) => (
  <span className="hero-water__item" style={style}>
    <svg className="hero-bed-crab" viewBox="0 0 22 12" width="22" height="12" fill="none">
      <path d="M6 8L2.500 11M6.500 9L4.500 12M16 8L19.500 11M15.500 9L17.500 12M8 9.500L7 12M14 9.500L15 12" stroke="#a9603f" strokeWidth="1.100" strokeLinecap="round" />
      <path d="M5 7Q6 3 11 3T17 7Q15 10 11 10T5 7Z" fill="#c4744c" />
      <path d="M5.500 6L2.500 4.500Q1 2.500 3 1.500M16.500 6L19.500 4.500Q21 2.500 19 1.500" stroke="#c4744c" strokeWidth="1.700" strokeLinecap="round" />
      <path d="M9.500 3V1.800M12.500 3V1.800" stroke="#f0dfc4" strokeWidth=".9" strokeLinecap="round" />
    </svg>
  </span>
);

// The wellhead frame on the seabed: a steel roof on four legs, valves and one small light. The pipeline goes through it.
const HeroWaterManifold = ({ style }) => (
  <span className="hero-water__item hero-water__manifold" style={style}>
    <svg viewBox="0 0 64 30" width="64" height="30" fill="none">
      <path d="M4 30L11 7H53L60 30" stroke="#c9a144" strokeWidth="2" strokeLinejoin="round" />
      <path d="M7.5 18.5H56.5M11 7L22 18.5L32 7L42 18.5L53 7" stroke="#c9a144" strokeOpacity=".6" strokeWidth="1" />
      <path d="M11 6.4H53" stroke="#f3dc9a" strokeWidth=".9" />
      <path d="M32 6V1" stroke="#a9bccd" strokeWidth="1" />
      <path d="M20 30V20H27V30M37 30V22H44V30" fill="#31465c" stroke="#8ba0b6" strokeOpacity=".7" strokeWidth=".8" />
      <path d="M23.5 20V15M21 15H26M40.5 22V17M38 17H43" stroke="#a9bccd" strokeWidth="1.1" strokeLinecap="round" />
      <path d="M48 7Q50 3.4 52 7Z" fill="#f0e2c4" /><path d="M14 7V3.6M14 5L12.6 3.2M14 5L15.6 3" stroke="#d98f73" strokeWidth="1.2" strokeLinecap="round" />
    </svg>
    <i className="hero-water__light" style={{ '--i': 1.5 }} />
  </span>
);

// Front layer: the near side of the jacket, the seabed and what stands on it, the sensors and the axis.
const HeroWaterFront = React.memo(({ wellXPct, f1, f2 }) => {
  const [front0, front1] = HERO_WATER_LEGS.front;
  const { mussels, growth, rocks } = HERO_WATER_DOTS;
  const feet = [...HERO_WATER_LEGS.front, ...HERO_WATER_LEGS.back].map(leg => leg[1]);
  const stand = (x, sink) => heroWaterStand(x, wellXPct, sink), frame = wellXPct + 0.62 * (100 - wellXPct);
  return (
    <div className="hero-water__front" aria-hidden="true">
      {/* The pipeline goes under some of the dunes and is open in the hollows between them. */}
      <div className="hero-water__line" style={{ left: `calc(${wellXPct}% + var(--hero-site-w) * ${((front1[1] - 48) / 540).toFixed(4)})` }} />
      {/* The seabed: dunes with older layers of sand inside them. */}
      <svg className="hero-water__sand" viewBox="0 0 1000 30" preserveAspectRatio="none" fill="none">
        <defs>
          <linearGradient id="hero-water-sand" gradientUnits="userSpaceOnUse" x1="0" y1="8" x2="0" y2="30">
            <stop stopColor="#8a7856" /><stop offset=".55" stopColor="#5f543f" /><stop offset="1" stopColor="#3f3a31" />
          </linearGradient>
        </defs>
        <path d={`${heroWaterBedLine(wellXPct)}V30H0Z`} fill="url(#hero-water-sand)" />
        <path d={`${heroWaterBedLine(wellXPct, 1, .55)}V30H0Z`} fill="#2f2c27" fillOpacity=".45" />
        <g vectorEffect="non-scaling-stroke">
          <path d={heroWaterBedLine(wellXPct)} stroke="#cdb98c" strokeOpacity=".85" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
          <path d={heroWaterBedLine(wellXPct, 2.4)} stroke="#cdb98c" strokeOpacity=".32" strokeWidth="1" strokeDasharray="3 4 5 6 2 5" vectorEffect="non-scaling-stroke" />
          <path d={heroWaterBedLine(wellXPct, 5)} stroke="#cdb98c" strokeOpacity=".2" strokeWidth="1" strokeDasharray="6 9 3 7" vectorEffect="non-scaling-stroke" />
        </g>
      </svg>
      <div className="hero-water__site" style={{ left: `${wellXPct}%` }}>
        <svg viewBox={`-140 0 540 ${HERO_SEA_DEPTH}`} preserveAspectRatio="none" fill="none">
          <defs>
            <linearGradient id="hero-water-edge" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={HERO_SEA_DEPTH}>
              <stop stopColor="#96b4d6" stopOpacity=".45" /><stop offset="1" stopColor="#96b4d6" stopOpacity=".05" />
            </linearGradient>
          </defs>
          <g strokeLinecap="butt">
            <path d={heroWaterFrame(HERO_WATER_LEGS.front)} stroke="#26384f" strokeWidth="1.5" vectorEffect="non-scaling-stroke" />
            <path d={`M${front0[0]} 0L${front0[1]} ${HERO_SEA_DEPTH}M${front1[0]} 0L${front1[1]} ${HERO_SEA_DEPTH}`} stroke="#1c2d42" strokeWidth="5" vectorEffect="non-scaling-stroke" />
            <path d={`M${front0[0] + 1} 0L${front0[1] + 1} ${HERO_SEA_DEPTH}M${front1[0] + 1} 0L${front1[1] + 1} ${HERO_SEA_DEPTH}`} stroke="url(#hero-water-edge)" strokeWidth=".7" vectorEffect="non-scaling-stroke" />
            {/* The well conductor at x = 48, with a clamp at 18 m and at 40 m. */}
            <path d={`M48 0V${HERO_SEA_DEPTH}`} stroke="#33475f" strokeWidth="2.4" vectorEffect="non-scaling-stroke" />
            <path d="M45 18H51M45 40H51" stroke="#6d86a4" strokeWidth="1.1" vectorEffect="non-scaling-stroke" />
          </g>
          <g strokeLinecap="round" vectorEffect="non-scaling-stroke">
            <path d={mussels.fine} stroke="rgba(96,124,112,.85)" strokeWidth="1.1" vectorEffect="non-scaling-stroke" />
            <path d={mussels.coarse} stroke="rgba(96,124,112,.85)" strokeWidth="1.7" vectorEffect="non-scaling-stroke" />
            <path d={growth.pale} stroke="rgba(232,218,188,.85)" strokeWidth="2.1" vectorEffect="non-scaling-stroke" />
            <path d={growth.warm} stroke="rgba(214,136,104,.85)" strokeWidth="2.3" vectorEffect="non-scaling-stroke" />
            <path d={rocks.fine} stroke="#4c5666" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
            <path d={rocks.coarse} stroke="#4c5666" strokeWidth="2.6" vectorEffect="non-scaling-stroke" />
            {/* Short piles under the front feet. */}
            <path d={`M${feet[0]} ${HERO_SEA_DEPTH}v8M${feet[1]} ${HERO_SEA_DEPTH}v8`} stroke="rgba(27,39,56,.75)" strokeWidth="3.5" strokeLinecap="butt" vectorEffect="non-scaling-stroke" />
          </g>
        </svg>
        {/* The third lander stands 26 px right of the right front foot. */}
        <HeroWaterLander index={2} style={{ left: `calc(${((front1[1] + 140) / 540 * 100).toFixed(3)}% + 26px)`, bottom: stand(wellXPct + 6.5) }} />
      </div>
      <div className="hero-water__bed" />
      {HERO_WATER_REEFS.map((x, i) => <HeroWaterReef key={x} style={{ left: `${x}%`, bottom: stand(x, 5), '--s': i ? 1 : .8, '--f': i ? 1 : -1 }} />)}
      {HERO_WATER_PENS.map(([x, size], i) => heroWaterClear(x, f1, f2) && <HeroWaterPen key={x} index={i} style={{ left: `${x}%`, bottom: stand(x), '--s': size }} />)}
      <HeroWaterCrab style={{ left: '36%', bottom: stand(36, 2), '--s': .62 }} />
      {HERO_WATER_BOULDERS.map(([x, kind, size], i) => heroWaterClear(x, f1, f2) && <HeroWaterBoulder key={x} kind={kind} wide={heroWaterWide(x)} style={{ left: `${x}%`, bottom: stand(x, 2.5), '--s': size, '--f': i % 3 ? 1 : -1 }} />)}
      <HeroWaterManifold style={{ left: `${frame.toFixed(2)}%`, bottom: stand(frame, 3) }} />
      {HERO_WATER_STARFISH.map(([x, turn]) => heroWaterClear(x, f1, f2) && <svg key={x} className={`hero-water__star${heroWaterWide(x)}`} viewBox="-5 -5 10 10" width="8" height="8" style={{ left: `${x}%`, bottom: stand(x, 4) }}>
        <path d="M0 -4.6L1 -1.2L4.4 -1.4L1.7 .8L2.8 4L0 2.1L-2.8 4L-1.7 .8L-4.4 -1.4L-1 -1.2Z" fill="#e08a5a" transform={`rotate(${turn})`} />
      </svg>)}
      <HeroWaterLander index={0} style={{ left: `calc(${f1}% + 10px)`, bottom: stand(f1 + .7) }} />
      <HeroWaterLander index={1} ping style={{ left: `calc(${f2}% + 10px)`, bottom: stand(f2 + .7) }} />
      {/* The band's own axis. The rule goes on from the sea level to the seabed. */}
      <span className="hero-water__rule" />
      <span className="hero-water__tick" />
      <span className="hero-water__depth">{HERO_SEA_DEPTH} m</span>
    </div>
  );
});

// The CO₂ in the conductor between the sea level and the seabed. The platform pipe ends at the sea level and the well
// starts at the seabed, so this part closes the gap. It follows the same flow phase and the same shut-in dim as both.
const HeroWaterPipe = ({ wellXPct, flow, dim, fill }) => (
  <div className="hero-water__pipe" aria-hidden="true">
    <div className="hero-water__site" style={{ left: `${wellXPct}%` }}>
      <svg viewBox={`-140 0 540 ${HERO_SEA_DEPTH}`} preserveAspectRatio="none" fill="none">
        <defs>
          <linearGradient id="hero-water-flow" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="31" spreadMethod="repeat"
            gradientTransform={`translate(0 ${flow || 0})`}>
            <stop stopColor="#fff" stopOpacity="0" /><stop offset=".72" stopColor="#fff" stopOpacity=".9" /><stop offset=".86" stopColor="#fff" stopOpacity="0" /><stop offset="1" stopColor="#fff" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g className="hero-well__flow" style={heroShutStyle(dim)}>
          <path d={`M48 0V${HERO_SEA_DEPTH * fill}`} className="hero-well__co2" strokeWidth="2.4" vectorEffect="non-scaling-stroke" style={heroShutCore(dim)} />
          {dim < 1 && <path d={`M48 0V${HERO_SEA_DEPTH * fill}`} className="hero-well__pulse" strokeWidth="2.4" stroke="url(#hero-water-flow)"
            vectorEffect="non-scaling-stroke" opacity={Math.round((1 - dim) * 100) / 100} />}
        </g>
      </svg>
    </div>
  </div>
);

// The band. Only the CO₂ in the conductor changes between frames.
const HeroWater = ({ geology, faults, flow = null, dim = 0, fill = 1 }) => {
  const [f1, f2] = faults.map(fault => fault.top.x / 10);
  return (
    <>
      <HeroWaterBack wellXPct={geology.wellXPct} wreckPct={(f1 + f2) / 2} />
      <HeroWaterFront wellXPct={geology.wellXPct} f1={f1} f2={f2} />
      {flow !== null && fill > 0 && <HeroWaterPipe wellXPct={geology.wellXPct} flow={flow} dim={dim} fill={fill} />}
    </>
  );
};
