// A continuous material cutaway, from the hero's aquifer to crystalline basement. The rock is
// drawn below the hero, behind every section sheet and the footer (the last measured height).
// ---- rock colours (pure): sea blue, green slate, plum shale and indigo, from the top to the basement
const DESCENT_ZONES = [[34, 78, 116], [28, 92, 92], [88, 58, 104], [68, 78, 142]];
const DESCENT_LIGHTS = [[164, 208, 236], [156, 214, 204], [214, 180, 224], [178, 190, 246]];
const DESCENT_SHADE = { shale: .7, siltstone: .86, sandstone: 1.02, limestone: 1.12, dolomite: 1.06, basement: .66 };
// The rock starts in the slate of the hero's underburden.
const DESCENT_START = [42, 59, 86];
// Each zone keeps its colour beside its own section. The colour changes only near the join of two sections.
// tops has the top of each section and then the end of the last one.
const descentMix = (table, y, tops) => {
  let i = 0;
  while (i < table.length - 1 && y > (tops[i + 1] + tops[i + 2]) / 2) i++;
  // The nearest join above or below, and how far the colour is across it.
  const across = join => {
    const reach = Math.min(340, (tops[join] - tops[join - 1]) * .45, (tops[join + 1] - tops[join]) * .45);
    const t = Math.max(0, Math.min(1, (y - tops[join] + reach) / (2 * reach)));
    return t * t * (3 - 2 * t);
  };
  const t = i < table.length - 1 ? across(i + 1) : 1;
  const from = table[Math.min(i, table.length - 1)], to = table[Math.min(i + 1, table.length - 1)];
  // Halfway from green to plum the mix is grey, so the path goes through blue.
  const blue = i === 1 ? 4 * t * (1 - t) : 0;
  return from.map((value, n) => value + (to[n] - value) * t + blue * [-10, 0, 34][n]);
};
const descentColor = (y, tops, material) => {
  const lead = Math.max(0, Math.min(1, y / Math.min(620, tops[1] * .45)));
  // The beds near the hero have almost the same tone, as in the underburden.
  const shade = .74 + (DESCENT_SHADE[material] - .74) * (.25 + .75 * lead);
  return `rgb(${descentMix(DESCENT_ZONES, y, tops).map((value, n) => Math.round((DESCENT_START[n] + (value - DESCENT_START[n]) * lead) * shade)).join(' ')})`;
};
const descentLight = (y, tops) => descentMix(DESCENT_LIGHTS, y, tops).map(Math.round).join(' ');
// ---- end rock colours

// Soft light moves slowly through the rock. Each bed has two wide lights in its own tone. They have their own speed, and
// they go left in one bed and right in the next, so the layers glow and fade at different times. Each light is a function
// of time. The canvas moves with the page, so a scroll does not shift the light against the rock.
const descentFlow = (canvas, flowRef) => {
  const box = canvas.parentElement, ctx = canvas.getContext('2d');
  const still = siteReducedMotion();
  const noise = seed => { const n = Math.sin(seed * 91.7 + 47.3) * 24634.6345; return n - Math.floor(n); };
  let frame = 0, last = 0, width = 0, height = 0, offset = -1;
  const draw = now => {
    const flow = flowRef.current, area = box.getBoundingClientRect(), view = window.innerHeight;
    if (!flow || !area.height || area.top > view || area.bottom < 0) return;
    // The canvas is 1.6 windows tall. It moves only when the window comes near one of its ends.
    const tall = Math.min(area.height, Math.round(view * 1.6)), scroll = -area.top;
    if (offset < 0 || tall !== height || area.width !== width || (scroll < offset && offset > 0) || (scroll + view > offset + tall && offset + tall < area.height - 1)) {
      const ratio = Math.min(window.devicePixelRatio || 1, area.width < 700 ? 2 : 1.25);
      offset = Math.round(Math.max(0, Math.min(area.height - tall, scroll - view * .3)));
      if (tall !== height || area.width !== width) {
        width = area.width; height = tall;
        canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio);
        canvas.style.height = `${height}px`;
      }
      canvas.style.transform = `translateY(${offset}px)`;
    }
    const sx = width / 1440, sy = area.height / flow.total, k = canvas.width / width, time = now / 1000;
    ctx.setTransform(k, 0, 0, k, 0, -offset * k);
    ctx.clearRect(0, offset, width, height);
    for (const bed of flow.beds) {
      const low = Math.min(...bed.top) * sy, high = Math.max(...bed.bottom) * sy;
      if (high < offset || low > offset + height) continue;
      const shape = new Path2D();
      for (let n = 0; n <= 60; n++) shape.lineTo(n * 24 * sx, bed.top[n] * sy);
      for (let n = 60; n >= 0; n--) shape.lineTo(n * 24 * sx, bed.bottom[n] * sy);
      const reach = Math.max(240, width * .3), span = width + 2 * reach;
      for (let i = 0; i < 2; i++) {
        const travel = ((noise(bed.seed) + i / 2) * span + time * (30 + noise(bed.seed + .4) * 26)) % span - reach;
        const middle = bed.seed % 2 ? travel : width - travel;
        const light = ctx.createLinearGradient(middle - reach, 0, middle + reach, 0);
        [[0, 0], [.25, .3], [.5, 1], [.75, .3], [1, 0]].forEach(([at, share]) => light.addColorStop(at, `rgb(${bed.light} / ${share * bed.glow})`));
        ctx.fillStyle = light;
        ctx.fill(shape);
      }
    }
  };
  const tick = now => {
    frame = requestAnimationFrame(tick);
    if (now - last < 32 || box.dataset.visible !== 'true') return;
    last = now;
    draw(now);
  };
  // Under reduced motion one still picture follows the scroll.
  if (still) {
    const paint = () => draw(0);
    paint();
    window.addEventListener('scroll', paint, { passive: true });
    window.addEventListener('resize', paint);
    return () => { window.removeEventListener('scroll', paint); window.removeEventListener('resize', paint); };
  }
  frame = requestAnimationFrame(tick);
  return () => cancelAnimationFrame(frame);
};

const GeologicalDescent = ({ children }) => {
  const rootRef = React.useRef(null);
  const [heights, setHeights] = React.useState([1100, 900, 1500, 850, 240]);
  // Photographic textures load once the rock scrolls into view; flat colours stand in until then.
  const [texturesOn, setTexturesOn] = React.useState(false);
  // The rock lies below the fold: build it after the hero has painted.
  const [artReady, setArtReady] = React.useState(false);
  const liveRef = React.useRef(null);
  // The live layer: a slow light in each bed. The art below fills flowRef with the beds.
  const flowRef = React.useRef(null);
  const canvasRef = React.useRef(null);

  React.useEffect(() => {
    if (!artReady || !canvasRef.current) return undefined;
    return descentFlow(canvasRef.current, flowRef);
  }, [artReady]);

  React.useEffect(() => {
    const ready = () => setArtReady(() => true);
    const idle = window.requestIdleCallback;
    const id = idle ? idle(ready, { timeout: 1500 }) : window.setTimeout(ready, 250);
    return () => (idle ? window.cancelIdleCallback(id) : window.clearTimeout(id));
  }, []);

  // Once drawn: size the textures and pause the flow streaks while they are off-screen.
  React.useEffect(() => {
    const live = liveRef.current;
    if (!artReady || !live || !live.measure) return;
    live.measure();
    live.root.querySelectorAll('.descent-motion').forEach(element => live.visibility.observe(element));
  }, [artReady]);

  React.useEffect(() => {
    // Captured once: a resize callback can still arrive after React has detached the ref.
    const root = rootRef.current;
    const sections = [...root.querySelectorAll('.section-panel'), root.querySelector('footer')];
    const measure = () => {
      const next = sections.map(section => Math.round(section.offsetHeight));
      setHeights(previous => next.some((height, i) => height !== previous[i]) ? next : previous);
      // Compensate for the SVG's horizontal scaling so mineral grains stay round.
      const width = root.clientWidth;
      if (width) root.querySelectorAll('.descent-material').forEach(pattern => {
        const tileWidth = 840 * 1440 / width;
        pattern.setAttribute('width', tileWidth);
        pattern.querySelector('.descent-tile').setAttribute('transform', `scale(${tileWidth / 840} 1)`);
      });
    };
    const sizes = new ResizeObserver(measure);
    sections.forEach(section => sizes.observe(section));
    sizes.observe(root);
    measure();
    const visibility = new IntersectionObserver(entries => {
      entries.forEach(entry => { entry.target.dataset.visible = String(entry.isIntersecting); });
    });
    root.querySelectorAll('.descent-motion').forEach(element => visibility.observe(element));
    liveRef.current = { root, measure, visibility };
    const textures = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      setTexturesOn(() => true);
      textures.disconnect();
    }, { rootMargin: '0px 0px -5% 0px' });
    textures.observe(root.querySelector('.section-panel') || root);
    return () => { sizes.disconnect(); visibility.disconnect(); textures.disconnect(); };
  }, []);

  const art = React.useMemo(() => {
  if (!artReady) return null;
  const footer = heights[heights.length - 1];
  const lastSection = heights[heights.length - 2];
  const total = heights.reduce((sum, height) => sum + height, 0);
  const materials = [
    'shale', 'sandstone', 'sandstone', 'siltstone', 'limestone', 'shale', 'sandstone', 'dolomite',
    'shale', 'siltstone', 'sandstone', 'limestone', 'limestone', 'shale', 'sandstone', 'siltstone',
    'shale', 'dolomite', 'sandstone', 'siltstone', 'shale', 'limestone', 'sandstone', 'dolomite',
    'shale', 'sandstone', 'siltstone', 'dolomite', 'shale', 'limestone', 'shale', 'sandstone',
    'sandstone', 'siltstone', 'limestone', 'shale', 'dolomite', 'sandstone', 'shale', 'sandstone', 'basement',
  ];
  const random = seed => { const n = Math.sin(seed * 127.1 + 311.7) * 43758.5453; return n - Math.floor(n); };
  const weights = materials.slice(0, -1).map((_, i) => (.6 + random(i + 8) * .9) * (i < 5 ? .7 : 1));
  const basementLevel = total - footer - lastSection * .58;
  const weightTotal = weights.reduce((sum, weight) => sum + weight, 0);
  const levels = [0];
  weights.forEach(weight => levels.push(levels[levels.length - 1] + weight / weightTotal * basementLevel));
  levels.push(total);
  // The colour changes with depth, one zone behind each section. The material makes the bed lighter or darker.
  const tops = heights.slice(0, -1).reduce((list, height) => [...list, list[list.length - 1] + height], [0]);
  const colors = materials.map((material, i) => descentColor((levels[i] + levels[i + 1]) / 2 + (random(i + 90) - .5) * 160, tops, material));
  const smooth = value => { const t = Math.max(0, Math.min(1, value)); return t * t * t * (10 + t * (6 * t - 15)); };
  // Three sandstone deposits taper out; the remaining succession stays continuous.
  const pinch = (bed, x) => bed === 6 ? smooth((x - 180) / 640)
    : bed === 18 ? smooth((1120 - x) / 700)
    : bed === 37 ? smooth((x - 120) / 400) * smooth((1360 - x) / 400) : 1;
  const columnProfiles = new Map();
  const baseBoundary = (i, x) => {
    if (i === 0) return 0;
    if (i === levels.length - 1) return total;
    if (columnProfiles.has(x)) return columnProfiles.get(x)[i];
    const thicknesses = weights.map((weight, n) => weight * pinch(n, x) *
      (1 + .24 * Math.sin(x / 440 + n * .72) + .1 * Math.cos(x / 280 - n * .46)));
    const thicknessTotal = thicknesses.reduce((sum, weight) => sum + weight, 0);
    const erosion = 32 * Math.sin(x / 310 + .8) + 12 * Math.sin(x / 110);
    const fold = 36 * Math.sin(x / 510 + .45) + 12 * Math.cos(x / 230);
    let cumulative = 0;
    const column = [0, ...thicknesses.map((weight, n) => {
      cumulative += weight;
      const fraction = cumulative / thicknessTotal;
      // The first contacts have the folds of the hero, so the beds do not become flat at the join.
      const swell = 15 * Math.sin(x / 175 + 1) * Math.min(1, fraction * 14) * (1 - fraction);
      return fraction * (basementLevel + erosion) + Math.sin(Math.PI * fraction) * fold + swell;
    }), total];
    columnProfiles.set(x, column);
    return column[i];
  };
  // Two small faults offset a few beds and die out before the adjacent succession.
  const structuralFaults = [{ top: 10, bottom: 14, x: 260, slope: .62, throw: 12 },
    { top: 24, bottom: 29, x: 1160, slope: -.55, throw: -10 }].map(fault => {
    const y = baseBoundary(fault.top, fault.x);
    return { ...fault, y, length: baseBoundary(fault.bottom, fault.x) - y };
  });
  const faultX = (fault, y) => fault.x + (y - fault.y - fault.length / 2) * fault.slope;
  const boundaryY = (i, x) => {
    const y = baseBoundary(i, x);
    return y + structuralFaults.reduce((offset, fault) => {
      const t = (y - fault.y) / fault.length;
      return offset + (t > 0 && t < 1 && x > faultX(fault, y) ? fault.throw * Math.sin(Math.PI * t) : 0);
    }, 0);
  };
  // Both adjoining beds use the same contact, including exact fault steps.
  const profiles = levels.map((_, i) => {
    const points = Array.from({ length: 121 }, (_, n) => [n * 12, boundaryY(i, n * 12)]);
    structuralFaults.forEach(fault => {
      let left = 0, right = 1440;
      for (let n = 0; n < 24; n++) {
        const x = (left + right) / 2;
        if (x < faultX(fault, baseBoundary(i, x))) left = x; else right = x;
      }
      const x = (left + right) / 2, y = baseBoundary(i, x);
      if (y > fault.y && y < fault.y + fault.length)
        points.push([x, boundaryY(i, x - .001)], [x, boundaryY(i, x + .001)]);
    });
    return points.sort((a, b) => a[0] - b[0]);
  });
  const trace = points => 'M' + points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L');
  const beds = profiles.slice(0, -1).map((points, i) => trace(points) + 'L' +
    [...profiles[i + 1]].reverse().map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L') + 'Z');
  // The beds for the live layer, sampled at 61 points from left to right.
  const sampled = i => Float32Array.from({ length: 61 }, (_, n) => boundaryY(i, n * 24));
  flowRef.current = { total, beds: materials.slice(0, -1).map((material, i) => ({ seed: i, glow: i === 0 ? 0 : material === 'shale' ? .06 : .12,
    top: sampled(i), bottom: sampled(i + 1), light: descentLight((levels[i] + levels[i + 1]) / 2, tops) })) };
  // Brittle carbonate intervals and granite host the fault/joint clusters.
  const fracturedBeds = [4, 12, 27, materials.length - 1];
  const fractureCounts = { shale: 0, siltstone: 1, sandstone: 2, limestone: 5, dolomite: 7, basement: 180 };
  const faults = fracturedBeds.flatMap(bed => Array.from({ length: materials[bed] === 'basement' ? 24 : 4 }, (_, n) => {
    const seed = bed * 31 + n * 7;
    const x = 65 + random(seed) * 1310;
    const top = boundaryY(bed, x), height = boundaryY(bed + 1, x) - top;
    const length = Math.min(210, height * .7) * (.65 + random(seed + 1) * .35);
    return { bed, x, y: top + height * .08 + random(seed + 2) * Math.max(0, height * .84 - length),
      length, slope: (n % 3 ? .64 : -.56), throw: n % 2 ? -7 : 7 };
  }));

  return (
    <React.Fragment>
      <svg className="geological-descent-art" viewBox={`0 0 1440 ${total}`} preserveAspectRatio="none" aria-hidden="true">
        <defs>
          {/* The photos give the grain only. The colour comes from the flat bed below them. */}
          <filter id="descent-grey" colorInterpolationFilters="sRGB"><feColorMatrix type="saturate" values="0" /></filter>
          <linearGradient id="descent-wrap-x">
            {[0, .15, .5, .85, 1].map((offset, i) => <stop key={i} offset={offset} stopColor="#fff" stopOpacity={[0, .2, 1, .2, 0][i]} />)}
          </linearGradient>
          <linearGradient id="descent-wrap-y" x1="0" y1="0" x2="0" y2="1" href="#descent-wrap-x" />
          <mask id="descent-wrap-mask-x" x="0" y="0" width="840" height="840" maskUnits="userSpaceOnUse"><rect width="840" height="840" fill="url(#descent-wrap-x)" /></mask>
          <mask id="descent-wrap-mask-y" x="0" y="0" width="840" height="840" maskUnits="userSpaceOnUse"><rect width="840" height="840" fill="url(#descent-wrap-y)" /></mask>
          {/* Shared origins keep texture continuous across beds of the same material. */}
          {[...new Set(materials)].map(material => (
            <React.Fragment key={material}>
              <pattern id={`descent-raw-${material}`} width="840" height="840" patternUnits="userSpaceOnUse">
                <image filter="url(#descent-grey)" href={texturesOn ? `./assets/geology-${material}.webp?v=3` : undefined} width="840" height="840" preserveAspectRatio="none" />
              </pattern>
              <pattern id={`descent-raw-${material}-x`} href={`#descent-raw-${material}`} patternTransform="translate(420 0)" />
              <pattern id={`descent-raw-${material}-y`} href={`#descent-raw-${material}`} patternTransform="translate(0 420)" />
              <pattern id={`descent-raw-${material}-xy`} href={`#descent-raw-${material}`} patternTransform="translate(420 420)" />
              {/* Each raw image edge is covered by its continuous half-tile offset. */}
              <pattern className="descent-material" id={`descent-rock-${material}`} width="840" height="840" patternUnits="userSpaceOnUse">
                <g className="descent-tile">
                  <rect width="840" height="840" fill={`url(#descent-raw-${material}-xy)`} />
                  <rect width="840" height="840" fill={`url(#descent-raw-${material}-y)`} mask="url(#descent-wrap-mask-x)" />
                  <g mask="url(#descent-wrap-mask-y)">
                    <rect width="840" height="840" fill={`url(#descent-raw-${material}-x)`} />
                    <rect width="840" height="840" fill={`url(#descent-raw-${material})`} mask="url(#descent-wrap-mask-x)" />
                  </g>
                </g>
              </pattern>
            </React.Fragment>
          ))}
          {beds.map((bed, i) => <clipPath key={i} id={`descent-bed-${i}`}><path d={bed} /></clipPath>)}
          <filter id="descent-mineral-grain">
            <feTurbulence type="fractalNoise" baseFrequency=".55" numOctaves="3" seed="19" stitchTiles="stitch" />
            <feColorMatrix type="saturate" values="0" />
          </filter>
          <pattern id="descent-grain" width="160" height="160" patternUnits="userSpaceOnUse">
            <rect width="160" height="160" filter="url(#descent-mineral-grain)" />
          </pattern>
          <linearGradient id="descent-bridge" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#1c2a40" /><stop offset="1" stopColor="#1c2a40" stopOpacity="0" />
          </linearGradient>
          <linearGradient id="descent-reading-veil">
            <stop stopColor="#0f1722" stopOpacity=".08" /><stop offset=".2" stopColor="#0f1722" stopOpacity=".3" />
            <stop offset=".8" stopColor="#0f1722" stopOpacity=".3" /><stop offset="1" stopColor="#0f1722" stopOpacity=".08" />
          </linearGradient>
        </defs>
        <rect width="1440" height={total} fill="#0f1722" />
        {materials.map((material, i) => (
          <g key={i}>
            <path data-bed={i} data-pinch-out={[6, 18, 37].includes(i) ? true : undefined} d={beds[i]} fill={colors[i]} />
            <path className="descent-rock" data-material={material} d={beds[i]} fill={`url(#descent-rock-${material})`} />
            <path d={beds[i]} fill={colors[i]} opacity={.08 + random(i + 210) * .08} />
            <path d={beds[i]} fill="url(#descent-grain)" opacity={material === 'sandstone' || material === 'siltstone' ? '.09' : '.04'} />
            <g clipPath={`url(#descent-bed-${i})`} fill="none">
              {/* Thin beds inside each bed, as in the hero. Every second one is a little darker. */}
              {material !== 'basement' && (material === 'shale' ? [.16, .33, .5, .67, .84, 1] : [.22, .45, .72, 1]).map((fraction, n, list) => {
                const contact = share => profiles[i].map(([x]) => [x, boundaryY(i, x) * (1 - share) + boundaryY(i + 1, x) * share]);
                const top = contact(n ? list[n - 1] : 0), bottom = contact(fraction);
                return <path key={fraction} d={`${trace(top)}L${trace(bottom.reverse()).slice(1)}Z`}
                  fill={n % 2 ? '#060b16' : '#dbe8f4'} fillOpacity={n % 2 ? .14 : .02 + random(i * 5 + n) * .03} stroke={i || n ? '#cfe0f0' : 'none'} strokeOpacity=".07" strokeWidth="1" />;
              })}
              <path data-fractures={i} data-material={material} data-fracture-count={fracturedBeds.includes(i) && material !== 'basement' ? 18 : fractureCounts[material]}
                stroke={material === 'basement' ? '#2b3644' : '#34404f'} strokeOpacity=".3" strokeWidth=".7"
                d={Array.from({ length: fracturedBeds.includes(i) && material !== 'basement' ? 18 : fractureCounts[material] }, (_, n) => {
                  const seed = i * 97 + n * 5;
                  const x = 12 + (n * 91 + random(seed) * 65) % 1416;
                  const top = boundaryY(i, x), bottom = boundaryY(i + 1, x);
                  const y = top + (random(seed + 1) * .84 + .06) * (bottom - top);
                  const length = 14 + random(seed + 2) * (material === 'basement' ? 62 : 32);
                  const lean = (n % 3 ? .64 : -.56) * length;
                  return `M${x} ${y}l${lean * .45} ${length * .48} ${lean * .55 + 2} ${length * .52}`
                    + (n % 3 === 0 ? `m${-lean * .55 - 3} ${-length * .52}l${-lean * .35} ${length * .3}` : '');
                }).join('')} />
            </g>
          </g>
        ))}
        {profiles.slice(1, -1).map((points, i) => (
          <path key={i} data-contact={i + 1} d={trace(points)} fill="none"
            stroke="#9fb1c4" strokeOpacity={i === materials.length - 2 ? '.3' : '.18'} strokeWidth={i === materials.length - 2 ? 1 : .6} />
        ))}
        {faults.map((fault, i) => {
          const line = trace(Array.from({ length: 13 }, (_, n) => {
            const y = fault.y + fault.length * n / 12;
            return [faultX(fault, y) + Math.sin(n * 1.8 + i) * Math.min(1.2, fault.length * .015), y];
          }));
          return <g key={i} className="descent-fault" clipPath={`url(#descent-bed-${fault.bed})`}>
            <path data-fault={i} data-fault-material={materials[fault.bed]} d={line} fill="none" stroke="#2c3745" strokeOpacity=".48" strokeWidth="1" />
            <path d={line} transform="translate(1.5 0)" fill="none" stroke="#a9bbcd" strokeOpacity=".23" strokeWidth=".6" />
          </g>;
        })}
        {structuralFaults.map((fault, i) => <path key={i} data-structural-fault={i}
          d={`M${faultX(fault, fault.y)} ${fault.y}l${fault.slope * fault.length} ${fault.length}`}
          fill="none" stroke="#aebccb" strokeOpacity=".28" strokeWidth=".8" />)}
        <rect width="1440" height={total} fill="url(#descent-reading-veil)" />
        <rect width="1440" height="90" fill="url(#descent-bridge)" />
      </svg>
      <div className="descent-live descent-motion" data-visible="false" aria-hidden="true"><canvas ref={canvasRef} /></div>
    </React.Fragment>
  );
  }, [artReady, heights, texturesOn]);

  return (
    <div ref={rootRef} className="geological-descent">
      {art}
      {children}
    </div>
  );
};

Object.assign(window, { GeologicalDescent });
