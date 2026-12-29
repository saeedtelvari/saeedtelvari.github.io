// HackathonBuilder.jsx — "Build your own plant" on the GeoHackathon page.
// The visitor picks the main choices of a plant. The page finds that plant in the 720-plant screen
// (HACK_DATA.screen, all on one basis: KNMI 2025 weather, staggered 35-day stops, CO₂ at €80/t)
// and compares it with our pick, the cheapest plant of the screen and the plants the LLM agents picked.
// Every top-level name starts with "hk" or "Hk", because the site bundle shares the global scope.

const { useState, useMemo } = React;

// ---- the engine. Now: a lookup in the static screen. Later: a live mode can replace run() with the
// real models (for example gemini_design in the browser through Pyodide) and keep the same interface.
const HK_DEPTHS = [2500, 2800, 3100, 3200, 3400, 4000];
const HK_CHILLERS = [
  { id: 'absorption', label: 'Absorption', sub: 'driven by hot brine' },
  { id: 'legacy', label: 'Legacy electric', sub: 'old COP' },
  { id: 'screw', label: 'Screw + dry cooler', sub: 'electric' },
  { id: 'tower', label: 'Centrifugal + tower', sub: 'electric, uses water' },
  { id: 'air', label: 'Air-cooled screw', sub: 'electric' },
];
// screen cooling option index for (chiller, free cooling, aquifer store); see coolOptions in hackathon-data.js
const hkCoolIndex = (chiller, fc, ates) => {
  if (chiller === 'absorption') return 0;
  const base = { legacy: 1, screw: 2, tower: 3, air: 4 }[chiller];
  if (!fc) return base;
  if (chiller === 'air' && ates) return 9;
  return base + 4;
};

const HK_BUILDER_ENGINE = {
  mode: 'lookup',
  // design: { doublets, depth, heatPump, chp, chiller, freeCooling, ates }
  run(design) {
    const notes = [];
    let { depth, chiller, freeCooling, ates } = design;
    const snappedDepth = HK_DEPTHS.reduce((best, d) => (Math.abs(d - depth) < Math.abs(best - depth) ? d : best), HK_DEPTHS[0]);
    if (snappedDepth !== depth) notes.push(`Well depth snapped from ${hkFmt(depth)} m to ${hkFmt(snappedDepth)} m, the nearest simulated depth.`);
    if (chiller === 'absorption' && (freeCooling || ates)) {
      notes.push('Free cooling and the aquifer store were simulated with electric chillers only, so they are left out here.');
      freeCooling = false; ates = false;
    }
    if (ates && !(chiller === 'air' && freeCooling)) {
      notes.push('The aquifer store was simulated with the air-cooled chiller and free cooling, so those are switched on.');
      chiller = 'air'; freeCooling = true;
    }
    const cool = hkCoolIndex(chiller, freeCooling, ates);
    const i = HACK_DATA.screen.findIndex(p => p[0] === design.doublets && p[1] === snappedDepth && p[2] === (design.heatPump ? 1 : 0) && p[3] === (design.chp ? 1 : 0) && p[4] === cool);
    return { index: i, row: HACK_DATA.screen[i], notes, used: { ...design, depth: snappedDepth, chiller, freeCooling, ates } };
  },
};

const HK_PRESETS = [
  { label: 'Our pick', design: { doublets: 2, depth: 3200, heatPump: false, chp: true, chiller: 'air', freeCooling: true, ates: true } },
  { label: 'Cheapest in the screen', design: { doublets: 2, depth: 3100, heatPump: false, chp: true, chiller: 'screw', freeCooling: false, ates: false } },
  { label: 'The brief as given', design: { doublets: 1, depth: 2500, heatPump: false, chp: false, chiller: 'absorption', freeCooling: false, ates: false } },
  { label: 'All-electric', design: { doublets: 2, depth: 2800, heatPump: true, chp: false, chiller: 'screw', freeCooling: true, ates: false } },
];

// One colour per model, the same as in the replay video. A ring is a pick for the full brief;
// a filled disc is a pick for the cheapest design only.
const HK_MODEL_COLOR = {
  'DeepSeek V4.1 Flash': '#ff7ab8', 'GPT-6.1 Sol': '#a6dcff', 'GPT-6.2 Sol': '#4fb0ff', 'GPT-6.1 Terra': '#8f9bff',
  'Claude Sonnet 5.5': '#ff9a55', 'Gemini 4 Hydrogen': '#5dffd2', 'GLM 5.3': '#c39bff', 'Qwen 3.8 27B': '#b8e65a', 'GPT-6 Luna': '#e3e8ef',
};

// The LLM picks, each rebuilt on our basis from the model's own tool calls (HACK_DATA.picks).
// The full-brief picks come first, then the rest by cost. A pick keeps its number in every chart.
const hkLlmPicks = () => {
  const picks = HACK_DATA.picks.filter(p => p.model !== 'Our pick').map(p => {
    const brief = p.question.startsWith('brief');
    return {
      name: p.model, brief, q: brief ? 'full brief' : 'cheapest design', lcoe: p.lcoe, co2: p.co2 / 1000, passed: p.passed,
      color: HK_MODEL_COLOR[p.model] || '#c8d2dc',
      design: `${p.doublets} doublet${p.doublets > 1 ? 's' : ''} at ${hkFmt(p.depth)} m · ${p.boiler ? `${p.boiler} MW boiler` : 'no backup boiler'}`,
    };
  });
  picks.sort((a, b) => (b.brief - a.brief) || a.lcoe - b.lcoe);
  picks.forEach((p, i) => { p.n = i + 1; });
  return picks;
};

// Numbered discs that crowd are pushed apart; each one keeps a thin line to its true place (px, py).
// A point with fixed: true (a star, a ring) does not move but still pushes the discs away.
const hkSpread = (pts, need) => {
  const pos = pts.map(p => ({ ...p }));
  for (let it = 0; it < 240; it++) {
    for (let i = 0; i < pos.length; i++) {
      for (let j = i + 1; j < pos.length; j++) {
        const dx = pos[j].x - pos[i].x, dy = pos[j].y - pos[i].y, d = Math.hypot(dx, dy);
        if (d >= need || (pos[i].fixed && pos[j].fixed)) continue;
        const ux = d > 0.01 ? dx / d : 1, uy = d > 0.01 ? dy / d : 0;
        const push = (need - d) / (pos[i].fixed || pos[j].fixed ? 1 : 2);
        if (!pos[i].fixed) { pos[i].x -= ux * push; pos[i].y -= uy * push; }
        if (!pos[j].fixed) { pos[j].x += ux * push; pos[j].y += uy * push; }
      }
    }
  }
  return pos;
};

// One pick on a chart: a dot at its true place, a thin line, and the numbered disc in the model's colour.
const HkPickMark = ({ p, at, r, dim, on, onEnter, onLeave, delay }) => (
  <g className={`hk-pk${p.brief ? ' is-ring' : ''}${dim ? ' is-dim' : ''}${on ? ' is-on' : ''}`} style={{ '--m': p.color, '--d': delay || '0ms' }}
    onPointerEnter={onEnter} onPointerLeave={onLeave}>
    <line x1={at.px} y1={at.py} x2={at.x} y2={at.y} className="hk-pk__lead" />
    <circle cx={at.px} cy={at.py} r={Math.max(2.5, r * 0.24)} className="hk-pk__dot" />
    {on && <circle cx={at.x} cy={at.y} r={r + 5} className="hk-pk__halo" />}
    <circle cx={at.x} cy={at.y} r={r} className="hk-pk__disc" />
    <text x={at.x} y={at.y + r * 0.36} textAnchor="middle" className="hk-pk__n" style={{ fontSize: `${Math.round(r * 1.02)}px` }}>{p.n}</text>
  </g>
);

const hkTestsClass = n => (n >= 13 ? 'is-g' : n >= 10 ? 'is-a' : 'is-r');
// keeps a pick's tooltip inside the chart near the left and right edges
const hkTipSide = f => (f < 0.25 ? ' hk-tip--atleft' : f > 0.75 ? ' hk-tip--atright' : '');

const HkSeg = ({ label, value, options, onChange }) => (
  <div className="hk-bld__field">
    <span className="hk-bld__label">{label}</span>
    <div className="hk-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, text, sub]) => (
        <button key={String(v)} type="button" role="radio" aria-checked={value === v} className={`hk-seg__opt${value === v ? ' is-on' : ''}`} onClick={() => onChange(v)}>
          {text}{sub && <small>{sub}</small>}
        </button>
      ))}
    </div>
  </div>
);

const HkToggle = ({ label, sub, checked, onChange, disabled }) => (
  <label className={`hk-tog${checked ? ' is-on' : ''}${disabled ? ' is-off' : ''}`}>
    <input type="checkbox" checked={checked} disabled={disabled} onChange={e => onChange(e.target.checked)} />
    <span className="hk-tog__sw" aria-hidden="true" />
    <span><strong>{label}</strong>{sub && <small>{sub}</small>}</span>
  </label>
);

// A small drawing of the plant that follows the choices.
const HkBuilderSketch = ({ d }) => {
  const top = 44;
  const y = km => top + km * 30;
  const wellY = y(d.depth / 1000);
  const xs = d.doublets === 1 ? [220] : d.doublets === 2 ? [180, 260] : [150, 220, 290];
  const temp = Math.round(12 + 30 * d.depth / 1000);
  const parts = [
    [d.heatPump ? 'heat pump' : 'gas boiler', ''],
    ...(d.chp ? [['CHP', 'hk-c-heat']] : []),
    [d.chiller === 'absorption' ? 'absorption' : 'chiller', 'hk-c-cool'],
    ...(d.freeCooling ? [['free cooling', 'hk-c-cool']] : []),
  ];
  return (
    <svg viewBox="0 0 440 180" className="hk-bld__sketch" aria-hidden="true">
      <rect x="0" y="0" width="440" height={top} className="hk-bld__sky" />
      <rect x="0" y={top} width="440" height={180 - top} className="hk-bld__ground" />
      <rect x="0" y={wellY - 5} width="440" height="10" className="hk-bld__res" />
      <text x="432" y={wellY - 9} textAnchor="end" className="hk-bld__t hk-c-heat">{temp} °C at {(d.depth / 1000).toFixed(2)} km</text>
      {xs.map(x => (
        <g key={x}>
          <path d={`M${x - 7} ${top - 6} L${x - 7} ${wellY}`} className="hk-bld__well hk-bld__well--hot" />
          <path d={`M${x + 7} ${top - 6} L${x + 7} ${wellY}`} className="hk-bld__well hk-bld__well--cold" />
        </g>
      ))}
      <rect x="44" y="8" width="352" height="24" rx="5" className="hk-bld__plant" />
      {parts.map(([t, c], i) => <text key={t} x={44 + 352 / parts.length * (i + 0.5)} y="24" textAnchor="middle" className={`hk-bld__t ${c}`}>{t}</text>)}
      {d.ates && <g><path d={`M70 ${top - 6} L70 ${y(0.25)} M84 ${top - 6} L84 ${y(0.25)}`} className="hk-bld__well hk-bld__well--cold" /><text x="92" y={y(0.25)} className="hk-bld__t hk-c-cool">ATES</text></g>}
      {[1, 2, 3, 4].map(km => <text key={km} x="6" y={y(km) + 3} className="hk-bld__axis">{km} km</text>)}
    </svg>
  );
};

const HkBuilder = () => {
  const [design, setDesign] = useState(HK_PRESETS[0].design);
  const [hover, setHover] = useState(null);
  const set = patch => setDesign(d => ({ ...d, ...patch }));
  const result = useMemo(() => HK_BUILDER_ENGINE.run(design), [design]);
  const { screen } = HACK_DATA;
  const row = result.row;
  const valid = screen.filter(p => p[5]);
  const optimum = valid.reduce((b, p) => (!b || p[6] < b[6] ? p : b), null);
  const ourIdx = HK_BUILDER_ENGINE.run(HK_PRESETS[0].design).index;
  const ours = screen[ourIdx];
  const rank = row ? valid.filter(p => p[6] < row[6]).length : 0;
  const picks = useMemo(hkLlmPicks, []);
  const W = 640, H = 380, L = 50, R = 14, T = 14, B = 40;
  const x = hkScale(3.5, 14.5, L, W - R);
  const y = hkScale(30, 50, H - B, T);
  const clampY = v => Math.max(30, Math.min(50, v));
  const at = useMemo(() => hkSpread([
    ...picks.map(p => ({ x: x(p.co2), y: y(clampY(p.lcoe)), px: x(p.co2), py: y(clampY(p.lcoe)) })),
    { x: x(ours[7]), y: y(ours[6]), fixed: true }, { x: x(optimum[7]), y: y(optimum[6]), fixed: true },
  ], 19).slice(0, picks.length), [picks]);
  const hp = hover !== null ? picks[hover] : null;
  const diff = (a, b) => `${a - b >= 0 ? '+' : '−'}€${Math.abs(a - b).toFixed(2)}`;
  return (
    <div className="hk-bld">
      <div className="hk-bld__controls">
        <div className="hk-bld__presets">
          <span className="hk-bld__label">Start from</span>
          {HK_PRESETS.map(p => <button key={p.label} type="button" className="hk-chip" onClick={() => setDesign(p.design)}>{p.label}</button>)}
        </div>
        <HkSeg label="Doublets" value={design.doublets} onChange={v => set({ doublets: v })} options={[[1, '1'], [2, '2'], [3, '3']]} />
        <div className="hk-bld__field">
          <span className="hk-bld__label">Well depth <b>{hkFmt(design.depth)} m</b> <small>· {Math.round(12 + 30 * design.depth / 1000)} °C brine</small></span>
          <input type="range" min="2500" max="4000" step="50" value={design.depth} onChange={e => set({ depth: +e.target.value })} aria-label="Well depth in metres" />
          <div className="hk-bld__ticks" aria-hidden="true">{HK_DEPTHS.map(d => <i key={d} style={{ left: `${(d - 2500) / 1500 * 100}%` }} title={`${d} m`} />)}</div>
        </div>
        <HkSeg label="Heat top-up to 100 °C" value={design.heatPump} onChange={v => set({ heatPump: v })} options={[[false, 'Gas boiler'], [true, 'Heat pump']]} />
        <HkToggle label="CHP on the co-produced gas" sub="burns the gas that comes up with the brine" checked={design.chp} onChange={v => set({ chp: v })} />
        <div className="hk-bld__field">
          <span className="hk-bld__label">Chiller</span>
          <div className="hk-seg hk-seg--wrap" role="radiogroup" aria-label="Chiller">
            {HK_CHILLERS.map(c => (
              <button key={c.id} type="button" role="radio" aria-checked={design.chiller === c.id} className={`hk-seg__opt${design.chiller === c.id ? ' is-on' : ''}`} onClick={() => set({ chiller: c.id })}>
                {c.label}<small>{c.sub}</small>
              </button>
            ))}
          </div>
        </div>
        <HkToggle label="Free cooling" sub="outdoor air on cool days" checked={design.freeCooling} onChange={v => set({ freeCooling: v, ates: v ? design.ates : false })} disabled={design.chiller === 'absorption'} />
        <HkToggle label="Aquifer cold store (ATES)" sub="3 well pairs, charged by winter air" checked={design.ates} onChange={v => set(v ? { ates: true, chiller: 'air', freeCooling: true } : { ates: false })} disabled={design.chiller === 'absorption'} />
        <HkBuilderSketch d={result.used} />
      </div>

      <div className="hk-bld__out">
        {row && (
          <div className={`hk-bld__result${row[5] ? ' is-ok' : ' is-bad'}`} aria-live="polite">
            <p className="hk-bld__verdict">{row[5] ? '✓ Meets every rule on every day' : `✕ Misses ${hkFmt(row[9], 1)} MWh of cooling`}</p>
            <div className="hk-bld__kpis">
              <div><strong>€{row[6].toFixed(2)}</strong><span>per MWh</span></div>
              <div><strong>{row[7].toFixed(2)}</strong><span>kt CO₂ a year</span></div>
              <div><strong>€{row[8].toFixed(1)} M</strong><span>to build</span></div>
              <div><strong>{hkFmt(row[10])}</strong><span>MWh gas bought</span></div>
            </div>
            <p className="hk-bld__cmp">
              {row[5] ? <span>Cheaper than {Math.round((1 - rank / valid.length) * 100)} % of the {valid.length} plants that meet every rule. </span> : null}
              Against our pick: <b>{diff(row[6], ours[6])}/MWh</b>, <b>{row[7] - ours[7] >= 0 ? '+' : '−'}{Math.abs(row[7] - ours[7]).toFixed(2)} kt CO₂</b>.
              {' '}Against the cheapest plant of the screen: <b>{diff(row[6], optimum[6])}/MWh</b>.
            </p>
            {result.notes.map(n => <p key={n} className="hk-bld__snap">↳ {n}</p>)}
          </div>
        )}
        <figure className="hk-figure hk-bld__fig">
          <div className="hk-chart-wrap">
          <svg viewBox={`0 0 ${W} ${H}`} className="hk-chart" role="img" aria-label="Your plant on cost against CO2, next to the other 719 plants, our pick, the cheapest plant of the screen and the numbered LLM picks.">
            {[30, 35, 40, 45, 50].map(v => <g key={v} className="hk-grid"><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
            {[4, 6, 8, 10, 12, 14].map(v => <g key={v} className="hk-grid"><text x={x(v)} y={H - B + 18} textAnchor="middle">{v}</text></g>)}
            <text className="hk-axis-title" x={(L + W) / 2} y={H - 6} textAnchor="middle">CO₂, kt a year</text>
            <text className="hk-axis-title" x="13" y={(T + H - B) / 2} textAnchor="middle" transform={`rotate(-90 13 ${(T + H - B) / 2})`}>€ per MWh</text>
            <g className="hk-bld__cloud">{screen.map((p, i) => p[6] <= 50 && <circle key={i} cx={x(p[7])} cy={y(p[6])} r="2.2" className={p[5] ? '' : 'is-bad'} />)}</g>
            {picks.map((p, i) => (
              <HkPickMark key={p.n} p={p} at={at[i]} r={8.5} dim={hp && hp.name !== p.name} on={hover === i}
                onEnter={() => setHover(i)} onLeave={() => setHover(null)} />
            ))}
            <g className="hk-bld__opt"><circle cx={x(optimum[7])} cy={y(optimum[6])} r="7" /><text x={x(optimum[7]) + 11} y={y(optimum[6]) + 16}>cheapest in the screen</text></g>
            <g className="hk-star"><path transform={`translate(${x(ours[7])} ${y(ours[6])})`} d="M0 -12 L3.5 -3.8 L11.4 -3.7 L5.2 1.6 L7.3 9.8 L0 5.2 L-7.3 9.8 L-5.2 1.6 L-11.4 -3.7 L-3.5 -3.8 Z" />{result.index !== ourIdx && <text x={x(ours[7]) - 14} y={y(ours[6]) + 4} textAnchor="end" className="hk-star__label">our pick</text>}</g>
            {row && row[6] <= 50 && (
              <g className="hk-bld__you" key={result.index}>
                <circle cx={x(row[7])} cy={y(row[6])} r="13" className="hk-bld__you-ring" />
                <circle cx={x(row[7])} cy={y(row[6])} r="6" className="hk-bld__you-dot" />
                <text x={x(row[7]) + 18} y={y(row[6]) - 10}>{result.index === ourIdx ? 'your plant = our pick' : result.index === screen.indexOf(optimum) ? 'your plant = the cheapest' : 'your plant'}</text>
              </g>
            )}
            {row && row[6] > 50 && <text x={W - R - 6} y={T + 14} textAnchor="end" className="hk-bld__off">your plant is off the chart: €{row[6].toFixed(2)}/MWh</text>}
          </svg>
          {hp && (
            <div className={`hk-tip hk-tip--float${hkTipSide(at[hover].x / W)}`} style={{ left: `${at[hover].x / W * 100}%`, top: `${(at[hover].y - 6) / H * 100}%` }}>
              <strong>{hp.n} · {hp.name} · {hp.q}</strong>
              <span>{hp.design}</span>
              <span>€{hp.lcoe.toFixed(2)}/MWh · {hp.co2.toFixed(2)} kt CO₂</span>
              <span>meets {hp.passed} of our 13 stress tests</span>
            </div>
          )}
          </div>
          <div className="hk-legend hk-legend--small">
            <span className="hk-key hk-key--you">your plant</span>
            <span className="hk-key hk-key--star">our pick</span>
            <span className="hk-key hk-key--opt">cheapest plant in the screen</span>
            <span className="hk-key hk-key--pkring">LLM pick for the full brief</span>
            <span className="hk-key hk-key--pkfill">LLM pick for the cheapest design only</span>
          </div>
          <HkPickChips picks={picks} hover={hover} onHover={setHover} />
          <figcaption>
            The grey cloud is the 720-plant screen. Most LLM picks sit below it on cost: they also tune boiler size, return temperatures and pumps, which the screen holds fixed,
            and most of them drop the backup that our stress tests need. The numbers match section 05c. Move over a disc to see its tests.
          </figcaption>
        </figure>
      </div>
    </div>
  );
};

// ---- the agents' picks against the 720-plant screen
// Three views: the picks for the full brief (the baseline), the picks for the cheapest design only, or both.
const HK_VS_VIEWS = [
  { id: 'brief', label: 'Full brief', sub: 'CO₂ at €180/t, a trip on the coldest days' },
  { id: 'cheap', label: 'Cheapest design only', sub: 'no margin asked for' },
  { id: 'all', label: 'Both questions', sub: 'ring: full brief · filled: cheapest' },
];

// The pick legend of the builder chart: one chip for each pick, with its number and its model.
const HkPickChips = ({ picks, hover, onHover }) => (
  <div className="hk-pkchips">
    {picks.map((p, i) => (
      <span key={p.n} className={`hk-pkchip${p.brief ? ' is-ring' : ''}${hover === i ? ' is-on' : ''}${hover !== null && picks[hover].name !== p.name ? ' is-dim' : ''}`}
        style={{ '--m': p.color }} onPointerEnter={() => onHover(i)} onPointerLeave={() => onHover(null)}>
        <i>{p.n}</i>{p.name}{p.brief ? ' · full brief' : ''}
      </span>
    ))}
  </div>
);

const HkLlmVsScreen = () => {
  const { screen } = HACK_DATA;
  const [view, setView] = useState('brief');
  const [hover, setHover] = useState(null); // index into picks
  const [ref, seen] = useHkSeen(0.2);
  const picks = useMemo(hkLlmPicks, []);
  const valid = screen.filter(p => p[5]);
  const optimum = valid.reduce((b, p) => (!b || p[6] < b[6] ? p : b), null);
  const ours = screen[HK_BUILDER_ENGINE.run(HK_PRESETS[0].design).index];
  const beat = picks.filter(p => p.lcoe < optimum[6]).length;
  // the screen's best trade-off line: no other valid plant is both cheaper and lower in CO2
  const front = valid.filter(p => !valid.some(o => o !== p && o[6] <= p[6] && o[7] <= p[7] && (o[6] < p[6] || o[7] < p[7]))).sort((a, b) => a[7] - b[7]);
  const inView = (p, id) => id === 'all' || p.brief === (id === 'brief');
  const shown = picks.map((p, i) => i).filter(i => inView(picks[i], view));
  const W = 720, H = 620, L = 54, R = 14, T = 14, B = 46;
  const X0 = 3.5, X1 = 11.5, Y0 = 31, Y1 = 39.5;
  const x = hkScale(X0, X1, L, W - R);
  const y = hkScale(Y0, Y1, H - B, T);
  const at = useMemo(() => {
    const pos = hkSpread([
      ...shown.map(i => ({ x: x(picks[i].co2), y: y(Math.min(picks[i].lcoe, Y1 - 0.4)), px: x(picks[i].co2), py: y(Math.min(picks[i].lcoe, Y1 - 0.4)) })),
      { x: x(ours[7]), y: y(ours[6]), fixed: true }, { x: x(optimum[7]), y: y(optimum[6]), fixed: true },
    ], 30);
    const m = {};
    shown.forEach((i, k) => { m[i] = pos[k]; });
    return m;
  }, [view]);
  const hp = hover !== null && at[hover] ? picks[hover] : null;
  const pick = id => { setView(id); setHover(null); };
  const groups = view === 'all' ? [true, false] : [view === 'brief'];
  const row = i => {
    const p = picks[i];
    return (
      <li key={p.n} className={`hk-vs__row${hover === i ? ' is-on' : ''}${hp && hp.name !== p.name ? ' is-dim' : ''}`} style={{ '--m': p.color }}
        onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
        <span className={`hk-vs__n${p.brief ? ' is-ring' : ''}`}>{p.n}</span>
        <span className="hk-vs__who"><strong>{p.name}</strong><small>{p.design}</small></span>
        <b className={p.lcoe < optimum[6] ? 'is-below' : ''}>{p.lcoe.toFixed(2)}</b>
        <span className="hk-vs__kt">{p.co2.toFixed(1)}</span>
        <span className={`hk-vs__tests ${hkTestsClass(p.passed)}`}><i style={{ width: `${p.passed / 13 * 100}%` }} /><em>{p.passed}/13</em></span>
      </li>
    );
  };
  return (
    <HkSection id="vsscreen" kicker="05c · The agents against the screen" title={`${beat} of ${picks.length} agent picks beat the cheapest plant of my screen`}
      intro="My screen holds boiler size, return temperatures and pumps fixed. The agents could tune them, and most of their picks land below the whole screen on cost. The catch is in the last column: the three cheapest picks kept almost no backup boiler, so they pass only 4 of our 13 stress tests.">
      <div ref={ref} className={`hk-vs${seen ? ' is-in' : ''}`}>
        <div className="hk-seg hk-vs__tabs" role="tablist" aria-label="Which question the models answered">
          {HK_VS_VIEWS.map(v => (
            <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={`hk-seg__opt${view === v.id ? ' is-on' : ''}`} onClick={() => pick(v.id)}>
              {v.label} · {picks.filter(p => inView(p, v.id)).length}<small>{v.sub}</small>
            </button>
          ))}
        </div>
        <figure className="hk-figure hk-vs__fig">
          <div className="hk-chart-wrap">
            <svg viewBox={`0 0 ${W} ${H}`} className="hk-chart" role="img" aria-label="The 720-plant screen, its best trade-off line, our pick, the cheapest plant of the screen and the numbered picks of the LLM agents, on cost against CO2. Each model has one colour.">
              <defs><clipPath id="hk-vs-clip"><rect x={L} y={T} width={W - L - R} height={H - T - B} /></clipPath></defs>
              {[31, 32, 33, 34, 35, 36, 37, 38, 39].map(v => <g key={v} className="hk-grid"><line x1={L} x2={W - R} y1={y(v)} y2={y(v)} /><text x={L - 8} y={y(v) + 4} textAnchor="end">{v}</text></g>)}
              {[4, 5, 6, 7, 8, 9, 10, 11].map(v => <g key={v} className="hk-grid"><text x={x(v)} y={H - B + 20} textAnchor="middle">{v}</text></g>)}
              <text className="hk-axis-title" x={(L + W) / 2} y={H - 6} textAnchor="middle">CO₂, kt a year</text>
              <text className="hk-axis-title" x="13" y={(T + H - B) / 2} textAnchor="middle" transform={`rotate(-90 13 ${(T + H - B) / 2})`}>€ per MWh, every pick rebuilt with CO₂ at €80/t</text>
              <g clipPath="url(#hk-vs-clip)">
                <rect x={L} y={y(optimum[6])} width={W - L - R} height={y(Y0) - y(optimum[6])} className="hk-vs__below" />
                <g className="hk-bld__cloud">{screen.map((p, i) => p[6] <= Y1 + 1 && p[7] <= X1 + 1 && <circle key={i} cx={x(p[7])} cy={y(p[6])} r="2.6" className={p[5] ? '' : 'is-bad'} />)}</g>
                <polyline className="hk-vs__front" points={front.map(p => `${x(p[7])},${y(p[6])}`).join(' ')} />
              </g>
              <text x={W - R - 8} y={y(optimum[6]) + 18} textAnchor="end" className="hk-vs__belowtxt">cheaper than every plant of the screen</text>
              <g className="hk-bld__opt"><circle cx={x(optimum[7])} cy={y(optimum[6])} r="8" /></g>
              <g className="hk-star"><path transform={`translate(${x(ours[7])} ${y(ours[6])})`} d="M0 -13 L3.8 -4.2 L12.4 -4 L5.6 1.8 L7.9 10.6 L0 5.6 L-7.9 10.6 L-5.6 1.8 L-12.4 -4 L-3.8 -4.2 Z" /></g>
              <text x={x(ours[7]) + 16} y={y(ours[6]) - 10} className="hk-star__label">our pick</text>
              <g key={view}>
                {shown.map((i, k) => (
                  <HkPickMark key={picks[i].n} p={picks[i]} at={at[i]} r={13} dim={hp && hp.name !== picks[i].name} on={hover === i} delay={`${k * 70}ms`}
                    onEnter={() => setHover(i)} onLeave={() => setHover(null)} />
                ))}
                {shown.filter(i => picks[i].lcoe > Y1).map(i => (
                  <text key={`off${i}`} x={at[i].x + 20} y={at[i].y + 5} className="hk-vs__off">↑ off the chart: €{picks[i].lcoe.toFixed(2)}</text>
                ))}
              </g>
            </svg>
            {hp && (
              <div className={`hk-tip hk-tip--float${hkTipSide(at[hover].x / W)}`} style={{ left: `${at[hover].x / W * 100}%`, top: `${(at[hover].y - 8) / H * 100}%` }}>
                <strong>{hp.n} · {hp.name} · {hp.q}</strong>
                <span>{hp.design}</span>
                <span>€{hp.lcoe.toFixed(2)}/MWh · {hp.co2.toFixed(2)} kt CO₂ · {hp.passed} of 13 stress tests</span>
              </div>
            )}
          </div>
          <div className="hk-legend hk-legend--small">
            <span className="hk-key" style={{ '--key': 'rgba(135,150,170,0.6)' }}>a plant of the screen</span>
            <span className="hk-key hk-key--front">the screen’s best trade-offs</span>
            <span className="hk-key hk-key--opt">cheapest plant in the screen</span>
            <span className="hk-key hk-key--star">our pick</span>
          </div>
        </figure>
        <ol className="hk-vs__legend">
          <li className="hk-vs__lhead" aria-hidden="true"><span>Model · its pick</span><span>€/MWh</span><span>kt CO₂</span><span>Stress tests</span></li>
          <li className="hk-vs__row is-ours">
            <span className="hk-vs__n is-star">★</span>
            <span className="hk-vs__who"><strong>Our pick</strong><small>2 doublets at 3,200 m · 33 MW boiler · ATES · €36.35 in its final run</small></span>
            <b>{ours[6].toFixed(2)}</b><span className="hk-vs__kt">{ours[7].toFixed(1)}</span>
            <span className="hk-vs__tests is-g"><i style={{ width: '100%' }} /><em>13/13</em></span>
          </li>
          {groups.map(g => (
            <React.Fragment key={String(g)}>
              <li className="hk-vs__grp"><span className={`hk-vs__gk${g ? ' is-ring' : ''}`} />{g ? 'Full brief: CO₂ at €180/t, a trip on the coldest days' : 'Cheapest design only: no margin asked for'}</li>
              {shown.filter(i => picks[i].brief === g).map(row)}
            </React.Fragment>
          ))}
          <li className="hk-vs__foot">
            {view !== 'cheap' && <span>Gemini 4 Hydrogen gave no answer to the brief: its command-line tool cut the long prompt. Qwen 3.8 27B and GLM 5.3 were not run on the brief. </span>}
            One colour for each model. A ring is a pick for the full brief, a filled disc a pick for the cheapest design only. Green cost: cheaper than every plant of the screen.
          </li>
        </ol>
      </div>
    </HkSection>
  );
};

const HkBuild = () => (
  <HkSection id="build" kicker="08 · Your turn" title="Build your own plant"
    intro="Choose the main parts of a plant. The page finds the same plant among the 720 that I simulated, each for a full year on the same basis, and shows its cost, its CO₂ and whether it meets demand. If you choose something that was not simulated, the page uses the nearest simulated plant and says so.">
    <HkBuilder />
  </HkSection>
);

Object.assign(window, { HkBuild, HkLlmVsScreen, HK_BUILDER_ENGINE });
