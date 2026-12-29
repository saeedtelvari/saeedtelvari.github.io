// HackathonAgent.jsx — the agent section of the GeoHackathon page: the workflow as a flowchart.
// It uses the helpers of HackathonPage.jsx (hkReduced, useHkSeen, HkSection).
// Every top-level name starts with "hk" or "Hk", because the site bundle shares the global scope.

const { useState, useEffect } = React;

// ---- small pictograms, drawn in a 24 x 24 box with the current colour
const HK_GLYPHS = {
  brief: 'M6 3h9l4 4v14H6z M15 3v4h4 M9 11h7 M9 14h7 M9 17h5',
  weather: 'M8 15a4 4 0 1 1 1-7.9 5 5 0 0 1 9.6 2A3.5 3.5 0 0 1 18 16H8z M5 19l-1 2 M10 19l-1 2 M15 19l-1 2',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4 21c0-4 3.6-7 8-7s8 3 8 7',
  chip: 'M7 7h10v10H7z M10 3v4 M14 3v4 M10 17v4 M14 17v4 M3 10h4 M3 14h4 M17 10h4 M17 14h4 M10 10h4v4h-4z',
  tools: 'M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8 6.2 21l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.5 2.5-2.2-.6-.6-2.2z',
  sim: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z M12 2v3 M12 19v3 M4.9 4.9l2.1 2.1 M17 17l2.1 2.1 M2 12h3 M19 12h3 M4.9 19.1L7 17 M17 7l2.1-2.1',
  shield: 'M12 3l8 3v6c0 4.6-3.4 8.3-8 9-4.6-.7-8-4.4-8-9V6z M8.5 12l2.5 2.5 4.5-5',
  star: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  curve: 'M3 20h18 M4 19c3 0 4-13 8-13s5 13 8 13 M12 6v13',
  memory: 'M5 5h14v4H5z M5 10h14v4H5z M5 15h14v4H5z M8 7h.01 M8 12h.01 M8 17h.01',
  sandbox: 'M4 7l8-4 8 4v10l-8 4-8-4z M4 7l8 4 8-4 M12 11v10',
  drill: 'M9 2h6v4H9z M12 6v6 M8 12h8l-2 10h-4z',
  flame: 'M12 21c-4 0-7-3-7-7 0-4 4-6 4-10 3 2 5 4 5 7 1-1 2-2 2-4 2 2 3 4 3 7 0 4-3 7-7 7z',
  snow: 'M12 2v20 M4 7l16 10 M20 7L4 17 M9 3l3 3 3-3 M9 21l3-3 3 3',
  calendar: 'M4 6h16v15H4z M4 10h16 M8 3v5 M16 3v5 M8 14h3v3H8z',
  gas: 'M7 21V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v16 M5 21h12 M15 9h2a2 2 0 0 1 2 2v5a1 1 0 0 0 2 0V8l-3-3',
  wind: 'M3 9h11a3 3 0 1 0-3-3 M3 14h15a3 3 0 1 1-3 3 M3 19h7',
  doublet: 'M7 3v13c0 3 2 5 5 5s5-2 5-5V3 M5 6l2-3 2 3 M15 18l2 3 2-3',
  coin: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z M15 9a3 3 0 0 0-5.6 1.5V14 M8 12h5 M8 14.5h5 M9.5 17H15',
  scale: 'M12 3v18 M5 21h14 M4 8h16 M7 8l-3 6a3 3 0 0 0 6 0z M17 8l-3 6a3 3 0 0 0 6 0z',
};

const HkGlyph = ({ name, size = 20, className = '' }) => (
  <svg className={`hk-glyph ${className}`} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
    <path d={HK_GLYPHS[name]} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

// A glyph placed inside an SVG figure.
const HkSvgGlyph = ({ name, x, y, size = 22, className = '' }) => (
  <g transform={`translate(${x} ${y}) scale(${size / 24})`} className={`hk-svgglyph ${className}`}>
    <path d={HK_GLYPHS[name]} fill="none" stroke="currentColor" strokeWidth={1.7 * 24 / size} strokeLinecap="round" strokeLinejoin="round" />
  </g>
);

// ---- 1. the agent: the workflow as a flowchart, like the submitted diagram
const HK_TOOL_GROUPS = [
  ['Simulate', ['run_design', 'screen', 'sensitivity', 'stress_test', 'cross_check', 'reservoir_simulation'], 'sim'],
  ['Inspect + decide', ['describe_inputs', 'list_models', 'get_run', 'compare_runs', 'log_option'], 'plain'],
  ['Extend', ['write_model'], 'gate'],
  ['Talk + remember', ['ask_user', 'memory_read', 'memory_write'], 'plain'],
];
const HK_GATES = [['2', 'Hard rules', 'every day'], ['3', 'Energy balance', 'in equals out'], ['4', 'Second solver', 'GEMINI’s own'], ['5', 'Sanity bounds', 'Carnot, T order, pumps']];

// The packet's routes in the figure (viewBox 1200 x 660).
const HK_ROUTES = {
  ask: 'M205 470 L246 470',
  think: 'M360 300 L360 250',
  call: 'M474 236 L562 236',
  tool: 'M650 250 L650 252',
  sim: 'M738 160 L776 160 L776 175',
  chain: 'M842 140 L842 330',
  gate: 'M1016 300 L1016 572 L1000 572',
  fail: 'M566 600 L358 600 L358 528',
  answer: 'M360 64 L360 34 L1110 34 L1110 64',
};
const HK_FLOW_STEPS = [
  { at: ['engineer'], route: 'ask', n: 1, say: 'The engineer asks one question in plain words: which design meets the demand of the district?' },
  { at: ['agent'], route: 'think', say: 'The LLM plans the study. It reads the brief and the weather, and its memory of earlier runs. It never writes a number itself.' },
  { at: ['gate1', 'tools'], route: 'call', n: 2, say: 'It calls a tool: run_design, with the wells, the engine and the boiler that it chose. Gate 1 checks every argument first.' },
  { at: ['sim'], route: 'sim', n: 3, say: 'Deterministic models run the plant for a full year, day by day, on the component models of GEMINI.' },
  { at: ['gatebar'], route: 'gate', n: 4, gates: { 2: 'ok', 3: 'fail' }, say: 'Gates 2 to 5 check the run. Here the energy balance does not close, so the run is rejected.' },
  { at: ['agent'], route: 'fail', fail: true, gates: { 2: 'ok', 3: 'fail' }, say: 'The rejection goes back to the LLM with its reason. The run cannot be cited. The agent changes the design and calls the tool again.' },
  { at: ['gate1', 'tools', 'sim'], route: 'chain', n: 3, say: 'The models run a new full year, day by day.' },
  { at: ['gatebar'], route: 'gate', n: 4, gates: { 2: 'ok', 3: 'ok', 4: 'ok', 5: 'ok' }, say: 'This time every gate passes. The run goes into the ledger, and now it can be cited.' },
  { at: ['gate6', 'answer'], route: 'answer', n: 5, say: 'Gate 6 traces every number in the answer back to a run, with its unit. Only then does the engineer see the design.' },
];

const HkFlowchart = () => {
  const [ref, seen] = useHkSeen(0.25);
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (!seen || paused || hkReduced()) return undefined;
    const t = setInterval(() => setStep(s => (s + 1) % HK_FLOW_STEPS.length), 3200);
    return () => clearInterval(t);
  }, [seen, paused]);
  const cur = HK_FLOW_STEPS[step];
  const on = id => (cur.at.includes(id) ? ' is-on' : '');
  const gateState = n => (cur.gates && cur.gates[n]) || '';
  const box = (x, y, w, h, cls, rx = 12) => <rect x={x} y={y} width={w} height={h} rx={rx} className={cls} />;
  return (
    <figure ref={ref} className={`hk-flowchart${seen ? ' is-in' : ''}${paused ? ' is-paused' : ''}`}
      onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}>
      <div className="hk-flowchart__scroll">
        <svg viewBox="0 0 1200 660" className="hk-fc" role="img" aria-labelledby="hk-fc-title hk-fc-desc">
          <title id="hk-fc-title">How the design agent works</title>
          <desc id="hk-fc-desc">The engineer asks the design agent. The LLM calls 15 tools; gate 1 checks the arguments. Deterministic models on GEMINI run the plant for a year. Gates 2 to 5 check every run and send failures back to the LLM. Gate 6 checks that every number in the answer traces to a run.</desc>
          <defs>
            <marker id="hk-ar" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
              <path d="M0 0 L10 5 L0 10 z" fill="context-stroke" />
            </marker>
            <filter id="hk-glow" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="4" /></filter>
          </defs>

          {/* arrows */}
          <g className="hk-fc__wires">
            <path d="M205 140 L246 140" className="hk-wire" markerEnd="url(#hk-ar)" />
            <path d="M205 275 L246 275" className="hk-wire" markerEnd="url(#hk-ar)" />
            <path d="M205 470 L246 470" className="hk-wire hk-wire--strong" markerEnd="url(#hk-ar)" />
            <path d="M246 500 L205 500" className="hk-wire hk-wire--dash" markerEnd="url(#hk-ar)" />
            <path d="M474 236 L562 236" className="hk-wire hk-wire--strong" markerEnd="url(#hk-ar)" />
            <path d="M738 160 L770 160" className="hk-wire hk-wire--blue" markerEnd="url(#hk-ar)" />
            <path d="M738 376 L770 376" className="hk-wire hk-wire--blue" markerEnd="url(#hk-ar)" />
            <path d="M738 448 L770 448" className="hk-wire hk-wire--rust" markerEnd="url(#hk-ar)" />
            <path d="M1016 300 L1016 540" className="hk-wire hk-wire--blue" markerEnd="url(#hk-ar)" />
            <path d="M566 600 L358 600 L358 530" className="hk-wire hk-wire--rust" markerEnd="url(#hk-ar)" />
            <path d="M360 64 L360 34 L1110 34 L1110 60" className="hk-wire hk-wire--rust" markerEnd="url(#hk-ar)" />
            <path d="M1110 352 L1110 336" className="hk-wire hk-wire--blue" markerEnd="url(#hk-ar)" />
            <text x="352" y="624" textAnchor="end" className="hk-fc__note"><tspan className="hk-fc__pass">pass → run ledger, citable</tspan></text>
            <text x="352" y="642" textAnchor="end" className="hk-fc__note"><tspan className="hk-fc__fail">fail → error back to the LLM</tspan></text>
          </g>

          {/* inputs */}
          <g className={`hk-node2${on('brief')}`}>
            {box(10, 64, 195, 150, 'hk-fc__card')}
            <HkSvgGlyph name="brief" x={24} y={78} />
            <text x="54" y="96" className="hk-fc__h">Challenge brief</text>
            <text x="24" y="124" className="hk-fc__t">Daily heating + cooling,</text>
            <text x="24" y="142" className="hk-fc__t">every day of a year</text>
            <text x="24" y="164" className="hk-fc__t">Reservoir, brine, gas</text>
            <text x="24" y="186" className="hk-fc__t hk-fc__t--muted">limits on the wells</text>
            <text x="24" y="203" className="hk-fc__t hk-fc__t--muted">and on their uptime</text>
          </g>
          <g className={`hk-node2${on('weather')}`}>
            {box(10, 230, 195, 100, 'hk-fc__card')}
            <HkSvgGlyph name="weather" x={24} y={244} />
            <text x="54" y="262" className="hk-fc__h">Weather year</text>
            <text x="24" y="290" className="hk-fc__t">KNMI Schiphol, daily</text>
            <text x="24" y="310" className="hk-fc__t hk-fc__t--muted">chiller lift, free cooling</text>
          </g>
          <g className={`hk-node2${on('engineer')}`}>
            {box(10, 412, 195, 124, 'hk-fc__card hk-fc__card--white')}
            <HkSvgGlyph name="person" x={24} y={424} />
            <text x="54" y="442" className="hk-fc__h">Engineer</text>
            <text x="24" y="468" className="hk-fc__t hk-fc__t--quote">“Which design</text>
            <text x="24" y="485" className="hk-fc__t hk-fc__t--quote">meets the demand</text>
            <text x="24" y="502" className="hk-fc__t hk-fc__t--quote">of the district?”</text>
            <text x="24" y="524" className="hk-fc__t hk-fc__t--muted">answers ask_user questions</text>
          </g>

          {/* the design agent */}
          <g className={`hk-node2${on('agent')}`}>
            {box(246, 64, 228, 466, 'hk-fc__agent', 16)}
            <HkSvgGlyph name="chip" x={262} y={80} size={26} className="hk-c-accent" />
            <text x="296" y="100" className="hk-fc__h hk-fc__h--big">Design agent</text>
            {box(260, 120, 200, 168, 'hk-fc__inner', 10)}
            <text x="274" y="144" className="hk-fc__h hk-fc__h--accent">Swappable LLM</text>
            <text x="274" y="168" className="hk-fc__t hk-fc__t--white">Open weights by default</text>
            <text x="274" y="190" className="hk-fc__t hk-fc__t--white">Another model can take</text>
            <text x="274" y="212" className="hk-fc__t hk-fc__t--white">its place.</text>
            <text x="274" y="262" className="hk-fc__t hk-fc__t--muted">same tools and same gate</text>
            <text x="274" y="278" className="hk-fc__t hk-fc__t--muted">for every model</text>
            <text x="262" y="316" className="hk-fc__t hk-fc__t--white">Plans the study, calls tools,</text>
            <text x="262" y="336" className="hk-fc__t hk-fc__t--white">retries when a gate rejects,</text>
            <text x="262" y="356" className="hk-fc__t hk-fc__t--white">explains.</text>
            {box(260, 378, 200, 132, 'hk-fc__inner', 10)}
            <HkSvgGlyph name="memory" x={274} y={390} size={18} className="hk-c-accent" />
            <text x="298" y="404" className="hk-fc__h hk-fc__h--accent">Memory</text>
            <text x="274" y="430" className="hk-fc__mono">scratchpad <tspan className="hk-fc__dim">per question</tspan></text>
            <text x="274" y="452" className="hk-fc__mono">run ledger <tspan className="hk-fc__dim">reused runs</tspan></text>
            <text x="274" y="474" className="hk-fc__mono">project notes <tspan className="hk-fc__dim">kept</tspan></text>
            <text x="274" y="497" className="hk-fc__t hk-fc__t--muted">only gated runs can be cited</text>
          </g>

          {/* gate 1 */}
          <g className={`hk-node2 hk-fc__gate1${on('gate1')}`}>
            <rect x="488" y="252" width="64" height="44" rx="10" className="hk-fc__gatepill" />
            <text x="520" y="271" textAnchor="middle" className="hk-fc__gt">Gate 1</text>
            <text x="520" y="287" textAnchor="middle" className="hk-fc__gs">valid inputs</text>
          </g>

          {/* 15 tools */}
          <g className={`hk-node2${on('tools')}`}>
            {box(562, 64, 176, 466, 'hk-fc__card hk-fc__card--white', 14)}
            <HkSvgGlyph name="tools" x={576} y={78} />
            <text x="606" y="96" className="hk-fc__h">15 tools</text>
            {(() => {
              let y = 118;
              const out = [];
              for (const [group, names, tone] of HK_TOOL_GROUPS) {
                out.push(<text key={group} x="576" y={y + 4} className="hk-fc__group">{group.toUpperCase()}</text>);
                y += 12;
                for (const name of names) {
                  out.push(<g key={name}><rect x="574" y={y} width="152" height="19" rx="5" className={`hk-fc__tool hk-fc__tool--${tone}`} /><text x="582" y={y + 13.5} className="hk-fc__mono hk-fc__mono--tool">{name}</text></g>);
                  y += 23;
                }
                y += 8;
              }
              return out;
            })()}
          </g>

          {/* deterministic simulation */}
          <g className={`hk-node2${on('sim')}`}>
            {box(776, 64, 230, 236, 'hk-fc__sim', 14)}
            <HkSvgGlyph name="sim" x={790} y={78} className="hk-c-cool" />
            <text x="820" y="96" className="hk-fc__h hk-fc__h--blue">Deterministic simulation</text>
            {[['Doublet hydraulics', 'depth, drawdown, pumps'], ['Plant flowsheet, daily', 'HEX, boiler, CHP, chillers'], ['365-day dispatch', 'planned stops'], ['Economics', 'cost and CO₂']].map(([h, s], i) => (
              <g key={h}>
                <rect x="786" y={112 + i * 46} width="142" height="38" rx="7" className="hk-fc__simbox" />
                <text x="795" y={127 + i * 46} className="hk-fc__ht">{h}</text>
                <text x="795" y={142 + i * 46} className="hk-fc__st hk-fc__st--s">{s}</text>
                {i < 3 && <path d={`M857 ${150 + i * 46} L857 ${158 + i * 46}`} className="hk-wire hk-wire--blue" markerEnd="url(#hk-ar)" />}
              </g>
            ))}
            <rect x="934" y="112" width="64" height="86" rx="7" className="hk-fc__upstream" />
            <text x="966" y="130" textAnchor="middle" className="hk-fc__ht">GEMINI</text>
            <text x="966" y="145" textAnchor="middle" className="hk-fc__st hk-fc__st--s">TNO models</text>
            <text x="966" y="160" textAnchor="middle" className="hk-fc__st hk-fc__st--s">+ ours:</text>
            <text x="966" y="175" textAnchor="middle" className="hk-fc__st hk-fc__st--s hk-fc__accent">chillers,</text>
            <text x="966" y="189" textAnchor="middle" className="hk-fc__st hk-fc__st--s hk-fc__accent">ATES</text>
            <rect x="934" y="206" width="64" height="84" rx="7" className="hk-fc__upstream" />
            <text x="966" y="224" textAnchor="middle" className="hk-fc__ht">Fimbul.jl</text>
            <text x="966" y="240" textAnchor="middle" className="hk-fc__st hk-fc__st--s">JutulDarcy</text>
            <text x="966" y="256" textAnchor="middle" className="hk-fc__st hk-fc__st--s">long-term</text>
            <text x="966" y="271" textAnchor="middle" className="hk-fc__st hk-fc__st--s">doublets</text>
          </g>
          <g className={`hk-node2${on('sim')}`}>
            {box(776, 356, 230, 42, 'hk-fc__sim', 10)}
            <text x="790" y="382" className="hk-fc__mono">screen <tspan className="hk-fc__dim">many designs</tspan></text>
          </g>
          <g className="hk-node2">
            {box(776, 414, 230, 80, 'hk-fc__sandbox', 10)}
            <HkSvgGlyph name="sandbox" x={788} y={424} size={18} className="hk-c-heat" />
            <text x="812" y="438" className="hk-fc__mono hk-c-heat">write_model <tspan className="hk-fc__dim">sandbox</tspan></text>
            <text x="790" y="460" className="hk-fc__st">new model → the agent’s tests →</text>
            <text x="790" y="477" className="hk-fc__st">our acceptance tests → usable</text>
          </g>

          {/* the answer and the uncertainty */}
          <g className={`hk-node2${on('answer')}`}>
            {box(1030, 64, 160, 272, 'hk-fc__answer', 14)}
            <HkSvgGlyph name="star" x={1044} y={78} className="hk-c-heat" />
            <text x="1074" y="96" className="hk-fc__h hk-fc__h--heat">Answer</text>
            {['2 deep well pairs', 'gas boiler', '+ engine on the gas', 'air-cooled chiller', '+ free cooling', 'aquifer cold store'].map((t, i) => (
              <text key={t} x="1044" y={124 + i * 19} className="hk-fc__t">{t}</text>
            ))}
            <line x1="1044" x2="1176" y1="246" y2="246" className="hk-fc__rule" />
            <text x="1044" y="274" className="hk-fc__t">Every number has</text>
            <text x="1044" y="293" className="hk-fc__t">a run behind it.</text>
          </g>
          <g className="hk-node2">
            {box(1030, 352, 160, 142, 'hk-fc__sim', 14)}
            <HkSvgGlyph name="curve" x={1044} y={364} className="hk-c-cool" />
            <text x="1074" y="382" className="hk-fc__h hk-fc__h--blue">Uncertainty</text>
            <text x="1044" y="410" className="hk-fc__st">Many runs with</text>
            <text x="1044" y="426" className="hk-fc__st">changed inputs show</text>
            <text x="1044" y="442" className="hk-fc__st">how sure the</text>
            <text x="1044" y="458" className="hk-fc__st">result is</text>
            <text x="1044" y="482" className="hk-fc__st hk-fc__dim">runs the same engine</text>
          </g>

          {/* gates 2-5 */}
          <g className={`hk-node2${on('gatebar')}`}>
            {box(566, 540, 624, 100, 'hk-fc__gatebar', 14)}
            <HkSvgGlyph name="shield" x={580} y={552} className="hk-c-heat" />
            <text x="610" y="570" className="hk-fc__h hk-fc__h--heat">Physics gate on every run</text>
            <text x="1176" y="570" textAnchor="end" className="hk-fc__st hk-fc__dim">checks we wrote; the LLM can’t skip them</text>
            {HK_GATES.map(([n, h, s], i) => (
              <g key={n} className={`hk-fc__gate is-${gateState(n) || 'idle'}`} transform={`translate(${578 + i * 148} 590)`}>
                <circle cx="12" cy="18" r="12" className="hk-fc__gatedot" />
                <text x="12" y="23" textAnchor="middle" className="hk-fc__gatenum">{gateState(n) === 'ok' ? '✓' : gateState(n) === 'fail' ? '✕' : n}</text>
                <text x="32" y="15" className="hk-fc__ht">{h}</text>
                <text x="32" y="31" className="hk-fc__st">{s}</text>
              </g>
            ))}
          </g>

          {/* gate 6 over the top */}
          <g className={`hk-node2${on('gate6')}`}>
            <rect x="560" y="20" width="420" height="28" rx="14" className="hk-fc__gate6" />
            <text x="770" y="39" textAnchor="middle" className="hk-fc__gt">Gate 6 · no orphan numbers: every number traces to a run</text>
          </g>

          {/* step numbers */}
          {[[226, 470, 1], [518, 222, 2], [755, 160, 3], [1016, 420, 4], [360, 34, 5]].map(([x, y, n]) => (
            <g key={n} className={`hk-fc__stepn${cur.n === n ? ' is-on' : ''}`}><circle cx={x} cy={y} r="11" /><text x={x} y={y + 4} textAnchor="middle">{n}</text></g>
          ))}

          {/* the moving packet */}
          {!hkReduced() && seen && (
            <g key={step} className={`hk-fc__packet${cur.fail ? ' is-fail' : ''}`}>
              <circle r="11" filter="url(#hk-glow)" className="hk-fc__packetglow">
                <animateMotion dur="1.6s" fill="freeze" path={HK_ROUTES[cur.route]} calcMode="spline" keyTimes="0;1" keySplines="0.3 0 0.2 1" />
              </circle>
              <circle r="6">
                <animateMotion dur="1.6s" fill="freeze" path={HK_ROUTES[cur.route]} calcMode="spline" keyTimes="0;1" keySplines="0.3 0 0.2 1" />
              </circle>
            </g>
          )}
        </svg>
      </div>
      <div className="hk-flowchart__bar">
        <div className="hk-flowchart__dots" role="group" aria-label="Steps of the workflow">
          {HK_FLOW_STEPS.map((s, i) => (
            <button key={i} type="button" className={`hk-stepdot${i === step ? ' is-on' : ''}${s.fail ? ' is-fail' : ''}`}
              aria-label={`Step ${i + 1}`} aria-pressed={i === step} onClick={() => { setStep(i); setPaused(true); }} />
          ))}
        </div>
        <p className="hk-flowchart__say" aria-live="polite">{cur.say}</p>
      </div>
      <div className="hk-legend hk-legend--small hk-flowchart__legend">
        <span className="hk-key" style={{ '--key': '#14213d' }}>LLM (not deterministic)</span>
        <span className="hk-key" style={{ '--key': 'rgba(74,168,232,0.45)' }}>deterministic simulation</span>
        <span className="hk-key" style={{ '--key': '#5b6a7d' }}>upstream GEMINI (TNO)</span>
        <span className="hk-key" style={{ '--key': 'rgba(240,136,74,0.55)' }}>checks we wrote</span>
      </div>
    </figure>
  );
};

const HkAgent = () => (
  <HkSection id="agent" kicker="01 · The agent" title="An agent that plans, but never invents a number"
    intro="The LLM is swappable and not deterministic. Everything around it is deterministic. Follow one question through the system.">
    <HkFlowchart />
  </HkSection>
);

Object.assign(window, { HkAgent, HkGlyph });
