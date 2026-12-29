// HackathonPage.jsx — the SPE GeoHackathon 2026 showcase (geohackathon.html).
// It is short and in words: the brief is a hypothetical scenario, so the page shows no cost, CO₂ or benchmark numbers.
// Every top-level name starts with "hk" or "Hk", because the site bundle shares the global scope.

const { useState, useEffect, useRef } = React;

// ---- small helpers
const hkReduced = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
// The element is "seen" once a part of it enters the viewport. Under reduced motion it is seen at once.
const useHkSeen = (threshold = 0.18) => {
  const ref = useRef(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    if (hkReduced() || typeof IntersectionObserver === 'undefined') { setSeen(true); return undefined; }
    const io = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { setSeen(true); io.disconnect(); }
    }, { threshold });
    io.observe(el);
    return () => io.disconnect();
  }, [threshold]);
  return [ref, seen];
};

const HkReveal = ({ children, className = '', delay = 0, as = 'div', ...rest }) => {
  const [ref, seen] = useHkSeen(0.12);
  const Tag = as;
  return (
    <Tag ref={ref} className={`hk-reveal${seen ? ' is-in' : ''} ${className}`} style={{ transitionDelay: `${delay}ms` }} {...rest}>
      {children}
    </Tag>
  );
};

const HkSection = ({ id, kicker, title, intro, children, wide = false }) => (
  <section id={id} className={`hk-section${wide ? ' hk-section--wide' : ''}`} aria-labelledby={`${id}-title`}>
    <HkReveal className="hk-section__head">
      {kicker && <p className="hk-kicker">{kicker}</p>}
      <h2 id={`${id}-title`} className="hk-h2">{title}</h2>
      {intro && <p className="hk-intro">{intro}</p>}
    </HkReveal>
    {children}
  </section>
);

// ---- hero: the plant in section, from the district down to the reservoir at 3.2 km
const HkPlantSection = () => {
  const yOf = km => 96 + km * 142;
  const strata = [0, 0.35, 0.8, 1.3, 1.85, 2.4, 2.95, 3.15, 3.27, 3.6];
  const shades = ['#2c3a4c', '#283546', '#243141', '#212c3b', '#1d2836', '#1a2431', '#4a2a1c', '#6b3a1e', '#1a2330'];
  const wave = (y, a = 4, k = 0) => {
    let d = `M0 ${y}`;
    for (let x = 0; x <= 600; x += 40) d += ` L${x} ${y + Math.sin((x + k * 37) / 70) * a}`;
    return d;
  };
  const resTop = yOf(3.15), resBot = yOf(3.27);
  const well = (x0, x1, bend = 0.55) => {
    const yb = (resTop + resBot) / 2;
    return `M${x0} 96 L${x0} ${96 + (yb - 96) * 0.25} C${x0} ${96 + (yb - 96) * bend}, ${x1} ${96 + (yb - 96) * 0.7}, ${x1} ${yb}`;
  };
  return (
    <svg className="hk-plant" viewBox="0 0 600 640" role="img"
      aria-labelledby="hk-plant-title hk-plant-desc">
      <title id="hk-plant-title">The submitted plant in section</title>
      <desc id="hk-plant-desc">A district at the surface gets heat and cooling. Two geothermal doublets go down to a deep sandstone aquifer with hot brine. Shallow aquifer wells store winter cold for the summer.</desc>
      <defs>
        <linearGradient id="hk-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#0b1220" /><stop offset="1" stopColor="#16263a" />
        </linearGradient>
        <linearGradient id="hk-temp" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#4aa8e8" stopOpacity="0.0" />
          <stop offset="0.45" stopColor="#f0884a" stopOpacity="0.05" />
          <stop offset="1" stopColor="#f0884a" stopOpacity="0.28" />
        </linearGradient>
        <radialGradient id="hk-res-glow" cx="0.5" cy="0.5" r="0.5">
          <stop offset="0" stopColor="#ffb070" stopOpacity="0.55" /><stop offset="1" stopColor="#ffb070" stopOpacity="0" />
        </radialGradient>
        <filter id="hk-blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" /></filter>
      </defs>
      <rect width="600" height="96" fill="url(#hk-sky)" />
      {[[40, 18], [120, 34], [210, 14], [330, 26], [430, 12], [520, 38], [570, 20], [270, 44]].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i % 3 ? 0.9 : 1.3} fill="#e8edf2" opacity={0.55} className="hk-star" style={{ animationDelay: `${i * 0.7}s` }} />
      ))}
      {strata.slice(0, -1).map((km, i) => (
        <path key={km} d={`${wave(yOf(km), i ? 3 : 0, i)} L600 ${yOf(strata[i + 1]) + 6} L0 ${yOf(strata[i + 1]) + 6} Z`} fill={shades[i]} />
      ))}
      <rect x="0" y="96" width="600" height="544" fill="url(#hk-temp)" />
      <ellipse cx="300" cy={(resTop + resBot) / 2} rx="300" ry="34" fill="url(#hk-res-glow)" className="hk-res-glow" />
      {/* depth axis */}
      <g className="hk-axis">
        {[0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5].map(km => (
          <g key={km} transform={`translate(0 ${yOf(km)})`}>
            <line x1="0" x2="8" stroke="currentColor" />
            <text x="12" y="4">{km === 0 ? 'surface' : `${km} km`}</text>
          </g>
        ))}
      </g>
      <g className="hk-iso">
        <text x="592" y={resBot + 18} textAnchor="end" className="hk-iso__hot">hot brine</text>
      </g>
      <text className="hk-layer-label" x="300" y={resTop - 8} textAnchor="middle">sandstone aquifer</text>
      {/* ATES: shallow cold and warm wells */}
      <g className="hk-ates">
        <path d={`M78 96 L78 ${yOf(0.22)}`} className="hk-pipe hk-pipe--cold" />
        <path d={`M108 96 L108 ${yOf(0.22)}`} className="hk-pipe hk-pipe--warm" />
        <ellipse cx="78" cy={yOf(0.24)} rx="16" ry="6" fill="#4aa8e8" opacity="0.5" filter="url(#hk-blur)" />
        <ellipse cx="108" cy={yOf(0.24)} rx="16" ry="6" fill="#f0884a" opacity="0.35" filter="url(#hk-blur)" />
        <text x="126" y={yOf(0.2)} className="hk-svg-note">aquifer cold store</text>
      </g>
      {/* two doublets: producers hot, injectors cool */}
      <g className="hk-wells">
        <path d={well(318, 200, 0.6)} className="hk-well hk-well--back" />
        <path d={well(342, 470, 0.6)} className="hk-well hk-well--back" />
        <path d={well(318, 200, 0.6)} className="hk-flow hk-flow--hot hk-flow--slow" />
        <path d={well(342, 470, 0.6)} className="hk-flow hk-flow--cold hk-flow--slow" />
        <path d={well(296, 120)} className="hk-well" />
        <path d={well(364, 548)} className="hk-well" />
        <path d={well(296, 120)} className="hk-flow hk-flow--hot" />
        <path d={well(364, 548)} className="hk-flow hk-flow--cold" />
        <text x="96" y={resTop - 30} className="hk-svg-note hk-svg-note--hot">producer</text>
        <text x="548" y={resTop - 30} textAnchor="end" className="hk-svg-note hk-svg-note--cold">injector</text>
      </g>
      {/* surface: plant and district */}
      <g className="hk-surface">
        <rect x="270" y="58" width="122" height="38" rx="4" className="hk-plantbox" />
        <rect x="282" y="44" width="12" height="16" className="hk-plantbox" />
        <circle cx="288" cy="38" r="4" className="hk-steam" />
        <circle cx="292" cy="28" r="5.5" className="hk-steam hk-steam--2" />
        <text x="331" y="82" textAnchor="middle" className="hk-plant-label">plant</text>
        {[0, 1, 2, 3, 4, 5].map(i => (
          <g key={i} transform={`translate(${430 + i * 27} ${70 - (i % 3) * 10})`}>
            <rect width="20" height={26 + (i % 3) * 10} className="hk-house" />
            {[0, 1].map(r => [0, 1].map(c => (
              <rect key={`${r}${c}`} x={4 + c * 8} y={5 + r * 9} width="4" height="4" className={`hk-window${(i + r + c) % 3 === 0 ? ' hk-window--cool' : ''}`} style={{ animationDelay: `${(i * 3 + r + c) * 0.4}s` }} />
            )))}
          </g>
        ))}
        <path d="M392 80 L430 80" className="hk-pipe hk-pipe--warm hk-pipe--run" />
        <path d="M392 88 L430 88" className="hk-pipe hk-pipe--cold hk-pipe--run" />
        <path d="M270 84 L108 84 L108 96" className="hk-pipe hk-pipe--quiet" />
        <text x="500" y="22" textAnchor="middle" className="hk-svg-note">district · heat and cooling</text>
      </g>
    </svg>
  );
};

const HkHero = () => (
  <header className="hk-hero" id="top">
    <div className="hk-hero__text">
      <p className="hk-badge"><span className="hk-badge__medal" aria-hidden="true">3</span>Joint third place · SPE GeoHackathon 2026</p>
      <h1 className="hk-h1">An AI agent designs a geothermal plant, and it never invents a number</h1>
      <p className="hk-lead">
        As a solo team, <strong>Single Core</strong>, I built an LLM agent on top of GEMINI, TNO’s open-source geothermal suite.
        The agent designs a deep-geothermal plant that heats <em>and</em> cools a district every day of the year.
        It plans and explains. A deterministic simulator supplies every number, and a physics gate checks every run.
      </p>
      <div className="hk-hero__actions">
        <a className="btn btn--primary" href="#agent">Meet the agent</a>
        <a className="btn btn--quiet" href="#plant">See the plant</a>
      </div>
    </div>
    <div className="hk-hero__art"><HkPlantSection /></div>
  </header>
);

// ---- chapter bar
const HK_CHAPTERS = [
  // [section id, label, number as in the section kicker, icon]
  ['agent', 'Agent', '01', 'chip'], ['plant', 'Plant', '02', 'doublet'], ['gemini', 'Give-back', '03', 'sandbox'],
];

// Dark is the default. The choice is kept in this browser (localStorage), and read before React paints
// (see the inline script in geohackathon.html), so the page does not flash.
const HkThemeToggle = () => {
  const [light, setLight] = useState(() => document.documentElement.classList.contains('hk-light'));
  const flip = () => {
    const next = !light;
    document.documentElement.classList.toggle('hk-light', next);
    try { localStorage.setItem('hk-theme', next ? 'light' : 'dark'); } catch (e) { /* storage blocked: the switch still works for this visit */ }
    setLight(next);
  };
  return (
    <button type="button" className="hk-theme" onClick={flip} aria-pressed={light} aria-label={light ? 'Switch to the dark theme' : 'Switch to the light theme'}>
      <span aria-hidden="true">{light ? '☾' : '☀'}</span>{light ? 'Dark' : 'Light'}
    </button>
  );
};

const HkChapters = () => {
  const [active, setActive] = useState('');
  const [progress, setProgress] = useState(0);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      let current = '';
      for (const [id] of HK_CHAPTERS) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top < window.innerHeight * 0.4) current = id;
      }
      setActive(current);
      const max = document.documentElement.scrollHeight - window.innerHeight;
      setProgress(max > 0 ? Math.min(1, window.scrollY / max) : 0);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };
    update();
    window.addEventListener('scroll', schedule, { passive: true });
    return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', schedule); };
  }, []);
  return (
    <nav className="hk-chapters" aria-label="Sections of this page">
      <ol>
        {HK_CHAPTERS.map(([id, label, num, icon]) => (
          <li key={id}>
            <a href={`#${id}`} className={`${active === id ? 'is-active' : ''}${id === 'benchmark' ? ' is-feature' : ''}`} aria-current={active === id ? 'true' : undefined}>
              <HkGlyph name={icon} size={18} />
              <span className="hk-chapters__txt"><small aria-hidden="true">{num}</small>{label}</span>
            </a>
          </li>
        ))}
        <li className="hk-chapters__theme"><HkThemeToggle /></li>
      </ol>
      <span className="hk-chapters__progress" aria-hidden="true"><i style={{ transform: `scaleX(${progress})` }} /></span>
    </nav>
  );
};

// ---- 2. the plant, in words
const HK_PLANT = [
  ['flame', 'Heat', 'Two pairs of deep wells bring up hot brine. A heat exchanger takes the heat for the district, and a small engine uses the gas that comes with the brine.'],
  ['snow', 'Cooling', 'Outdoor air does the work when it is cold enough. Shallow aquifer wells store the cold of the winter for the summer.'],
  ['shield', 'Backup', 'A gas boiler and an air-cooled chiller help on the hardest days, and when a pair of wells stops for maintenance.'],
];

const HkPlant = () => (
  <HkSection id="plant" kicker="02 · The plant" title="What the agent designed"
    intro="The brief was a hypothetical district for the competition. The result shows how the method works. It is not a cost estimate for a real plant.">
    <div className="hk-agentstats">
      {HK_PLANT.map(([icon, title, body], i) => (
        <HkReveal key={title} delay={i * 80} className="hk-agentstat">
          <HkGlyph name={icon} size={26} className="hk-agentstat__icon" />
          <span>{title}</span><small>{body}</small>
        </HkReveal>
      ))}
    </div>
  </HkSection>
);

// ---- 3. what goes back to GEMINI
const HK_PACKAGES = [
  ['gemini_agent', 'The LLM agent, its tools, its memory and the physics gate.'],
  ['gemini_design', 'Deep wells, the plant and a full year of daily operation, with outages.'],
  ['gemini_uncertainty', 'How the result changes when the inputs change.'],
];

const HkGemini = () => (
  <HkSection id="gemini" kicker="03 · Give-back" title="What goes back to GEMINI: one pull request"
    intro="All of the work is open as one pull request to the GEMINI Geothermal Suite of TNO.">
    <div>
      <div className="hk-give__main">
        <p className="hk-label">New packages on top</p>
        <div className="hk-pkgs">
          {HK_PACKAGES.map(([name, body], i) => (
            <HkReveal key={name} delay={i * 80} className="hk-pkg"><code>{name}</code><p>{body}</p></HkReveal>
          ))}
        </div>
        <HkReveal className="hk-pkg hk-pkg--heat">
          <strong>Cooling and storage, which GEMINI did not have</strong>
          <p>New models for chillers and for an aquifer cold store. I also sent three fixes to the GEMINI models.</p>
        </HkReveal>
        <p className="hk-give__cta">
          <a className="btn btn--primary" href="https://github.com/GEMINI-Digital-Twin/gemini-geothermal-suite-open/pull/68" target="_blank" rel="noreferrer">
            <Icon name="github" size={16} />Read the pull request
          </a>
        </p>
      </div>
    </div>
  </HkSection>
);

const HK_MORE = [
  ['./index.html', 'person', 'Home', 'My research on CO₂ storage in depleted gas fields, and recent news.'],
  ['./simulator.html', 'sim', 'VE simulator', 'Run a vertical-equilibrium model of CO₂ storage in your browser.'],
  ['./ve-story.html', 'curve', 'How VE models work', 'A one-minute scroll story, from orbit down to the model.'],
  ['./index.html#publications', 'brief', 'Publications', 'Papers, DOIs and BibTeX.'],
  ['./cv.html', 'star', 'CV', 'Education, experience and skills.'],
];

const HkOutro = () => (
  <section className="hk-outro" aria-label="Closing">
    <HkReveal>
      <svg className="hk-chip-mark" viewBox="0 0 64 64" aria-hidden="true">
        {[...Array(6)].map((_, i) => <g key={i}><rect x={14 + i * 7} y="2" width="2.5" height="9" /><rect x={14 + i * 7} y="53" width="2.5" height="9" /><rect x="2" y={14 + i * 7} width="9" height="2.5" /><rect x="53" y={14 + i * 7} width="9" height="2.5" /></g>)}
        <rect x="11" y="11" width="42" height="42" rx="6" className="hk-chip-mark__body" />
        <rect x="24" y="17" width="16" height="30" rx="5" className="hk-chip-mark__tube" />
        <rect x="24" y="31" width="16" height="16" rx="0" className="hk-chip-mark__hot" />
        <rect x="24" y="25" width="16" height="6" className="hk-chip-mark__mid" />
      </svg>
      <p className="hk-outro__line">Every day, from one reservoir, one agent, one core.</p>
      <p className="hk-muted">Team Single Core · Sa’eed Telvari · SPE GeoHackathon 2026, Express edition. Built on GEMINI. Weather: KNMI Schiphol daily data.</p>
      <p className="hk-outro__links">
        <a className="btn btn--quiet btn--small" href={`mailto:${SITE_LINKS.email}`}><Icon name="mail" size={15} />Email me</a>
      </p>
    </HkReveal>
    <HkReveal className="hk-more">
      <p className="hk-label">More from me</p>
      <ul className="hk-more__cards">
        {HK_MORE.map(([href, icon, title, body]) => (
          <li key={href}><a href={href}><HkGlyph name={icon} size={26} /><strong>{title}</strong><span>{body}</span></a></li>
        ))}
      </ul>
    </HkReveal>
  </section>
);

const HackathonPage = () => (
  <div className="hk-page">
    <HkHero />
    <HkChapters />
    <div className="hk-body">
      <HkAgent />
      <HkPlant />
      <HkGemini />
      <HkOutro />
    </div>
  </div>
);

Object.assign(window, { HackathonPage });
