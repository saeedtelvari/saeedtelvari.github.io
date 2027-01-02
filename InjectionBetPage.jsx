// InjectionBetPage.jsx: the page of "The injection bet" (injection-bet.html).
// The rules and the physics are in injection-bet-engine.js (global InjectionBet).
// Every top-level name starts with ib, Ib or IB_, because the page shares the global scope with bundle.js.

const { useState, useEffect, useMemo, useRef, useCallback } = React;


const IB_STORE = 'injection-bet-v2';
const IB_RULES = 2;                  // a stored game from older rules does not open
const IB_STAKE = 0.5;
const IB_RUN_MS = 4000;
const IB_LINES = 24;
// The log scale of the data rows: each row covers the same ratio, so the widths of the bands compare.
const IB_BAND_SPAN = 1.25;

const ibReduced = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const ibClamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ibNum = v => (Math.abs(v) >= 10 ? Math.round(v).toLocaleString('en-US') : String(Math.round(v * 10) / 10));
// Three digits, so a product of shown numbers agrees with the shown result.
const ibSig = v => Number(v.toPrecision(3)).toLocaleString('en-US');
const ibVolume = v => (v >= 999500 ? `${ibSig(v / 1e6)} million m³` : `${ibNum(Math.round(v / 1000) * 1000)} m³`);
const ibSigned = v => `${v >= 0 ? '+' : '−'}${Math.abs(v)}`;
// How strong the water colour is at a part of the pressure limit.
const ibWet = press => 0.34 + 0.56 * ibClamp(press, 0, 1);
const ibYearOf = t => Math.max(1, Math.ceil(t - 1e-6));
const ibSeedFromAddress = () => {
  const text = new URLSearchParams(window.location.search).get('game');
  return text && /^\d{1,10}$/.test(text) ? Number(text) : null;
};
const ibDateText = (seed, year) => {
  const text = String(seed);
  const date = new Date(Date.UTC(+text.slice(0, 4), +text.slice(4, 6) - 1, +text.slice(6, 8)));
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC', ...(year ? { year: 'numeric' } : {}) });
};
const ibLink = seed => `${window.location.origin}${window.location.pathname}?game=${seed}`;
// This device keeps the actions of the open game and the first result of the day. The engine gives the same game for
// the same actions, so a refresh of the page goes on with the same game. The page works without storage.
const ibRead = () => {
  try { return JSON.parse(window.localStorage.getItem(IB_STORE)) || {}; } catch (error) { return {}; }
};
const ibWrite = change => {
  try { window.localStorage.setItem(IB_STORE, JSON.stringify({ ...ibRead(), ...change })); } catch (error) { /* no storage */ }
};
// Plays the stored actions again. Returns the last result when the player did not leave it yet.
const ibReplay = (game, seed) => {
  const { rules, log, seed: stored } = ibRead();
  const done = [];
  let result = null;
  if (rules !== IB_RULES || stored !== seed || !Array.isArray(log)) return { done, result };
  try {
    log.forEach(action => {
      if (typeof action === 'string') { if (!game.test(action)) throw new Error('clue'); }
      else if (Array.isArray(action)) { result = game.bet({ rate: action[0], years: action[1], stake: action[2] }); if (!result) throw new Error('bet'); }
      else { if (!game.next()) throw new Error('next'); result = null; }
      done.push(action);
    });
  } catch (error) { return { done: [], result: null, broken: true }; }
  return { done, result };
};
const ibCopy = (text, done) => {
  const ask = () => window.prompt('Copy this text', text);
  if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, ask);
  else ask();
};

const ibVerdict = (held, chance) => {
  if (chance >= 0.7) return held ? 'Good bet, and it held.' : 'Good bet, bad luck.';
  if (!held) return chance < 0.5 ? 'Bad odds, and it cracked.' : 'Weak odds, and it cracked.';
  return chance < 0.5 ? 'Lucky: most of these fields crack.' : 'Lucky: the odds were weak.';
};

// ---- size of an element
const ibUseSize = () => {
  const ref = useRef(null);
  const [size, setSize] = useState([0, 0]);
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const read = () => setSize(old => {
      const next = [Math.round(node.clientWidth), Math.round(node.clientHeight)];
      return old[0] === next[0] && old[1] === next[1] ? old : next;
    });
    read();
    if (typeof ResizeObserver !== 'function') return undefined;
    const watch = new ResizeObserver(read);
    watch.observe(node);
    return () => watch.disconnect();
  }, []);
  return [ref, size];
};

// Moves a set of numbers to new values in a short time. It draws nothing when nothing changes.
const ibUseTween = (target, ms) => {
  const [now, setNow] = useState(target);
  const from = useRef(target);
  const key = JSON.stringify(target);
  useEffect(() => {
    const start = from.current;
    if (JSON.stringify(start) === key) return undefined;
    if (ibReduced()) { from.current = target; setNow(target); return undefined; }
    let frame = 0;
    let first = null;
    const step = stamp => {
      if (first === null) first = stamp;
      const p = Math.min(1, (stamp - first) / ms);
      const e = 1 - Math.pow(1 - p, 3);
      const next = {};
      Object.keys(target).forEach(name => { next[name] = start[name] + (target[name] - start[name]) * e; });
      from.current = next;
      setNow(next);
      if (p < 1) frame = window.requestAnimationFrame(step);
    };
    frame = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(frame);
  }, [key]);
  return now;
};

// ---- the section through the rock
const IB_DIP = 0.34;               // sideways step of a fault for each step down
const ibWidthShare = area => 0.17 + 0.5 * ibClamp((Math.sqrt(area) - 1.6) / 7.4, 0, 1);
const ibThickShare = net => 0.085 + 0.21 * ibClamp(net / 130, 0, 1);

// A bed boundary: a level with a small natural wave and a small dip.
const ibWave = (x, k) => 2.2 * Math.sin(x / (97 + 13 * k) + 1.7 * k) + 1.1 * Math.sin(x / (31 + 5 * k) + 4.1 * k);
const ibEdgeAt = (width, level, k, x) => [x, level + ibWave(x, k) + (x / width - 0.5) * 9];
const ibEdge = (width, level, k, from = 0, to = width) => {
  const points = [ibEdgeAt(width, level, k, from)];
  const step = Math.max(12, width / 90);
  for (let x = (Math.floor(from / step) + 1) * step; x < to; x += step) points.push(ibEdgeAt(width, level, k, x));
  points.push(ibEdgeAt(width, level, k, to));
  return points;
};
const ibLinePath = points => `M${points.map(p => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}`;
const ibBand = (top, bottom) => `${ibLinePath(top.concat(bottom.slice().reverse()))}Z`;

const IB_BEDS = [
  // name, lower edge as a part of the depth, colour, pattern
  ['soil', 0.085, '#d5d3bd', 'marl'],
  ['lime1', 0.215, '#e2e0cf', 'brick'],
  ['red', 0.245, '#c79a80', 'fine'],
  ['shale1', 0.35, '#b4bcb6', 'dash'],
  ['marl', 0.45, '#c3cbb6', 'marl'],
  ['seal', 0.6, '#9aa7a6', 'dash'],
];

// The rock that never changes its form. The section shows it three times, for the block and for both sides, and a clue
// only moves these parts. So the browser does not build the paths again while an edge moves.
const IbBeds = React.memo(({ width, height, top, depth, sandTop }) => {
  // The ground does not move with the faults. All beds end at the ground line, so the first bed goes on above it.
  let above = ibEdge(width, top - depth * 0.4, 0);
  const beds = IB_BEDS.map(([name, level, colour, pattern], i) => {
    const below = ibEdge(width, name === 'seal' ? sandTop : top + level * depth, i + 1);
    const d = ibBand(above, below);
    above = below;
    return (
      <g key={name}>
        <path d={d} fill={colour} />
        <path d={d} fill={`url(#ibet-${pattern})`} />
        <path d={ibLinePath(below)} className={name === 'seal' ? 'ibet-bedline ibet-bedline--strong' : 'ibet-bedline'} />
      </g>
    );
  });
  const deep = [[0, height + depth], [width, height + depth]];
  const sand = ibBand(above, deep);
  const base = ibEdge(width, sandTop, 8);
  const under = ibEdge(width, sandTop + 0.1 * depth, 9);
  return (
    <defs>
      <pattern id="ibet-dash" width="22" height="10" patternUnits="userSpaceOnUse"><path d="M1 2.5h9M13 7.5h7" className="ibet-mark" /></pattern>
      <pattern id="ibet-brick" width="30" height="18" patternUnits="userSpaceOnUse"><path d="M0 .5h30M0 9.5h30M8 .5v9M23 9.5v9" className="ibet-mark ibet-mark--pale" /></pattern>
      <pattern id="ibet-marl" width="34" height="13" patternUnits="userSpaceOnUse"><path d="M2 3.5h13M19 9.5h11" className="ibet-mark ibet-mark--pale" /></pattern>
      <pattern id="ibet-fine" width="18" height="5" patternUnits="userSpaceOnUse"><path d="M0 2.5h14" className="ibet-mark ibet-mark--pale" /></pattern>
      <clipPath id="ibet-ground"><path d={ibBand(ibEdge(width, top, 0), [[0, height + 10], [width, height + 10]])} /></clipPath>
      {/* the beds above the sand, and the sand itself without a base */}
      <g id="ibet-upper">
        <path d={sand} fill="#dfc08a" />
        <path d={sand} fill="url(#ibet-dots)" />
        {beds}
      </g>
      {/* the beds below the sand, drawn as if the sand had no thickness */}
      <g id="ibet-lower">
        <path d={ibBand(base, under)} fill="#a9b3ae" />
        <path d={ibBand(base, under)} fill="url(#ibet-dash)" />
        <path d={ibBand(under, deep)} fill="#d9d8c6" />
        <path d={ibBand(under, deep)} fill="url(#ibet-brick)" />
        <path d={ibLinePath(under)} className="ibet-bedline" />
        <path d={ibLinePath(base)} className="ibet-bedline ibet-bedline--strong" />
      </g>
    </defs>
  );
});

const IbCracks = ({ x, y, reach }) => {
  const paths = useMemo(() => [-162, -112, -64, -18, 24, 158, 206].map((angle, i) => {
    let px = 0;
    let py = 0;
    let d = 'M0 0';
    for (let k = 1; k <= 6; k++) {
      const a = (angle + 26 * Math.sin(i * 7.3 + k * 2.9)) * Math.PI / 180;
      const step = (0.55 + 0.45 * Math.abs(Math.sin(i * 3.1 + 1))) / 6;
      px += Math.cos(a) * step;
      py += Math.sin(a) * step;
      d += `L${px.toFixed(3)} ${py.toFixed(3)}`;
      if (k === 3) d += `l${(Math.cos(a + 0.8) * 0.12).toFixed(3)} ${(Math.sin(a + 0.8) * 0.12).toFixed(3)}M${px.toFixed(3)} ${py.toFixed(3)}`;
    }
    return d;
  }), []);
  return (
    <g className="ibet-cracks" transform={`translate(${x} ${y}) scale(${reach})`}>
      {paths.map((d, i) => <path key={i} d={d} pathLength="1" strokeWidth={1.1 / reach} />)}
    </g>
  );
};

const IB_GAUGE = 0.84;              // the place of the limit on the gauge

// state: { area, areaLow, areaHigh, net, netLow, netHigh, porosity, perm, limitWide }
// flow: null before the bet, then { fill (used part of the room), press (part of the limit), years, endYear, curve }
// run: null, or { ms, cracked } while the years pass. The water and the gauge are boxes that only move, change their size
// or their opacity, so the browser runs the whole animation without a new drawing and without this script.
const IbSection = React.memo(({ state, flow, run, label }) => {
  const [ref, [width, height]] = ibUseSize();
  const s = ibUseTween(state, 700);
  const waterRef = useRef(null);
  const pressRef = useRef(null);
  const yearRef = useRef(null);
  const ms = run ? run.ms : 0;
  const ready = width > 0 && height > 0;
  React.useLayoutEffect(() => {
    if (!ms || !ready || !flow) return undefined;
    const all = { duration: ms, easing: 'linear', fill: 'both' };
    const moves = [
      waterRef.current.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], all),
      waterRef.current.animate(flow.curve.map(([offset, press]) => ({ offset, opacity: ibWet(press) })), all),
      pressRef.current.animate(flow.curve.map(([offset, press]) => ({ offset, transform: `translateY(${100 - 100 * press}%)` })), all),
    ];
    let shown = '';
    const clock = window.setInterval(() => {
      const part = Math.min(1, (moves[0].currentTime || 0) / ms);
      const text = `year ${ibYearOf(part * flow.endYear)} of ${flow.years}`;
      if (text !== shown && yearRef.current) { shown = text; yearRef.current.textContent = text; }
      if (part === 1) window.clearInterval(clock);
    }, 50);
    return () => { window.clearInterval(clock); moves.forEach(move => move.cancel()); };
  }, [ms, ready, flow]);

  let drawing = null;
  if (ready) {
    const narrow = width < 700;
    const top = narrow ? 30 : ibClamp(height * 0.2, 56, 84);
    const depth = height - top;
    const share = area => ibWidthShare(area) * (narrow ? 1.15 : 1);
    const blockWidth = width * share(s.area);
    const soft = width * Math.max(0, share(s.areaHigh) - share(s.areaLow)) / 2;
    const thick = depth * ibThickShare(s.net);
    const thickLow = depth * ibThickShare(s.netLow);
    const thickHigh = depth * ibThickShare(s.netHigh);
    const sandTop = top + depth * 0.6;
    const mid = width / 2;
    const yMid = sandTop + thick / 2;
    const faultX = (side, y) => mid + side * (blockWidth / 2 + (y - yMid) * IB_DIP);
    const strip = (side, from, to) => {
      const low = top - 30;
      const high = height + 10;
      return `M${faultX(side, low) + side * from} ${low}L${faultX(side, low) + side * to} ${low}L${faultX(side, high) + side * to} ${high}L${faultX(side, high) + side * from} ${high}Z`;
    };
    const length = Math.hypot(1, IB_DIP);
    const across = side => {
      const nx = side / length;
      const ny = -IB_DIP / length;
      const half = Math.max(soft, 0.5) / length;
      return { x1: faultX(side, yMid) - nx * half, y1: yMid - ny * half, x2: faultX(side, yMid) + nx * half, y2: yMid + ny * half };
    };
    const core = inner => `M${faultX(-1, top - 30) + inner} ${top - 30}L${faultX(1, top - 30) - inner} ${top - 30}L${faultX(1, height + 10) - inner} ${height + 10}L${faultX(-1, height + 10) + inner} ${height + 10}Z`;
    const drop = [Math.max(thickHigh * 1.05, depth * 0.17), Math.max(thickHigh * 0.8, depth * 0.11)];
    const clipSide = side => `M${faultX(side, -20)} -20L${side < 0 ? -20 : width + 20} -20L${side < 0 ? -20 : width + 20} ${height + 20}L${faultX(side, height + 20)} ${height + 20}Z`;
    const sharp = soft <= 2;
    const wideBase = thickHigh - thickLow >= 2;
    const wellTop = top + ibWave(mid, 0);
    const gauge = { x: mid + (narrow ? 11 : 16), base: sandTop - 8, top: top + (narrow ? 8 : 20) };
    const gaugeHeight = gauge.base - gauge.top;
    const limitY = gauge.base - gaugeHeight * IB_GAUGE;
    const cracked = flow && flow.press === 1 && (!run || run.cracked);

    // Water: the used part of the room. The front is soft when the rock lets water through badly.
    const half = flow ? blockWidth / 2 * ibClamp(flow.fill, 0, 1) : 0;
    const front = ibClamp(70 / Math.sqrt(s.perm), 5, 34) * ibClamp(half / 40, 0.2, 1);
    const reach = half + front;
    const unused = blockWidth / 2 - reach;
    const sandOutline = () => ibBand(
      ibEdge(width, sandTop, 6, faultX(-1, sandTop), faultX(1, sandTop)),
      ibEdge(width, sandTop + thick, 8, faultX(-1, sandTop + thick), faultX(1, sandTop + thick)),
    );
    drawing = (
      <React.Fragment>
        <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
          <IbBeds width={width} height={height} top={top} depth={depth} sandTop={sandTop} />
          <defs>
            <pattern id="ibet-dots" width="11" height="9" patternUnits="userSpaceOnUse">
              <circle cx="2.6" cy="2.4" r={ibClamp(0.45 + s.porosity / 17, 0.8, 2.3)} className="ibet-mark-sand" />
              <circle cx="8.1" cy="6.9" r={ibClamp(0.45 + s.porosity / 17, 0.8, 2.3)} className="ibet-mark-sand" />
            </pattern>
            {!sharp && [-1, 1].map(side => (
              <React.Fragment key={side}>
                <linearGradient id={`ibet-edge${side}`} gradientUnits="userSpaceOnUse" {...across(side)}>
                  <stop offset="0" stopColor="#fff" />
                  <stop offset="1" stopColor="#000" />
                </linearGradient>
                <linearGradient id={`ibet-smear${side}`} gradientUnits="userSpaceOnUse" {...across(side)}>
                  <stop offset="0" stopColor="#22323a" stopOpacity="0" />
                  <stop offset=".5" stopColor="#22323a" stopOpacity=".36" />
                  <stop offset="1" stopColor="#22323a" stopOpacity="0" />
                </linearGradient>
              </React.Fragment>
            ))}
            {sharp ? <clipPath id="ibet-block"><path d={core(0)} /></clipPath> : (
              <mask id="ibet-block" maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={height + 20}>
                <path d={core(soft)} fill="#fff" />
                {[-1, 1].map(side => <path key={side} d={strip(side, -soft - 0.6, soft)} fill={`url(#ibet-edge${side})`} />)}
              </mask>
            )}
            <linearGradient id="ibet-above" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#a9b3ae" stopOpacity="0" />
              <stop offset="1" stopColor="#a9b3ae" stopOpacity=".5" />
            </linearGradient>
            <linearGradient id="ibet-below" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#dfc08a" stopOpacity=".5" />
              <stop offset="1" stopColor="#dfc08a" stopOpacity="0" />
            </linearGradient>
            <linearGradient id="ibet-floor" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#e4e5d8" stopOpacity="0" />
              <stop offset="1" stopColor="#e4e5d8" />
            </linearGradient>
            {[-1, 1].map(side => <clipPath key={side} id={`ibet-side${side}`}><path d={clipSide(side)} /></clipPath>)}
          </defs>

          <g clipPath="url(#ibet-ground)">
            {[-1, 1].map((side, i) => (
              <g key={side} clipPath={`url(#ibet-side${side})`}>
                <use href="#ibet-upper" y={drop[i]} />
                <use href="#ibet-lower" y={drop[i] + thick} />
              </g>
            ))}
            <g mask={sharp ? undefined : 'url(#ibet-block)'} clipPath={sharp ? 'url(#ibet-block)' : undefined}>
              <use href="#ibet-upper" />
              <use href="#ibet-lower" y={thick} />
              {/* The base can be higher or lower: sand and the bed below it mix over the whole range. */}
              {wideBase && <rect x="0" y={sandTop + thickLow} width={width} height={thick - thickLow} fill="url(#ibet-above)" />}
              {wideBase && <rect x="0" y={sandTop + thick} width={width} height={thickHigh - thick} fill="url(#ibet-below)" />}
            </g>
          </g>

          {[-1, 1].map(side => (
            <g key={side}>
              {!sharp && <path d={strip(side, -soft, soft)} fill={`url(#ibet-smear${side})`} clipPath="url(#ibet-ground)" />}
              {/* Where the data is weak, the fault can be in more than one place. */}
              {soft > 10 && [-0.8, -0.4, 0, 0.4, 0.8].map(k => (
                <line key={k} x1={faultX(side, wellTop) + k * soft} y1={wellTop} x2={faultX(side, height - 30) + k * soft} y2={height - 30}
                  className="ibet-fault ibet-fault--maybe" opacity={(1 - Math.abs(k)) * 0.34 + 0.08} />
              ))}
              <line x1={faultX(side, wellTop - 3)} y1={wellTop - 3} x2={faultX(side, height - 30)} y2={height - 30} className="ibet-fault" opacity={1 - 0.85 * ibClamp(soft / 16, 0, 1)} />
            </g>
          ))}
          <rect x="0" y={height - 46} width={width} height="47" fill="url(#ibet-floor)" />
          <path d={ibLinePath(ibEdge(width, top, 0))} className="ibet-surface" />
        </svg>

        {flow && (
          <div className="ibet-water" style={{ clipPath: `path("${sandOutline()}")` }}>
            <div ref={waterRef} style={{ left: mid - reach, width: 2 * reach, opacity: ibWet(flow.press),
              background: `linear-gradient(90deg, rgba(44,106,148,0), #2c6a94 ${2 * front}px, #2c6a94 calc(100% - ${2 * front}px), rgba(44,106,148,0))` }} />
          </div>
        )}

        <div className="ibet-gauge__tube" style={{ left: gauge.x, top: gauge.top, height: gaugeHeight }}>
          {flow && <div ref={pressRef} className={cracked ? 'is-over' : undefined} style={{ height: `${100 * IB_GAUGE}%`, transform: `translateY(${100 - 100 * ibClamp(flow.press, 0, 1)}%)` }} />}
        </div>

        <svg className="ibet-front" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
          {flow && !run && unused > 46 && (
            <g className="ibet-unused">
              {[-1, 1].map(side => (
                <rect key={side} x={side < 0 ? mid - blockWidth / 2 + 7 : mid + reach + 3} y={sandTop + 6}
                  width={unused - 10} height={Math.max(6, thick - 12)} rx="2" />
              ))}
              {unused > 138 && <text x={mid + reach + (unused - 7) / 2 + 3} y={sandTop + thick / 2 + 5} textAnchor="middle">room not used</text>}
            </g>
          )}
          <g className="ibet-well">
            <path d={`M${mid - 34} ${wellTop - 1}v-9h15v9M${mid - 19} ${wellTop - 5}h19`} />
            <path d={`M${mid - 5} ${wellTop - 13}h10M${mid} ${wellTop - 17}V${wellTop}`} />
            <line x1={mid} y1={wellTop} x2={mid} y2={sandTop + thick * 0.72} />
            <path d={`M${mid - 4} ${sandTop + thick * 0.3}h8M${mid - 4} ${sandTop + thick * 0.5}h8M${mid - 4} ${sandTop + thick * 0.7}h8`} />
          </g>
          <g className="ibet-gauge">
            {s.limitWide > 0.01 && <rect x={gauge.x - 4} y={limitY - gaugeHeight * s.limitWide / 2} width="17" height={gaugeHeight * s.limitWide} className="ibet-gauge__doubt" />}
            <line x1={gauge.x - 4} x2={gauge.x + 13} y1={limitY} y2={limitY} className="ibet-gauge__limit" />
            <text x={gauge.x + 18} y={limitY + 5}>limit</text>
            <text x={gauge.x + 18} y={gauge.base - 2}>pressure</text>
          </g>
          {cracked && <IbCracks x={mid} y={sandTop + thick / 2} reach={ibClamp(blockWidth * 0.11, 24, 54)} />}
        </svg>
        {flow && <span ref={yearRef} className="ibet-year" aria-hidden="true" style={{ left: gauge.x + 18, top: (limitY + gauge.base) / 2 - 14 }}>{`year ${ms ? 1 : ibYearOf(flow.endYear)} of ${flow.years}`}</span>}
      </React.Fragment>
    );
  }
  return <div ref={ref} className="ibet-section">{drawing}</div>;
});

// ---- the graph: rate against years
const ibNiceStep = max => {
  const raw = max / 4;
  const unit = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 2.5, 5, 10].find(step => step * unit >= raw) * unit;
};

const IB_PLOT = { left: 46, right: 14, top: 24, bottom: 22 };

// The possible fields. cut has one sign for each line: 1 when the line goes through the bet.
const IbLines = React.memo(({ paths, cut }) => paths.map((d, i) => <path key={i} d={d} className={cut[i] === '1' ? 'ibet-line is-cut' : 'ibet-line'} />));

const IbScale = React.memo(({ width, height, rateMax, rent }) => {
  const { left, right, top, bottom } = IB_PLOT;
  const base = height - bottom;
  const end = width - right;
  const xOf = years => left + (end - left) * years / 30;
  const yOf = rate => base - (base - top) * rate / rateMax;
  const step = ibNiceStep(rateMax);
  const ticks = [];
  for (let v = step; v <= rateMax * 1.001; v += step) ticks.push(v);
  return (
    <g>
      {ticks.map(v => (
        <g key={v}>
          <line x1={left} x2={end} y1={yOf(v)} y2={yOf(v)} className="ibet-grid" />
          <text x={left - 7} y={yOf(v) + 5} textAnchor="end">{ibNum(v)}</text>
        </g>
      ))}
      {(width < 340 ? [0, 10, 20] : width < 420 ? [0, 5, 10, 15, 20] : [0, 5, 10, 15, 20, 25]).map(v => <text key={v} x={xOf(v)} y={base + 18} textAnchor="middle">{v}</text>)}
      <text x={end + 6} y={base + 18} textAnchor="end">30 years</text>
      <text x="2" y="14">m³ of water a day</text>
      <line x1={left} x2={end} y1={yOf(rent)} y2={yOf(rent)} className="ibet-rent" />
      <text x={left + 6} y={yOf(rent) - 5} className="ibet-halo">rent {rent}</text>
      <path d={`M${left} ${top - 2}V${base}H${end}`} className="ibet-axis" />
    </g>
  );
});

// cut: null when the lines are off. run: null, or { ms } while the years pass. endYear: where the years end.
const IbGraph = ({ lines, cut, truth, rent, rateMax, bet, locked, run, endYear, onChange }) => {
  const [ref, [width, height]] = ibUseSize();
  const drag = useRef(null);
  const fill = useRef(null);
  const { left, right, top, bottom } = IB_PLOT;
  const plotW = Math.max(10, width - left - right);
  const plotH = Math.max(10, height - top - bottom);
  const xOf = years => left + plotW * years / 30;
  const yOf = rate => top + plotH * (1 - rate / rateMax);
  const curve = values => {
    const points = [];
    for (let i = 0; i <= 60; i++) {
      const years = 0.2 + 29.8 * Math.pow(i / 60, 1.6);
      points.push([xOf(years), yOf(Math.min(InjectionBet.safeRate(values, years), rateMax * 1.4))]);
    }
    return ibLinePath(points);
  };
  const paths = useMemo(() => lines.map(curve), [lines, width, height, rateMax]);
  const real = useMemo(() => truth && curve(truth), [truth, width, height, rateMax]);
  const ms = run ? run.ms : 0;
  const ready = width > 0 && height > 0;
  React.useLayoutEffect(() => {
    if (!ms || !ready) return undefined;
    const move = fill.current.animate([{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], { duration: ms, easing: 'linear', fill: 'both' });
    return () => move.cancel();
  }, [ms, ready]);

  const place = (x, y) => onChange(
    ibClamp(Math.round((x - left) / plotW * 30), 3, 30),
    ibClamp(Math.round((1 - (y - top) / plotH) * rateMax / 5) * 5, 0, rateMax),
  );
  const x = xOf(bet.years);
  const y = yOf(bet.rate);
  const base = yOf(0);
  // The corner keeps its distance to the finger, so it does not jump at the first touch.
  const start = event => {
    drag.current = { dx: x - event.clientX, dy: y - event.clientY };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };
  const move = event => { if (drag.current) place(event.clientX + drag.current.dx, event.clientY + drag.current.dy); };
  const stop = () => { drag.current = null; };
  const tap = event => {
    const box = ref.current.getBoundingClientRect();
    place(event.clientX - box.left, event.clientY - box.top);
  };
  const rentY = yOf(Math.min(rent, bet.rate));

  return (
    <div ref={ref} className="ibet-graph">
      {ready && (
        <React.Fragment>
          {run && <div ref={fill} className="ibet-graph__fill" style={{ left, top: y, width: xOf(endYear) - left, height: base - y }} />}
          <svg width={width} height={height} role="img"
            aria-label={`Graph of rate against years. Your bet is ${ibNum(bet.rate)} cubic metres a day for ${bet.years} years. The rent is ${rent} cubic metres a day.`}>
            <defs>
              <clipPath id="ibet-plot"><rect x={left} y={top - 2} width={plotW} height={plotH + 2} /></clipPath>
              <pattern id="ibet-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" className="ibet-hatchline" /></pattern>
            </defs>
            <rect x={left} y={y} width={x - left} height={base - y} className="ibet-bet" />
            <rect x={left} y={rentY} width={x - left} height={base - rentY} fill="url(#ibet-hatch)" />
            <g clipPath="url(#ibet-plot)">
              {cut && <IbLines paths={paths} cut={cut} />}
              {real && <path d={real} className="ibet-real" pathLength="1" />}
            </g>
            <IbScale width={width} height={height} rateMax={rateMax} rent={rent} />
            <path d={`M${left} ${y}H${x}V${base}`} className="ibet-bet__edge" />
            {!locked && <rect x={left} y={top} width={plotW} height={plotH} className="ibet-tap" onClick={tap} />}
            {!locked && (
              <g className="ibet-handle" onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}>
                <circle cx={x} cy={y} r="23" className="ibet-handle__hit" />
                <circle cx={x} cy={y} r="10" className="ibet-handle__ring" />
                <circle cx={x} cy={y} r="3.5" className="ibet-handle__dot" />
              </g>
            )}
            {truth && <circle cx={x} cy={y} r="5" className="ibet-handle__dot" />}
          </svg>
        </React.Fragment>
      )}
    </div>
  );
};

// ---- the data rows
const IbRows = React.memo(({ ranges, prices, canBuy, truth, medians, locked, onTest }) => (
  <ul className={locked ? 'ibet-rows is-locked' : 'ibet-rows'}>
    {InjectionBet.KEYS.map(key => {
      const info = InjectionBet.LABELS[key];
      const range = ranges[key];
      const at = v => 50 + 50 * ibClamp(Math.log(v / medians[key]) / IB_BAND_SPAN, -0.99, 0.99);
      const from = at(range.low);
      const to = at(range.high);
      const text = `${ibNum(range.low)}–${ibNum(range.high)} ${info.unit}`;
      return (
        <li key={key}>
          <span className="ibet-rows__name">{info.name}</span>
          <svg className="ibet-rows__band" viewBox="0 0 100 20" preserveAspectRatio="none" aria-hidden="true">
            <line x1="0" x2="100" y1="10" y2="10" className="ibet-rows__axis" />
            <rect x={from - 3} y="4" width={to - from + 6} height="12" fill="url(#ibet-soft)" className={range.tested ? 'is-tested' : undefined} />
            {truth && <line x1={at(truth[key])} x2={at(truth[key])} y1="0" y2="20" className="ibet-rows__truth" />}
          </svg>
          <span className="ibet-rows__range">
            {truth ? <React.Fragment><strong>{ibNum(truth[key])} {info.unit}</strong><small>{text}</small></React.Fragment> : text}
          </span>
          {!locked && (range.tested
            ? <span className="ibet-rows__done" id={`ibet-done-${key}`} tabIndex={-1}>{info.test} done</span>
            : <button type="button" className="ibet-clue" disabled={!canBuy[key]} onClick={() => onTest(key)}>
              {info.test}, <span>{prices[key]} {prices[key] === 1 ? 'chip' : 'chips'}</span>
            </button>)}
        </li>
      );
    })}
  </ul>
));

// ---- the result
const IbMarks = React.memo(({ fields }) => (
  <svg className="ibet-marks" viewBox="0 0 300 62" role="img" aria-label={`${fields.filter(f => f.held).length} of 100 marks show a field where the rock holds`}>
    {fields.map((item, i) => {
      // The fields that hold come first, so the two parts are easy to compare.
      const x = 3 + Math.floor(i / 5) * 15;
      const y = 3 + (i % 5) * 12;
      return item.held
        ? <circle key={i} cx={x + 3.5} cy={y + 3.5} r="4.2" className="ibet-mark-held" />
        : <path key={i} d={`M${x} ${y}l7 7m0 -7l-7 7`} className="ibet-mark-cracked" />;
    })}
  </svg>
));

const IbResult = ({ result, wise, last, onNext }) => {
  const count = result.fields.filter(item => item.held).length;
  const sorted = useMemo(() => result.fields.slice().sort((a, b) => Number(b.held) - Number(a.held)), [result]);
  const bars = [
    ['Your total', result.total, 'you'],
    ['Total of the best bet', result.best.rate * result.best.years * InjectionBet.YEAR_DAYS, 'best'],
    ['Full room of the block', result.room, 'room'],
  ];
  const max = Math.max(...bars.map(bar => bar[1]));
  const { truth } = result;
  const button = useRef(null);
  useEffect(() => { if (button.current) button.current.focus({ preventScroll: true }); }, []);
  const note = result.held && result.change < 0
    ? `Below ${Math.round(100 / InjectionBet.PAYOUT)}\u00a0% of the best bet, you lose a part of the stake.`
    : !result.held && -result.change < result.staked ? `You always keep ${InjectionBet.KEPT_CHIPS} chips.` : '';
  return (
    <div className="ibet-result">
      <p className={result.held ? 'ibet-result__head' : 'ibet-result__head is-lost'}>
        {result.held
          ? `The rock held. You used ${Math.round(result.share * 100)}\u00a0% of the best bet: ${ibSigned(result.change)} chips.`
          : `The pressure reached the limit in year ${ibYearOf(result.endYear)} of ${result.years}: ${ibSigned(result.change)} chips.`}
      </p>
      {note && <p className="ibet-result__note">{note}</p>}
      <div className="ibet-result__odds">
        <IbMarks fields={sorted} />
        <p>Your bet holds in {count} of 100 fields that fit your clues. <strong>{ibVerdict(result.held, result.chance)}</strong></p>
      </div>
      <dl className="ibet-bars">
        {bars.map(([name, value, kind]) => (
          <div key={kind}>
            <dt>{name}</dt>
            <dd><span className={`ibet-bar ibet-bar--${kind}`} style={{ width: `${Math.max(1, 100 * value / max)}%` }} /></dd>
            <dd className="ibet-bars__value">{ibVolume(value)}</dd>
          </div>
        ))}
      </dl>
      <p className="ibet-result__sum">
        {ibSig(truth.area)} km² × {ibSig(truth.net)} m × {ibSig(truth.porosity)} % = {ibVolume(result.pore)} of water in the rock. Times 0.0001 per bar and {ibSig(truth.limit)} bar, this gives {ibVolume(result.room)} of room. So only about {ibNum(truth.limit / 100)} % more water fits in, because water and rock compress very little.
      </p>
      {wise && <p className="ibet-result__wise">
        With the same clues, the careful bet was {ibNum(Math.round(wise.rate / 5) * 5)} m³ a day for {wise.years} years. {wise.share > 0 ? `Here it used ${Math.round(wise.share * 100)}\u00a0% of the best bet.` : 'Here it did not hold or did not pay the rent.'}
      </p>}
      <button ref={button} type="button" className="ibet-go" onClick={onNext}>{last ? 'See your result' : 'Next field'}</button>
    </div>
  );
};

// ---- the end
const IbMini = ({ item }) => {
  const x = years => 4 + 112 * years / 30;
  const top = item.rateMax * 1.05;
  const y = rate => 66 - 60 * Math.min(rate, top) / item.rateMax;
  // The curve starts where it enters the picture.
  const from = Math.max(0.3, InjectionBet.safeYears(item.truth, top));
  const points = [];
  for (let i = 0; i <= 30; i++) {
    const years = from + (30 - from) * Math.pow(i / 30, 1.6);
    points.push([x(years), y(InjectionBet.safeRate(item.truth, years))]);
  }
  return (
    <li>
      <svg viewBox="0 0 120 72" role="img" aria-label={`${item.name}: ${item.held ? 'the rock held' : 'the rock cracked'}, ${ibSigned(item.change)} chips`}>
        <rect x={x(0)} y={y(item.rate)} width={x(item.years) - x(0)} height={66 - y(item.rate)} className={item.held ? 'ibet-bet' : 'ibet-bet is-lost'} />
        <path d="M4 4V66H116" className="ibet-axis" />
        <path d={ibLinePath(points)} className="ibet-real" />
      </svg>
      <p><span>{item.name}</span><strong className={item.held ? undefined : 'is-lost'}>{item.held ? '●' : '✕'} {ibSigned(item.change)}</strong></p>
    </li>
  );
};

const IbEnd = ({ view, daily, first, onAgain, onNew, onDaily }) => {
  const [copied, setCopied] = useState(false);
  const mean = view.history.reduce((sum, item) => sum + item.chance, 0) / view.history.length;
  const style = mean >= 0.9 ? 'You bet with care' : mean >= 0.7 ? 'You took a fair risk' : 'You took large risks';
  // Only the first try of the day is a fair score, because the player knows the fields after it.
  const score = first ? { chips: first.chips, held: first.held } : { chips: view.chips, held: view.history.map(item => item.held) };
  const link = ibLink(view.seed);
  const text = `The injection bet, ${daily ? ibDateText(view.seed, true) : `game ${view.seed}`}\n${score.chips} chips  ${score.held.map(held => (held ? '●' : '✕')).join(' ')}\n${link}`;
  const head = useRef(null);
  useEffect(() => { if (head.current) head.current.focus({ preventScroll: true }); }, []);
  return (
    <div className="ibet-end">
      <h2 ref={head} tabIndex={-1}>You end with {view.chips} chips.</h2>
      <p>{style}: on average, your bets hold in {Math.round(mean * 100)} of 100 fields that fit your clues. You started with {InjectionBet.START_CHIPS} chips.</p>
      {first && <p>Your first try of the day counts: {first.chips} chips.</p>}
      <ol>{view.history.map(item => <IbMini key={item.id} item={item} />)}</ol>
      <div className="ibet-end__actions">
        <button type="button" className="ibet-go" onClick={() => ibCopy(text, () => setCopied(true))}>Copy my result</button>
        <button type="button" className="ibet-plain" onClick={onNew}>Play new fields</button>
        <button type="button" className="ibet-plain" onClick={onAgain}>Play these fields again</button>
        {!daily && <button type="button" className="ibet-plain" onClick={onDaily}>Play the fields of today</button>}
      </div>
      <p className="ibet-end__copied" aria-live="polite">{copied ? 'Your result is copied.' : ''}</p>
    </div>
  );
};

const IbAbout = React.memo(() => (
  <section className="ibet-about" aria-labelledby="ibet-about-title">
    <div>
      <h2 id="ibet-about-title">How the game calculates</h2>
      <p>One well puts salt water at a constant rate into a closed block of rock that is already full of water. Water and rock compress a little, so the pressure rises. When the pressure has reached the edges of the block, the rise at the well is</p>
      <p className="ibet-formula">rise = q × (t / S + R)</p>
      <p>q is the rate and t is the time. S is the room for each unit of pressure: area × thickness × porosity × compressibility. R is the resistance near the well:</p>
      <p className="ibet-formula">R = viscosity × ln(4 × area / (1.781 × 31.62 × r²)) / (4π × permeability × thickness)</p>
      <p>The rock can take a limit of pressure rise before it can crack. So the full room is S × limit, and the highest safe rate for T years is limit / (T / S + R). This is the curve in the graph. Before the pressure reaches the edges, the game uses the formula for rock without edges.</p>
      <p>The compressibility is 0.0001 per bar, the viscosity is 0.6 mPa·s and the radius r of the well is 0.1 m. Each number of a field has a range. The real value is inside the range 8 times in 10. A clue makes one range much narrower.</p>
      <p>The rent pays for the site, so your net volume is (rate − rent) × years. If the rock holds, the best possible bet gives back two and a half times your stake, and 40 % of it gives back the stake. If it cracks, you lose the stake. You always keep 5 chips.</p>
    </div>
    <div>
      <h2>What is simple here</h2>
      <p>The fields are made up. The block is closed on all sides. Most real rock leaks some pressure to its surroundings and takes more.</p>
      <p>There is one well in the centre, one constant rate and the same rock everywhere. The pressure limit is one number. A real limit needs tests and a study of the stress in the rock.</p>
      <p>The five numbers do not depend on each other. In real rock, porosity and permeability often go together.</p>
      <p>Chips are only a score. Use the game to get a feeling for uncertainty, not to design a well.</p>
    </div>
  </section>
));

// ---- the page
const ibDefaultBet = rateMax => ({ rate: Math.round(rateMax * 0.3 / 5) * 5, years: 10 });
const ibOpen = (seed, fresh) => {
  const game = InjectionBet.create(seed);
  const replay = fresh ? { done: [], result: null } : ibReplay(game, seed);
  return { seed, daily: seed === InjectionBet.dailySeed(), game: replay.broken ? InjectionBet.create(seed) : game, log: replay.done, result: replay.result };
};

const InjectionBetPage = () => {
  const [open, setOpen] = useState(() => {
    const asked = ibSeedFromAddress();
    return ibOpen(asked === null ? InjectionBet.dailySeed() : asked, false);
  });
  const { seed, daily, game, log } = open;
  const [version, setVersion] = useState(0);
  const view = useMemo(() => game.view(), [game, version]);
  const lines = useMemo(() => (view.phase === 'end' ? [] : game.lines(IB_LINES)), [view]);
  const rateMax = view.field.rateMax;
  const [bet, setBet] = useState(() => ibDefaultBet(rateMax));
  const [stake, setStake] = useState(IB_STAKE);
  const [showLines, setShowLines] = useState(true);
  const [result, setResult] = useState(open.result);
  const [wise, setWise] = useState(null);
  const [run, setRun] = useState(null);        // { ms, chips, cracked } while the years pass
  const [first, setFirst] = useState(() => (daily && ibRead().first && ibRead().first.seed === seed ? ibRead().first : null));
  const [message, setMessage] = useState('');
  const stage = useRef(null);
  const title = useRef(null);
  const phase = view.phase === 'end' ? 'end' : run ? 'run' : result ? 'result' : 'bet';
  const spec = InjectionBet.FIELDS[view.index];

  const did = action => {
    log.push(action);
    ibWrite({ rules: IB_RULES, seed, log });
    setVersion(v => v + 1);
  };
  const restart = next => {
    const fresh = ibOpen(next, true);
    const stored = ibRead().first;
    ibWrite({ rules: IB_RULES, seed: next, log: [] });
    setOpen(fresh);
    setFirst(fresh.daily && stored && stored.seed === next ? stored : null);
    setResult(null);
    setWise(null);
    setRun(null);
    setMessage('');
    setStake(IB_STAKE);
    setBet(ibDefaultBet(fresh.game.view().field.rateMax));
    const url = new URL(window.location.href);
    if (fresh.daily) url.searchParams.delete('game');
    else url.searchParams.set('game', String(next));
    window.history.replaceState(null, '', url);
    window.scrollTo(0, 0);
  };

  const onTest = useCallback(key => {
    if (!game.test(key)) return;
    const range = game.view().ranges[key];
    const info = InjectionBet.LABELS[key];
    setMessage(`${info.test}: ${info.name.toLowerCase()} is now ${ibNum(range.low)} to ${ibNum(range.high)} ${info.unit}.`);
    did(key);
    setFocus(`ibet-done-${key}`);
  }, [open]);
  // A button that goes away gives the focus to what comes in its place. So the keyboard does not lose its position.
  const [focus, setFocus] = useState('');
  useEffect(() => {
    const node = focus === 'title' ? title.current : focus && document.getElementById(focus);
    if (node) node.focus({ preventScroll: true });
    if (focus) setFocus('');
  }, [focus]);

  const onDrag = useCallback((years, rate) => setBet(old => (old.years === years && old.rate === rate ? old : { years, rate })), []);

  const start = () => {
    const made = game.bet({ rate: bet.rate, years: bet.years, stake });
    if (!made) return;
    setResult(made);
    setMessage('');
    did([bet.rate, bet.years, stake]);
    if (stage.current && window.innerWidth < 1100) stage.current.scrollIntoView({ behavior: ibReduced() ? 'auto' : 'smooth', block: 'start' });
    if (!ibReduced()) setRun({ ms: ibClamp(IB_RUN_MS * made.endYear / made.years, 700, IB_RUN_MS), chips: view.chips, cracked: false });
  };

  // The run: the years pass in about 4 seconds. A click, Escape, Enter or the space bar ends it.
  const running = run !== null;
  useEffect(() => {
    if (!running) return undefined;
    const finish = () => setRun(null);
    const pause = result.held ? 400 : 1300;
    const crack = result.held ? 0 : window.setTimeout(() => setRun(old => old && { ...old, cracked: true }), run.ms);
    const end = window.setTimeout(finish, run.ms + pause);
    // The key must not also press the button that gets the focus next.
    const onKey = event => {
      if (event.repeat || !['Escape', 'Enter', ' '].includes(event.key)) return;
      event.preventDefault();
      finish();
    };
    window.addEventListener('pointerdown', finish);
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(crack);
      window.clearTimeout(end);
      window.removeEventListener('pointerdown', finish);
      window.removeEventListener('keydown', onKey);
    };
  }, [running]);

  // The careful bet: the page calculates it while the years pass.
  useEffect(() => {
    if (!result) return undefined;
    const timer = window.setTimeout(() => setWise(game.wise()), run ? 300 : 0);
    return () => window.clearTimeout(timer);
  }, [result]);

  const next = () => {
    game.next();
    const after = game.view();
    if (after.phase === 'end' && daily && !first) {
      ibWrite({ first: { seed, chips: after.chips, held: after.history.map(item => item.held) } });
    }
    did(0);
    setResult(null);
    setWise(null);
    setMessage('');
    setStake(IB_STAKE);
    if (after.phase !== 'end') { setBet(ibDefaultBet(after.field.rateMax)); setFocus('title'); }
    window.scrollTo(0, 0);
  };

  // ---- the numbers that the section draws
  const ranges = view.ranges;
  const shown = phase === 'result' || phase === 'end' ? (result || view.history[view.history.length - 1]).truth : null;
  const section = useMemo(() => (shown ? {
    area: shown.area, areaLow: shown.area, areaHigh: shown.area,
    net: shown.net, netLow: shown.net, netHigh: shown.net,
    porosity: shown.porosity, perm: shown.perm, limitWide: 0,
  } : {
    area: ranges.area.mid, areaLow: ranges.area.low, areaHigh: ranges.area.high,
    net: ranges.net.mid, netLow: ranges.net.low, netHigh: ranges.net.high,
    porosity: ranges.porosity.mid, perm: ranges.perm.mid,
    limitWide: ibClamp(Math.log(ranges.limit.high / ranges.limit.low) * 0.55, 0, 0.45),
  }), [ranges, shown]);

  const flow = useMemo(() => {
    if (!result) return null;
    const press = part => InjectionBet.rise(result.truth, result.rate, result.endYear * part) / result.truth.limit;
    return {
      fill: result.total / result.room,
      press: result.held ? Math.min(press(1), 0.999) : 1,
      years: result.years,
      endYear: result.endYear,
      // The pressure climbs fast at first, so the first steps are close together.
      curve: Array.from({ length: 25 }, (_, i) => [(i / 24) ** 2, i === 24 && !result.held ? 1 : ibClamp(press((i / 24) ** 2), 0, 1)]),
    };
  }, [result]);

  const made = result || bet;
  const cut = lines.map(values => (InjectionBet.safeRate(values, made.years) < made.rate ? '1' : '0')).join('');
  const crossed = cut.split('1').length - 1;
  const total = bet.rate * bet.years * InjectionBet.YEAR_DAYS;
  const staked = InjectionBet.stakeOf(stake, run ? run.chips : view.chips);
  const sectionLabel = `Section through the rock. A well goes down to a block of sand between two faults. ${phase === 'bet' ? 'Soft edges show where the data is weak.' : phase === 'run' ? 'Water spreads from the well.' : result && !result.held ? 'Cracks go from the well into the rock.' : 'The blue part is the room that the water used.'}`;

  return (
    <div className={`ibet ibet--${phase}`}>
      <svg width="0" height="0" className="ibet-defs" aria-hidden="true">
        <defs>
          <linearGradient id="ibet-soft">
            <stop offset="0" stopColor="#2c6a94" stopOpacity="0" />
            <stop offset=".3" stopColor="#2c6a94" stopOpacity=".55" />
            <stop offset=".5" stopColor="#2c6a94" stopOpacity=".75" />
            <stop offset=".7" stopColor="#2c6a94" stopOpacity=".55" />
            <stop offset="1" stopColor="#2c6a94" stopOpacity="0" />
          </linearGradient>
        </defs>
      </svg>
      <div className="ibet-stage" ref={stage}>
        <div className="ibet-top">
          <h1>The injection bet</h1>
          {phase !== 'end' && (
            <p className="ibet-top__field" ref={title} tabIndex={-1}>
              {daily ? `Fields of ${ibDateText(seed)}, ` : 'Field '}{view.field.number} of {view.field.count}: <strong>{view.field.name}</strong>
            </p>
          )}
          <p className="ibet-top__chips"><strong>{run ? run.chips : view.chips}</strong> chips</p>
        </div>
        <IbSection state={section} flow={flow} run={run} label={sectionLabel} />
      </div>

      <p className="ibet-sr" aria-live="polite">{message}{phase === 'result' ? `${result.held ? 'The rock held.' : 'The pressure reached the limit.'} ${ibSigned(result.change)} chips.` : ''}</p>

      {phase === 'end' ? (
        <IbEnd view={view} daily={daily} first={first} onAgain={() => restart(seed)} onNew={() => restart(1 + Math.floor(Math.random() * 999999))} onDaily={() => restart(InjectionBet.dailySeed())} />
      ) : (
        <div className="ibet-play">
          <section className="ibet-know" aria-labelledby="ibet-know-title">
            <h2 id="ibet-know-title">What we know</h2>
            <p className="ibet-know__story">{view.field.story}</p>
            <IbRows ranges={ranges} prices={view.prices} canBuy={view.canBuy} truth={shown} medians={spec.medians} locked={phase === 'result'} onTest={onTest} />
            <p className="ibet-know__note">{shown ? 'The dark mark is the real value.' : 'Each range holds the real value 8 times in 10. A clue makes one range narrow.'}</p>
          </section>

          <section className="ibet-bet-area" aria-labelledby="ibet-bet-title">
            <div className="ibet-bet-head">
              <h2 id="ibet-bet-title">{phase === 'result' ? 'The real field' : 'Your bet'}</h2>
              {phase !== 'result' && (
                <label className="ibet-switch">
                  <input type="checkbox" checked={showLines} disabled={phase !== 'bet'} onChange={event => setShowLines(event.target.checked)} />
                  Show the lines
                </label>
              )}
            </div>
            {phase !== 'result' && view.index === 0 && <p className="ibet-intro">Choose how fast to inject and for how long. If the pressure reaches the limit before the last year, you lose your stake.</p>}
            <IbGraph lines={lines} cut={showLines ? cut : null} truth={shown} rent={view.field.rent} rateMax={rateMax} bet={made}
              locked={phase !== 'bet'} run={run} endYear={result ? result.endYear : 0} onChange={onDrag} />
            <p className="ibet-caption">{shown
              ? 'The dark line is the limit of the real field. A bet above it cracks the rock.'
              : <React.Fragment>{showLines && <React.Fragment>Each line is the limit of a field that fits the data. Your bet cracks <strong>{crossed} of {IB_LINES}</strong>. </React.Fragment>}The first {view.field.rent} m³ of each day pay for the site.</React.Fragment>}</p>
            {phase !== 'result' && (
              <div className="ibet-controls">
                <div className="ibet-sliders">
                  <label>
                    <span>Rate <strong>{ibNum(bet.rate)} m³</strong> a day</span>
                    <input type="range" min="0" max={rateMax} step="5" value={bet.rate} disabled={phase !== 'bet'}
                      onChange={event => setBet({ ...bet, rate: Number(event.target.value) })} aria-valuetext={`${bet.rate} cubic metres a day`} />
                  </label>
                  <label>
                    <span>For <strong>{bet.years} years</strong></span>
                    <input type="range" min="3" max="30" step="1" value={bet.years} disabled={phase !== 'bet'}
                      onChange={event => setBet({ ...bet, years: Number(event.target.value) })} aria-valuetext={`${bet.years} years`} />
                  </label>
                </div>
                <div className="ibet-send">
                  <fieldset className="ibet-stake" disabled={phase !== 'bet'}>
                    <legend>Stake {staked} chips, win up to {Math.round(staked * (InjectionBet.PAYOUT - 1))}</legend>
                    {InjectionBet.STAKES.map(value => (
                      <label key={value}>
                        <input type="radio" name="ibet-stake" checked={stake === value} onChange={() => setStake(value)} />
                        <span>{value * 100} %</span>
                      </label>
                    ))}
                  </fieldset>
                  <p className="ibet-total">Total <strong>{ibVolume(total)}</strong></p>
                  <button type="button" className="ibet-go" onClick={start} disabled={phase !== 'bet'}>{phase === 'run' ? 'Years pass…' : 'Start injection'}</button>
                </div>
              </div>
            )}
          </section>

          {phase === 'result' && <IbResult result={result} wise={wise} last={view.index === view.field.count - 1} onNext={next} />}
        </div>
      )}
      <IbAbout />
    </div>
  );
};
