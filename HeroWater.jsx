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
      const x = leg[1] + dx * 9, y = HERO_SEA_DEPTH - 0.9 - h * (1 - Math.abs(dx)) * 2.4;
      rocks[rand() < 0.55 ? 'fine' : 'coarse'] += dot(x, y);
    }
  });
  return { mussels, growth, rocks };
})();

// The three small tilted shafts of moonlight in the back layer. They are static and very faint.
const HERO_WATER_MOON = [[62, 14], [72, 12], [82, 15]];

// The top line of the sand: low waves in a 1000 by 12 box.
const HERO_WATER_SAND = 'M0 7Q40 4 88 6T170 5T262 8T340 4T430 7T520 5T610 8T700 6T790 7T880 4T950 6T1000 5';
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
  return (
    <div className="hero-water__front" aria-hidden="true">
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
        <HeroWaterLander index={2} style={{ left: `calc(${((front1[1] + 140) / 540 * 100).toFixed(3)}% + 26px)` }} />
      </div>
      {/* The seabed: low sand waves, with the line of the rock section under them. */}
      <svg className="hero-water__sand" viewBox="0 0 1000 12" preserveAspectRatio="none" fill="none">
        <path d={HERO_WATER_SAND + 'V12H0Z'} fill="#4a4338" />
        <path d={HERO_WATER_SAND} stroke="#a08f6d" strokeOpacity=".8" strokeWidth="1" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="hero-water__bed" />
      <div className="hero-water__line" style={{ left: `calc(${wellXPct}% + var(--hero-site-w) * ${((front1[1] - 48) / 540).toFixed(4)})` }} />
      {HERO_WATER_BOULDERS.map(([x, kind, size], i) => heroWaterClear(x, f1, f2) && <HeroWaterBoulder key={x} kind={kind} wide={heroWaterWide(x)} style={{ left: `${x}%`, '--s': size, '--f': i % 3 ? 1 : -1 }} />)}
      <HeroWaterManifold style={{ left: `${(wellXPct + 0.62 * (100 - wellXPct)).toFixed(2)}%` }} />
      {HERO_WATER_STARFISH.map(([x, turn]) => heroWaterClear(x, f1, f2) && <svg key={x} className={`hero-water__star${heroWaterWide(x)}`} viewBox="-5 -5 10 10" width="8" height="8" style={{ left: `${x}%` }}>
        <path d="M0 -4.6L1 -1.2L4.4 -1.4L1.7 .8L2.8 4L0 2.1L-2.8 4L-1.7 .8L-4.4 -1.4L-1 -1.2Z" fill="#e08a5a" transform={`rotate(${turn})`} />
      </svg>)}
      <div className="hero-water__ripples" />
      <HeroWaterLander index={0} style={{ left: `calc(${f1}% + 10px)` }} />
      <HeroWaterLander index={1} ping style={{ left: `calc(${f2}% + 10px)` }} />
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
