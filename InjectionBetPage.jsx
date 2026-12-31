// InjectionBetPage.jsx: the page of "The injection bet" (injection-bet.html).
// The rules and the physics are in injection-bet-engine.js (global InjectionBet).
// Every top-level name starts with ib, Ib or IB_, because the page shares the global scope with bundle.js.

const { useState, useEffect, useMemo, useRef, useCallback } = React;

const IB_STORE = 'injection-bet-v1';
const IB_STAKE = 0.25;
const IB_RUN_MS = 4000;
const IB_LINES = 24;
// The log scale of the data rows: each row covers the same ratio, so the widths of the bands compare.
const IB_BAND_SPAN = 1.25;

const ibReduced = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const ibClamp = (v, a, b) => Math.min(b, Math.max(a, v));
const ibNum = v => (Math.abs(v) >= 10 ? Math.round(v).toLocaleString('en-US') : String(Math.round(v * 10) / 10));
const ibVolume = v => (v >= 1e9 ? `${ibNum(v / 1e9)} billion m³` : v >= 1e6 ? `${ibNum(v / 1e6)} million m³` : `${ibNum(Math.round(v / 1000) * 1000)} m³`);
// The page shows whole chips. Chips never reach 0, so a very small number does not show as 0.
const ibChips = v => (v > 0 && v < 0.5 ? 'under 1' : String(Math.round(v)));
const ibSigned = v => `${v >= 0 ? '+' : '−'}${ibChips(Math.abs(v))}`;
const ibYearOf = t => Math.max(1, Math.ceil(t - 1e-6));
const ibSeedFromAddress = () => {
  const text = new URLSearchParams(window.location.search).get('game');
  return text && /^\d{1,10}$/.test(text) ? Number(text) : null;
};
const ibDateText = seed => {
  const text = String(seed);
  const date = new Date(Date.UTC(+text.slice(0, 4), +text.slice(4, 6) - 1, +text.slice(6, 8)));
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
};
const ibLink = seed => `${window.location.origin}${window.location.pathname}?game=${seed}`;
// The first result of the day stays on this device. The page works without storage.
const ibRead = () => {
  try { return JSON.parse(window.localStorage.getItem(IB_STORE)) || null; } catch (error) { return null; }
};
const ibWrite = value => {
  try { window.localStorage.setItem(IB_STORE, JSON.stringify(value)); } catch (error) { /* no storage */ }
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
const ibEdge = (width, level, k, drop = 0) => {
  const points = [];
  const step = Math.max(12, width / 90);
  for (let x = 0; x < width + step; x += step) {
    const at = Math.min(x, width);
    points.push([at, level + drop + ibWave(at, k) + (at / width - 0.5) * 9]);
  }
  return points;
};
const ibBand = (top, bottom) => `M${top.concat(bottom.slice().reverse()).map(p => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}Z`;
const ibLinePath = points => `M${points.map(p => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('L')}`;

const IB_BEDS = [
  // name, lower edge as a part of the depth, colour, pattern
  ['soil', 0.085, '#d5d3bd', 'marl'],
  ['lime1', 0.215, '#e2e0cf', 'brick'],
  ['red', 0.245, '#c79a80', 'fine'],
  ['shale1', 0.35, '#b4bcb6', 'dash'],
  ['marl', 0.45, '#c3cbb6', 'marl'],
  ['seal', 0.6, '#9aa7a6', 'dash'],
];

// The beds of one block. drop moves the whole block down.
const IbStack = ({ width, height, top, depth, sandTop, thick, drop }) => {
  // The ground surface does not move with the faults, so the upper bed of a low block is thicker.
  let above = ibEdge(width, top, 0);
  const beds = IB_BEDS.map(([name, level, colour, pattern], i) => {
    const below = ibEdge(width, name === 'seal' ? sandTop : top + level * depth, i + 1, drop);
    const d = ibBand(above, below);
    above = below;
    return (
      <g key={name}>
        <path d={d} fill={colour} />
        <path d={d} fill={`url(#ibet-${pattern})`} />
        <path d={ibLinePath(below)} className="ibet-bedline" />
      </g>
    );
  });
  const sandBase = ibEdge(width, sandTop + thick, 8, drop);
  const under = ibEdge(width, sandTop + thick + 0.1 * depth, 9, drop);
  const floor = ibEdge(width, height + 40, 10, drop);
  return (
    <g>
      {beds}
      <path d={ibBand(sandBase, under)} fill="#a9b3ae" />
      <path d={ibBand(sandBase, under)} fill="url(#ibet-dash)" />
      <path d={ibBand(under, floor)} fill="#d9d8c6" />
      <path d={ibBand(under, floor)} fill="url(#ibet-brick)" />
      <path d={ibLinePath(under)} className="ibet-bedline" />
    </g>
  );
};

const IbCracks = ({ x, y, reach, shown }) => {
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
  if (!shown) return null;
  return (
    <g className="ibet-cracks" transform={`translate(${x} ${y}) scale(${reach})`}>
      {paths.map((d, i) => <path key={i} d={d} pathLength="1" strokeWidth={1.1 / reach} />)}
    </g>
  );
};

// state: { area, areaLow, areaHigh, net, netLow, netHigh, porosity, perm, limitWide }
// flow: { fill (used part of the room), press (part of the limit), year, years, cracked, after }
const IbSection = React.memo(({ state, flow, label }) => {
  const [ref, [width, height]] = ibUseSize();
  const s = ibUseTween(state, 700);
  let drawing = null;
  if (width > 0 && height > 0) {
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
      const low = from === -soft && to === soft ? top - 1 : top - 30;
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
    const inner = Math.max(2, soft);
    const core = `M${faultX(-1, top - 30) + inner} ${top - 30}L${faultX(1, top - 30) - inner} ${top - 30}L${faultX(1, height + 10) - inner} ${height + 10}L${faultX(-1, height + 10) + inner} ${height + 10}Z`;
    const drop = [Math.max(thickHigh * 1.05, depth * 0.17), Math.max(thickHigh * 0.8, depth * 0.11)];
    const clipSide = side => `M${faultX(side, -20)} -20L${side < 0 ? -20 : width + 20} -20L${side < 0 ? -20 : width + 20} ${height + 20}L${faultX(side, height + 20)} ${height + 20}Z`;
    const sandUpper = ibEdge(width, sandTop, 6);
    const sandPath = (base) => ibBand(sandUpper, ibEdge(width, sandTop + base, 8));
    const fade = thickHigh - thickLow < 2;
    // Water: the used part of the room. The front is soft when the rock lets water through badly.
    const half = blockWidth / 2 * ibClamp(flow.fill, 0, 1);
    const front = ibClamp(70 / Math.sqrt(s.perm), 5, 34) * ibClamp(half / 40, 0.2, 1);
    const wet = flow.fill > 0 ? 0.34 + 0.56 * ibClamp(flow.press, 0, 1) : 0;
    const wellTop = top + ibWave(mid, 0);
    const gauge = { x: mid + (narrow ? 11 : 16), base: sandTop - 8, top: top + (narrow ? 8 : 20) };
    const gaugeHeight = gauge.base - gauge.top;
    const limitY = gauge.base - gaugeHeight * 0.84;
    const pressHeight = gaugeHeight * 0.84 * ibClamp(flow.press, 0, 1);
    const unused = blockWidth / 2 - half - front;
    const porosityDot = ibClamp(0.45 + s.porosity / 17, 0.8, 2.3);
    drawing = (
      <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label}>
        <defs>
          <pattern id="ibet-dots" width="11" height="9" patternUnits="userSpaceOnUse">
            <circle cx="2.6" cy="2.4" r={porosityDot} className="ibet-mark-sand" />
            <circle cx="8.1" cy="6.9" r={porosityDot} className="ibet-mark-sand" />
          </pattern>
          <pattern id="ibet-dash" width="22" height="10" patternUnits="userSpaceOnUse"><path d="M1 2.5h9M13 7.5h7" className="ibet-mark" /></pattern>
          <pattern id="ibet-brick" width="30" height="18" patternUnits="userSpaceOnUse"><path d="M0 .5h30M0 9.5h30M8 .5v9M23 9.5v9" className="ibet-mark ibet-mark--pale" /></pattern>
          <pattern id="ibet-marl" width="34" height="13" patternUnits="userSpaceOnUse"><path d="M2 3.5h13M19 9.5h11" className="ibet-mark ibet-mark--pale" /></pattern>
          <pattern id="ibet-fine" width="18" height="5" patternUnits="userSpaceOnUse"><path d="M0 2.5h14" className="ibet-mark ibet-mark--pale" /></pattern>
          {[-1, 1].map(side => (
            <linearGradient key={side} id={`ibet-edge${side}`} gradientUnits="userSpaceOnUse" {...across(side)}>
              <stop offset="0" stopColor="#fff" />
              <stop offset="1" stopColor="#000" />
            </linearGradient>
          ))}
          {[-1, 1].map(side => (
            <linearGradient key={side} id={`ibet-smear${side}`} gradientUnits="userSpaceOnUse" {...across(side)}>
              <stop offset="0" stopColor="#22323a" stopOpacity="0" />
              <stop offset=".5" stopColor="#22323a" stopOpacity=".36" />
              <stop offset="1" stopColor="#22323a" stopOpacity="0" />
            </linearGradient>
          ))}
          <mask id="ibet-block" maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={height + 20}>
            <path d={core} fill="#fff" />
            {soft > 2 && [-1, 1].map(side => <path key={side} d={strip(side, -soft - 0.6, soft)} fill={`url(#ibet-edge${side})`} />)}
          </mask>
          <linearGradient id="ibet-base" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={sandTop + (fade ? thick - 1 : thickLow)} y2={sandTop + (fade ? thick : thickHigh)}>
            <stop offset="0" stopColor="#dfc08a" />
            <stop offset="1" stopColor="#dfc08a" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="ibet-water" gradientUnits="userSpaceOnUse" x1={mid - half - front} x2={mid + half + front} y1="0" y2="0">
            <stop offset="0" stopColor="#2c6a94" stopOpacity="0" />
            <stop offset={front * 2 / (2 * (half + front) || 1)} stopColor="#2c6a94" />
            <stop offset={1 - front * 2 / (2 * (half + front) || 1)} stopColor="#2c6a94" />
            <stop offset="1" stopColor="#2c6a94" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="ibet-floor" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={height - 46} y2={height}>
            <stop offset="0" stopColor="#e4e5d8" stopOpacity="0" />
            <stop offset="1" stopColor="#e4e5d8" />
          </linearGradient>
          <clipPath id="ibet-sandclip"><path d={sandPath(fade ? thick : thickHigh)} /></clipPath>
          {[-1, 1].map(side => <clipPath key={side} id={`ibet-side${side}`}><path d={clipSide(side)} /></clipPath>)}
        </defs>

        {[-1, 1].map((side, i) => (
          <g key={side} clipPath={`url(#ibet-side${side})`}>
            <IbStack width={width} height={height} top={top} depth={depth} sandTop={sandTop} thick={thick} drop={drop[i]} />
            <path d={ibBand(ibEdge(width, sandTop, 6, drop[i]), ibEdge(width, sandTop + thick, 8, drop[i]))} fill="#dfc08a" />
            <path d={ibBand(ibEdge(width, sandTop, 6, drop[i]), ibEdge(width, sandTop + thick, 8, drop[i]))} fill="url(#ibet-dots)" />
          </g>
        ))}

        <g mask="url(#ibet-block)">
          <IbStack width={width} height={height} top={top} depth={depth} sandTop={sandTop} thick={thick} drop={0} />
          <path d={sandPath(fade ? thick : thickHigh)} fill="url(#ibet-base)" />
          <path d={sandPath(thickLow)} fill="url(#ibet-dots)" />
          {!fade && <path d={sandPath(thick)} fill="url(#ibet-dots)" opacity=".5" />}
          {fade && <path d={ibLinePath(ibEdge(width, sandTop + thick, 8))} className="ibet-bedline ibet-bedline--strong" />}
          <path d={ibLinePath(sandUpper)} className="ibet-bedline ibet-bedline--strong" />
          {wet > 0 && (
            <g clipPath="url(#ibet-sandclip)">
              <rect x={mid - half - front} y={sandTop - 14} width={2 * (half + front)} height={thickHigh + 28} fill="url(#ibet-water)" opacity={wet} />
            </g>
          )}
        </g>

        {[-1, 1].map(side => (
          <g key={side}>
            {soft > 1 && <path d={strip(side, -soft, soft)} fill={`url(#ibet-smear${side})`} />}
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

        {flow.after && unused > 46 && (
          <g className="ibet-unused">
            {[-1, 1].map(side => (
              <rect key={side} x={side < 0 ? mid - blockWidth / 2 + 7 : mid + half + front + 3} y={sandTop + 6}
                width={unused - 10} height={Math.max(6, thick - 12)} rx="2" />
            ))}
            {unused > 138 && <text x={mid + half + front + (unused - 7) / 2 + 3} y={sandTop + thick / 2 + 5} textAnchor="middle">room not used</text>}
          </g>
        )}

        <g className="ibet-well">
          <path d={`M${mid - 34} ${wellTop - 1}v-9h15v9M${mid - 19} ${wellTop - 5}h19`} />
          <path d={`M${mid - 5} ${wellTop - 13}h10M${mid} ${wellTop - 17}V${wellTop}`} />
          <line x1={mid} y1={wellTop} x2={mid} y2={sandTop + thick * 0.72} />
          <path d={`M${mid - 4} ${sandTop + thick * 0.3}h8M${mid - 4} ${sandTop + thick * 0.5}h8M${mid - 4} ${sandTop + thick * 0.7}h8`} />
        </g>

        <g className="ibet-gauge">
          <rect x={gauge.x} y={gauge.top} width="9" height={gaugeHeight} rx="4.5" className="ibet-gauge__tube" />
          {pressHeight > 0.5 && <rect x={gauge.x + 2} y={gauge.base - 2 - pressHeight} width="5" height={pressHeight} rx="2.5" className={flow.cracked ? 'ibet-gauge__fill is-over' : 'ibet-gauge__fill'} />}
          {s.limitWide > 0.01 && <rect x={gauge.x - 4} y={limitY - gaugeHeight * s.limitWide / 2} width="17" height={gaugeHeight * s.limitWide} className="ibet-gauge__doubt" />}
          <line x1={gauge.x - 4} x2={gauge.x + 13} y1={limitY} y2={limitY} className="ibet-gauge__limit" />
          <text x={gauge.x + 18} y={limitY + 5}>limit</text>
          <text x={gauge.x + 18} y={gauge.base - 2}>pressure</text>
          {flow.year > 0 && <text x={gauge.x + 18} y={(limitY + gauge.base) / 2 + 3} className="ibet-gauge__year">year {ibYearOf(flow.year)} of {flow.years}</text>}
        </g>

        <IbCracks x={mid} y={sandTop + thick / 2} reach={ibClamp(blockWidth * 0.11, 24, 54)} shown={flow.cracked} />
      </svg>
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

const IbGraph = ({ lines, truth, rent, rateMax, bet, locked, showLines, progress, onChange }) => {
  const [ref, [width, height]] = ibUseSize();
  const drag = useRef(false);
  const left = 46;
  const right = 14;
  const topPad = 24;
  const bottom = 22;
  const plotW = Math.max(10, width - left - right);
  const plotH = Math.max(10, height - topPad - bottom);
  const xOf = years => left + plotW * years / 30;
  const yOf = rate => topPad + plotH * (1 - rate / rateMax);
  const curve = values => {
    const points = [];
    for (let i = 0; i <= 60; i++) {
      const years = 0.2 + 29.8 * Math.pow(i / 60, 1.6);
      points.push([xOf(years), yOf(Math.min(InjectionBet.safeRate(values, years), rateMax * 1.4))]);
    }
    return ibLinePath(points);
  };
  const paths = useMemo(() => lines.map(values => ({ d: curve(values), values })), [lines, width, height, rateMax]);
  const real = useMemo(() => truth && curve(truth), [truth, width, height, rateMax]);

  const move = event => {
    if (!drag.current) return;
    const box = ref.current.getBoundingClientRect();
    const years = ibClamp(Math.round((event.clientX - box.left - left) / plotW * 30), 3, 30);
    const rate = ibClamp(Math.round((1 - (event.clientY - box.top - topPad) / plotH) * rateMax / 5) * 5, 0, rateMax);
    onChange(years, rate);
  };
  const stop = () => { drag.current = false; };
  const start = event => {
    if (locked) return;
    drag.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();
  };

  const step = ibNiceStep(rateMax);
  const ticks = [];
  for (let v = step; v <= rateMax * 1.001; v += step) ticks.push(v);
  const x = xOf(bet.years);
  const y = yOf(bet.rate);
  const base = yOf(0);
  const rentY = yOf(Math.min(rent, bet.rate));
  const filled = progress === null ? null : xOf(progress) - left;

  return (
    <div ref={ref} className="ibet-graph">
      {width > 0 && height > 0 && (
        <svg width={width} height={height} role="img"
          aria-label={`Graph of rate against years. Your bet is ${ibNum(bet.rate)} cubic metres a day for ${bet.years} years. The rent is ${rent} cubic metres a day.`}>
          <defs>
            <clipPath id="ibet-plot"><rect x={left} y={topPad - 2} width={plotW} height={plotH + 2} /></clipPath>
            <pattern id="ibet-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="6" className="ibet-hatchline" /></pattern>
          </defs>
          {ticks.map(v => (
            <g key={v}>
              <line x1={left} x2={left + plotW} y1={yOf(v)} y2={yOf(v)} className="ibet-grid" />
              <text x={left - 7} y={yOf(v) + 5} textAnchor="end">{ibNum(v)}</text>
            </g>
          ))}
          {(width < 340 ? [0, 10, 20] : [0, 5, 10, 15, 20, 25]).map(v => <text key={v} x={xOf(v)} y={base + 18} textAnchor="middle">{v}</text>)}
          <text x={left + plotW + 6} y={base + 18} textAnchor="end">30 years</text>
          <text x="2" y="14">m³ of water a day</text>
          <rect x={left} y={y} width={x - left} height={base - y} className="ibet-bet" />
          {filled !== null && <rect x={left} y={y} width={Math.max(0, filled)} height={base - y} className="ibet-bet__fill" />}
          <rect x={left} y={rentY} width={x - left} height={base - rentY} fill="url(#ibet-hatch)" />
          <g clipPath="url(#ibet-plot)">
            {showLines && paths.map((line, i) => {
              const cuts = InjectionBet.safeRate(line.values, bet.years) < bet.rate;
              return <path key={i} d={line.d} className={cuts ? 'ibet-line is-cut' : 'ibet-line'} />;
            })}
            {real && <path d={real} className="ibet-real" pathLength="1" />}
          </g>
          <line x1={left} x2={left + plotW} y1={yOf(rent)} y2={yOf(rent)} className="ibet-rent" />
          <text x={left + 6} y={yOf(rent) - 5} className="ibet-halo">rent {rent}</text>
          <path d={`M${left} ${topPad - 2}V${base}H${left + plotW}`} className="ibet-axis" />
          <path d={`M${left} ${y}H${x}V${base}`} className="ibet-bet__edge" />
          {!locked && (
            <g className="ibet-handle" onPointerDown={start} onPointerMove={move} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}>
              <circle cx={x} cy={y} r="23" className="ibet-handle__hit" />
              <circle cx={x} cy={y} r="10" className="ibet-handle__ring" />
              <circle cx={x} cy={y} r="3.5" className="ibet-handle__dot" />
            </g>
          )}
          {truth && <circle cx={x} cy={y} r="5" className="ibet-handle__dot" />}
        </svg>
      )}
    </div>
  );
};

// ---- the data rows
const IbRows = React.memo(({ ranges, prices, chips, truth, medians, locked, onTest }) => (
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
            ? <span className="ibet-rows__done">{info.test} done</span>
            : <button type="button" className="ibet-clue" disabled={!(prices[key] < chips)} onClick={() => onTest(key)}>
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

const IbResult = ({ result, last, onNext }) => {
  const count = result.fields.filter(item => item.held).length;
  const sorted = useMemo(() => result.fields.slice().sort((a, b) => Number(b.held) - Number(a.held)), [result]);
  const bars = [
    ['Your total', result.total, 'you'],
    ['Total of the best bet', result.best.rate * result.best.years * InjectionBet.YEAR_DAYS, 'best'],
    ['Full room of the block', result.room, 'room'],
  ];
  const max = Math.max(...bars.map(bar => bar[1]));
  const { truth, wise } = result;
  const button = useRef(null);
  useEffect(() => { if (button.current) button.current.focus({ preventScroll: true }); }, []);
  return (
    <div className="ibet-result">
      <p className={result.held ? 'ibet-result__head' : 'ibet-result__head is-lost'}>
        {result.held
          ? `The rock held. You used ${Math.round(result.share * 100)}\u00a0% of the best bet: ${ibSigned(result.change)} chips.`
          : `The pressure reached the limit in year ${ibYearOf(result.endYear)} of ${result.years}: ${ibSigned(result.change)} chips.`}
      </p>
      <div className="ibet-result__odds">
        <IbMarks fields={sorted} />
        <p>Your bet held in {count} of 100 fields that fit your clues. <strong>{ibVerdict(result.held, result.chance)}</strong></p>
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
        {ibNum(truth.area)} km² × {ibNum(truth.net)} m × {ibNum(truth.porosity)} % = {ibVolume(result.pore)} of water in the rock. × 0.0001 per bar × {ibNum(truth.limit)} bar = {ibVolume(result.room)} of room. Only about {ibNum(truth.limit / 100)} % of the water volume fits on top, because water and rock compress very little.
      </p>
      <p className="ibet-result__wise">
        With the same clues, the careful bet was {ibNum(Math.round(wise.rate / 5) * 5)} m³ per day for {wise.years} years. {wise.share > 0 ? `Here it used ${Math.round(wise.share * 100)}\u00a0% of the best bet.` : 'Here it did not hold or did not pay the rent.'}
      </p>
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

const IbEnd = ({ view, daily, onAgain, onNew }) => {
  const [copied, setCopied] = useState('');
  const [first, setFirst] = useState(null);   // an earlier result for the same fields of the day
  // The first result of the day stays. A later game of the same day does not replace it.
  useEffect(() => {
    if (!daily) return;
    const stored = ibRead();
    if (stored && stored.date === view.seed) setFirst(stored);
    else ibWrite({ date: view.seed, chips: view.chips, held: view.history.map(item => item.held) });
  }, []);
  const mean = view.history.reduce((sum, item) => sum + item.chance, 0) / view.history.length;
  const style = mean >= 0.9 ? 'You bet with care' : mean >= 0.7 ? 'You took a fair risk' : 'You took large risks';
  const marks = view.history.map(item => (item.held ? '●' : '✕')).join(' ');
  const link = ibLink(view.seed);
  const text = `The injection bet, ${daily ? ibDateText(view.seed) : `game ${view.seed}`}\n${ibChips(view.chips)} chips\n${marks}\n${link}`;
  const head = useRef(null);
  useEffect(() => { if (head.current) head.current.focus({ preventScroll: true }); }, []);
  return (
    <div className="ibet-end">
      <h2 ref={head} tabIndex={-1}>You end with {ibChips(view.chips)} chips.</h2>
      <p>{style}: on average your bets held in {Math.round(mean * 100)} of 100 fields that fit your clues. You started with {InjectionBet.START_CHIPS} chips.</p>
      {first && <p>Your first result for these fields of the day: {ibChips(first.chips)} chips.</p>}
      <ol>{view.history.map(item => <IbMini key={item.id} item={item} />)}</ol>
      <div className="ibet-end__actions">
        <button type="button" className="ibet-go" onClick={() => ibCopy(text, () => setCopied('result'))}>Copy my result</button>
        <button type="button" className="ibet-plain" onClick={() => ibCopy(link, () => setCopied('link'))}>Copy the link to these fields</button>
        <button type="button" className="ibet-plain" onClick={onAgain}>Play again</button>
        <button type="button" className="ibet-plain" onClick={onNew}>Play new fields</button>
      </div>
      <p className="ibet-end__copied" aria-live="polite">{copied === 'result' ? 'Your result is copied.' : copied === 'link' ? 'The link is copied.' : ''}</p>
    </div>
  );
};

const IbAbout = () => (
  <section className="ibet-about" aria-labelledby="ibet-about-title">
    <div>
      <h2 id="ibet-about-title">How the game calculates</h2>
      <p>One well puts salt water at a constant rate into a closed block of rock that is already full of water. Water and rock compress a little, so the pressure rises. After a short start, the rise at the well is</p>
      <p className="ibet-formula">rise = q × (t / S + R)</p>
      <p>q is the rate and t is the time. S is the room for each unit of pressure: area × thickness × porosity × compressibility. R is the resistance near the well:</p>
      <p className="ibet-formula">R = viscosity × ln(4 × area / (1.781 × 31.62 × r²)) / (4π × permeability × thickness)</p>
      <p>The rock can take a limit of pressure rise before it can crack. So the full room is S × limit, and the highest safe rate for T years is limit / (T / S + R). This is the curve in the graph.</p>
      <p>The compressibility is 0.0001 per bar, the viscosity is 0.6 mPa·s and the radius r of the well is 0.1 m. Each number of a field has a range. The real value is inside the range 8 times in 10. A clue makes one range much narrower.</p>
      <p>The rent pays for the site, so your net volume is (rate − rent) × years. If the rock holds, the best possible bet gives your stake back three times, and one third of it gives your stake back once. If it cracks, you lose the stake.</p>
    </div>
    <div>
      <h2>What is simple here</h2>
      <p>The fields are made up. The block is closed on all sides. Most real rock leaks some pressure to its surroundings and takes more.</p>
      <p>There is one well in the centre, one constant rate and the same rock everywhere. The pressure limit is one number. A real limit needs tests and a study of the stress in the rock.</p>
      <p>The five numbers do not depend on each other. In real rock, porosity and permeability often go together.</p>
      <p>Chips are only a score. Use the game to get a feeling for uncertainty, not to design a well.</p>
    </div>
  </section>
);

// ---- the page
const ibDefaultBet = rateMax => ({ rate: Math.round(rateMax * 0.3 / 5) * 5, years: 10 });

const InjectionBetPage = () => {
  const [seed, setSeed] = useState(() => {
    const asked = ibSeedFromAddress();
    return asked === null ? InjectionBet.dailySeed(new Date()) : asked;
  });
  const [round, setRound] = useState(0);
  const game = useMemo(() => InjectionBet.create(seed), [seed, round]);
  const [version, setVersion] = useState(0);
  const view = useMemo(() => game.view(), [game, version]);
  const lines = useMemo(() => (view.phase === 'end' ? [] : game.lines(IB_LINES)), [game, version]);
  const rateMax = view.field.rateMax;
  const [bet, setBet] = useState(() => ibDefaultBet(rateMax));
  const [stake, setStake] = useState(IB_STAKE);
  const [showLines, setShowLines] = useState(true);
  const [result, setResult] = useState(null);
  const [run, setRun] = useState(null);        // { year, chips } while the years run
  const [message, setMessage] = useState('');
  const stage = useRef(null);
  const daily = seed === InjectionBet.dailySeed(new Date());
  const phase = view.phase === 'end' ? 'end' : run ? 'run' : result ? 'result' : 'bet';
  const spec = InjectionBet.FIELDS[view.index];

  const restart = next => {
    setSeed(next);
    setRound(n => n + 1);
    setVersion(0);
    setResult(null);
    setRun(null);
    setMessage('');
    setStake(IB_STAKE);
    setBet(ibDefaultBet(InjectionBet.create(next).view().field.rateMax));
    window.scrollTo(0, 0);
  };
  const newFields = () => {
    const next = 1 + Math.floor(Math.random() * 999999);
    const url = new URL(window.location.href);
    url.searchParams.set('game', String(next));
    window.history.replaceState(null, '', url);
    restart(next);
  };

  const onTest = useCallback(key => {
    if (!game.test(key)) return;
    const range = game.view().ranges[key];
    const info = InjectionBet.LABELS[key];
    setMessage(`${info.test}: ${info.name.toLowerCase()} is now ${ibNum(range.low)} to ${ibNum(range.high)} ${info.unit}.`);
    setVersion(v => v + 1);
  }, [game]);

  const onDrag = useCallback((years, rate) => setBet(old => (old.years === years && old.rate === rate ? old : { years, rate })), []);

  const start = () => {
    const chips = view.chips;
    const next = game.bet({ rate: bet.rate, years: bet.years, stake });
    if (!next) return;
    setResult(next);
    setVersion(v => v + 1);
    setMessage('');
    const top = stage.current;
    if (top && window.innerWidth < 900) top.scrollIntoView({ behavior: ibReduced() ? 'auto' : 'smooth', block: 'start' });
    if (!ibReduced()) setRun({ year: 0.001, chips });
  };

  // The run: the years pass in about 4 seconds. A click or a key ends it.
  const running = run !== null;
  useEffect(() => {
    if (!running || !result) return undefined;
    let frame = 0;
    let first = null;
    let timer = 0;
    const end = result.endYear;
    const ms = ibClamp(IB_RUN_MS * end / result.years, 700, IB_RUN_MS);
    const finish = () => setRun(null);
    // A key that ends the run does nothing else: it must not press the button that gets the focus next.
    const onKey = event => { event.preventDefault(); finish(); };
    const step = stamp => {
      if (first === null) first = stamp;
      const p = Math.min(1, (stamp - first) / ms);
      setRun(old => old && { ...old, year: Math.max(0.001, end * p), done: p === 1 });
      if (p < 1) frame = window.requestAnimationFrame(step);
      else timer = window.setTimeout(finish, result.held ? 500 : 1300);
    };
    frame = window.requestAnimationFrame(step);
    const skip = window.setTimeout(() => {
      window.addEventListener('pointerdown', finish);
      window.addEventListener('keydown', onKey);
    }, 80);
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      window.clearTimeout(skip);
      window.removeEventListener('pointerdown', finish);
      window.removeEventListener('keydown', onKey);
    };
  }, [running, result]);

  const next = () => {
    game.next();
    const after = game.view();
    setResult(null);
    setRun(null);
    setMessage('');
    setStake(IB_STAKE);
    if (after.phase !== 'end') setBet(ibDefaultBet(after.field.rateMax));
    setVersion(v => v + 1);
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
  }), [view, shown]);

  let flow = { fill: 0, press: 0, year: 0, years: bet.years, cracked: false, after: false };
  if (result) {
    const year = run ? run.year : result.endYear;
    const lost = !result.held && (!run || run.done);
    const total = result.rate * year * InjectionBet.YEAR_DAYS;
    const press = result.endYear > 0 ? InjectionBet.rise(result.truth, result.rate, year) / result.truth.limit : 1;
    flow = {
      fill: total / result.room,
      press: lost ? 1 : Math.min(press, 0.999),
      year,
      years: result.years,
      cracked: lost,
      after: !run || !!run.done,
    };
  }

  const total = bet.rate * bet.years * InjectionBet.YEAR_DAYS;
  const chips = run ? run.chips : view.chips;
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
          {phase !== 'end' && <p className="ibet-top__field">Field {view.field.number} of {view.field.count}: <strong>{view.field.name}</strong></p>}
          <p className="ibet-top__chips"><strong>{ibChips(chips)}</strong> chips</p>
        </div>
        <IbSection state={section} flow={flow} label={sectionLabel} />
      </div>

      <p className="ibet-sr" aria-live="polite">{message}{phase === 'result' && result ? `${result.held ? 'The rock held.' : 'The pressure reached the limit.'} ${ibSigned(result.change)} chips.` : ''}</p>

      {phase === 'end' ? (
        <IbEnd view={view} daily={daily} onAgain={() => restart(seed)} onNew={newFields} />
      ) : (
        <div className="ibet-play">
          <section className="ibet-know" aria-labelledby="ibet-know-title">
            <h2 id="ibet-know-title">What we know</h2>
            <p className="ibet-know__story">{view.field.story}</p>
            <IbRows ranges={ranges} prices={view.prices} chips={view.chips} truth={shown} medians={spec.medians} locked={phase !== 'bet'} onTest={onTest} />
            <p className="ibet-know__note">{shown ? 'The dark mark is the real value.' : 'Each range holds the real value 8 times in 10. A clue makes one range narrow.'}</p>
          </section>

          <section className="ibet-bet-area" aria-labelledby="ibet-bet-title">
            <div className="ibet-bet-head">
              <h2 id="ibet-bet-title">{phase === 'result' ? 'The real field' : 'Your bet'}</h2>
              {phase === 'bet' && (
                <label className="ibet-switch">
                  <input type="checkbox" checked={showLines} onChange={event => setShowLines(event.target.checked)} />
                  Show the lines
                </label>
              )}
            </div>
            {phase === 'bet' && view.index === 0 && <p className="ibet-intro">Choose how fast to inject and for how long. If the pressure reaches the limit before the last year, you lose your stake.</p>}
            <IbGraph lines={lines} truth={shown} rent={view.field.rent} rateMax={rateMax} bet={result || bet}
              locked={phase !== 'bet'} showLines={showLines} progress={run ? run.year : null} onChange={onDrag} />
            <p className="ibet-caption">{shown
              ? 'The dark line is the limit of the real field. A bet above it cracks the rock.'
              : `Each line is a field that fits the data. One of them can be close to the real one. The first ${view.field.rent} m³ of each day pay for the site.`}</p>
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
                    <legend>Stake {ibChips(chips * stake)} chips, win up to {ibChips(chips * stake * 2)}</legend>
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

          {phase === 'result' && <IbResult result={result} last={view.index === view.field.count - 1} onNext={next} />}
        </div>
      )}
      <IbAbout />
    </div>
  );
};
