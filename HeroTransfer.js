// The transfer of CO2 from the carrier to the platform: the hose on its loading arm, the cargo and the fill of the line.
// Units are the units of the site drawing (viewBox -140 0 540 160). The painter changes attributes only, so React does not render.
const HERO_ARM_TIP = { x: 132, y: 86 };        // the hose leaves the loading arm here
const HERO_HOSE_STOWED = { x: 131, y: 119 };   // the free end hangs here while no carrier is connected
const HERO_MANIFOLD = { x: 252, y: 101 };      // the coupling on the carrier, with full tanks and a flat sea
const HERO_SHIP_PIVOT = { x: 270, y: 146 };    // the hull pitches about this point
const HERO_SHIP_RISE = 3.4;                    // an empty carrier floats this much higher

const heroTransferEase = p => { const v = Math.max(0, Math.min(1, p)); return v * v * (3 - 2 * v); };
const heroTransferRound = v => Math.round(v * 100) / 100;

// The cargo falls from full to empty over the injection years.
const heroShipCargo = (year, injectionYears) => (injectionYears > 0 ? Math.max(0, Math.min(1, 1 - year / injectionYears)) : 0);

// Where the coupling of the carrier is: the hull rises as the tanks empty, and it heaves and pitches on the waves.
const heroManifoldAt = ({ cargo = 1, heave = 0, pitch = 0 }) => {
  const a = pitch * Math.PI / 180, dx = HERO_MANIFOLD.x - HERO_SHIP_PIVOT.x, dy = HERO_MANIFOLD.y - HERO_SHIP_PIVOT.y;
  return { x: HERO_SHIP_PIVOT.x + dx * Math.cos(a) - dy * Math.sin(a),
    y: HERO_SHIP_PIVOT.y + dx * Math.sin(a) + dy * Math.cos(a) + heave - HERO_SHIP_RISE * (1 - cargo) };
};

// The hose for one moment. p is 0 for a stowed hose and 1 for a connected hose. The free end swings over in an arc.
// The path starts at the free end, because the CO2 enters there. sway is a slow swing of the slack part in the wind.
const heroHoseShape = ({ p = 0, cargo = 1, heave = 0, pitch = 0, t = 0 }) => {
  const u = heroTransferEase(p), to = heroManifoldAt({ cargo, heave, pitch }), arc = Math.sin(Math.PI * u);
  const swing = (1 - u) * 1.6 * Math.sin(t * 0.9);
  const x = HERO_HOSE_STOWED.x + (to.x - HERO_HOSE_STOWED.x) * u + swing;
  const y = HERO_HOSE_STOWED.y + (to.y - HERO_HOSE_STOWED.y) * u - 16 * arc;
  const sag = 26 * u + 2.2 * u * Math.sin(t * 0.8) - 0.5 * heave * u, sway = u * 2.4 * Math.sin(t * 0.53 + 1);
  const cx = HERO_ARM_TIP.x + (x - HERO_ARM_TIP.x) * 0.3 + sway, cy = HERO_ARM_TIP.y + (y - HERO_ARM_TIP.y) * 0.35 + sag + 4 * (1 - u);
  const ex = x - (x - HERO_ARM_TIP.x) * 0.3 + sway, ey = y - (1 - u) * 10 + sag;
  const r = heroTransferRound;
  return { x: r(x), y: r(y), d: `M${r(x)} ${r(y)}C${r(ex)} ${r(ey)} ${r(cx)} ${r(cy)} ${HERO_ARM_TIP.x} ${HERO_ARM_TIP.y}` };
};
const HERO_HOSE_AT_REST = heroHoseShape({ p: 1 });

// The front of the CO2 on its way down, before the first year of injection. fill runs from 0 to 1 over the whole line.
// Each part of the line has its share: the hose, the deck pipe with the conductor, the water and the well.
const HERO_LINE_PARTS = { hose: [0, 0.3], deck: [0.3, 0.55], water: [0.55, 0.7], well: [0.7, 1] };
const heroLineFill = (fill, part) => {
  const [from, to] = HERO_LINE_PARTS[part];
  return Math.max(0, Math.min(1, (fill - from) / (to - from)));
};
// The dash that shows the filled part of a path with pathLength 1. A drained hose keeps the CO2 at its platform end.
const heroFillDash = (fill, drain = 1) => (drain < 1 ? `0 ${heroTransferRound(1 - drain)} ${heroTransferRound(drain)} 2` : fill < 1 ? `${heroTransferRound(fill)} 2` : undefined);

// The state that the carrier (React) and the wave loop share, and the one painter for both.
const HERO_TRANSFER = { p: 0, cargo: 1, heave: 0, pitch: 0, t: 0 };
const heroTransferPaint = (change, doc = document) => {
  Object.assign(HERO_TRANSFER, change);
  const route = doc.getElementById('site-feed-route'), end = doc.getElementById('site-hose-end');
  if (!route || !end) return;
  const shape = heroHoseShape(HERO_TRANSFER);
  route.setAttribute('d', shape.d);
  end.setAttribute('transform', `translate(${shape.x} ${shape.y})`);
  // The wind rotor turns: its light band goes round the cylinder.
  const band = doc.getElementById('ship-rotor-band');
  if (band) band.setAttribute('transform', `translate(${heroTransferRound(((HERO_TRANSFER.t * 7) % 14) - 7)} 0)`);
};
