// UI for the single-observation experiment. The hidden run stays fixed until
// the visitor starts a new experiment. The reading always uses year 50.
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const stage = document.querySelector('.stage');
  const status = document.querySelector('.status');
  const viewport = $('viewport');
  const time = $('time');
  const model = FuturesSurface.ensemble(window.futuresData);
  const samples = window.futuresData.samples;
  let single = [1], custom, customMt, customSection, changedArea, task;
  let sectionOpen = false;
  let layers = { co2:true, methane:true };
  const balanced = Array.from(model.counts.keys()).filter(i => model.counts[i] === 50);
  const drawRun = () => Math.floor(Math.random() * model.all.length);
  const startingCell=model.counts.findIndex((count,i)=>count>=20 && count<=40 && i>=model.counts.length/3);
  let phase = 'intro', hidden = drawRun(), cell = startingCell, reading, compare = false;
  let playing = false, startTime, animation, drag;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let autoStart;
  // Spend more time on the early front. Both directions use the same
  // clock so pausing, scrubbing and resuming never reset the timeline.
  const clock=[[0,0],[1,1400],[5,4200],[15,7600],[25,9800],[100,21800]];
  function convert(value, from) {
    const to=1-from;
    for(let i=1;i<clock.length;i++){
      const a=clock[i-1], b=clock[i];
      if(value<=b[from]) return a[to]+(b[to]-a[to])*(value-a[from])/(b[from]-a[from]);
    }
    return clock.at(-1)[to];
  }
  const legend=document.querySelector('.layers');
  for(const [id,colors] of Object.entries(FuturesSurface.scales)) {
    $(id).style.setProperty('--scale','linear-gradient(to right,'+colors.join(',')+')');
    $(id).style.setProperty('--solid',colors.at(-1));
  }
  let surface, probePoint;
  function viewControls() {
    if (!surface) return;
    $('probe').hidden=true;
    probePoint=null;
    $('mode').hidden = !surface.available || phase === 'pick' || sectionOpen;
    $('section-toggle').hidden = phase !== 'lab';
    $('mode').querySelector('span').textContent = surface.map ? '3D view' : 'Map view';
    if (surface.map || sectionOpen) $('reset-view').hidden = true;
    viewport.tabIndex = !sectionOpen && (phase === 'pick' || !surface.map) ? 0 : -1;
    viewport.setAttribute('aria-label', phase === 'pick'
      ? 'Place the sensor with a tap or arrow keys. Press Enter to take a reading.'
      : surface.map ? 'Overhead map of simulated CO₂ and methane. East is on the left.'
        : 'CO₂ and methane. Drag or use arrow keys to rotate the reservoir.');
  }
  surface = FuturesSurface.create(viewport, model, window.futuresData.well, viewControls);
  function section(year, frames) {
    const step = FuturesSurface.frameIndex(model.years,year);
    const a = atob(frames[Math.floor(step)]), b = atob(frames[Math.ceil(step)]);
    const value = (s,k) => (s.charCodeAt(k)*256+s.charCodeAt(k+1))/10;
    const height = k => value(a,k)+(step%1)*(value(b,k)-value(a,k));
    const cells = ThreeVE.sectionCells;
    const Y = z => 30+(z-1380);
    const dx = 537/cells.length;
    let drawing = '';
    for (const z of [1380,1430,1480,1530,1580]) {
      drawing += `<path d="M55 ${Y(z)}h537" stroke="var(--sim-rule-strong)"/><text x="2" y="${Y(z)+6}">${z}</text>`;
    }
    const {nx,spacing,H,faults}=ThreeVE.formation;
    const breaks=[0];
    const columns=cells.map((cell,i)=>{
      const x=(cell%nx+.5)*spacing, y=(Math.floor(cell/nx)+.5)*spacing;
      if(i) {
        const py=(Math.floor(cells[i-1]/nx)+.5)*spacing;
        if (faults.some(f=>ThreeVE.throwAt(f,(y+py)/2) &&
          (x-ThreeVE.trace(f,y))*(x+spacing-ThreeVE.trace(f,py))<=0)) breaks.push(i);
      }
      const top=ThreeVE.depth(x,y);
      return [0,height(4*i),height(4*i+2),H].map(h=>Y(top+h));
    });
    // Join cell-centre interfaces within a block only. At a fault, extend
    // the last column on each side to its own edge to preserve the throw.
    breaks.push(columns.length);
    for(let k=1;k<breaks.length;k++) {
      const start=breaks[k-1], end=breaks[k];
      const edge=(j)=>[
        [55+start*dx,columns[start][j]],
        ...columns.slice(start,end).map((column,i)=>[55+(start+i+.5)*dx,column[j]]),
        [55+end*dx,columns[end-1][j]]
      ];
      ['var(--methane)','var(--co2)','var(--brine)'].forEach((color,j)=>{
        const points=edge(j).concat(edge(j+1).reverse());
        drawing += `<polygon points="${points.join(' ')}" fill="${color}"/>`;
      });
      if (start) drawing += `<path d="M${55+start*dx} 27v210" stroke="var(--paper)" stroke-width="1.5" stroke-dasharray="5 4"/>`;
    }
    drawing += `<text x="55" y="264">East</text><text x="592" y="264" text-anchor="end">West</text>`;
    $('section-year').textContent='Year '+year;
    $('section-view').querySelector('svg').innerHTML=drawing;
  }
  function toggleSection(open) {
    sectionOpen=open;
    $('section-view').hidden=!open;
    $('section-toggle').textContent=open?'Surface view':'Vertical section';
    $('section-toggle').setAttribute('aria-pressed',String(open));
    viewport.parentElement.classList.toggle('in-section',open);
    viewControls();
  }
  $('section-toggle').onclick=()=>{ toggleSection(!sectionOpen); display(); };
  function display() {
    $('probe').hidden=true;
    const year = Number(time.value);
    const group = phase === 'lab' ? (custom && !compare ? custom : single)
      : phase === 'result' && !compare ? reading.runs : model.all;
    legend.classList.toggle('single', group.length===1);
    $('year').value = year;
    $('mobile-year').textContent = 'Year ' + year;
    time.setAttribute('aria-valuetext', 'Year ' + year);
    $('timeline').style.setProperty('--progress', year + '%');
    $('count').textContent = phase === 'lab' ? (group === custom ? 'Your run' : 'Scenario '+(single[0]+1))
      : group.length + (group.length === 1 ? ' simulated scenario' : ' simulated scenarios');
    if (sectionOpen) section(year, group === custom ? customSection : window.futuresData.section[single[0]]);
    else {
      surface.show(year, group, phase === 'pick' || phase === 'result' ? cell : null, layers);
      if(probePoint) inspect(probePoint);
    }
  }
  function setPlaying(value) {
    clearTimeout(autoStart);
    playing = value;
    cancelAnimationFrame(animation);
    const label = value ? 'Pause timeline' : 'Play timeline';
    $('play').title = label;
    $('play').setAttribute('aria-label', label);
    $('play').querySelector('path').setAttribute('d', value ? 'M4 2h5v18H4zM13 2h5v18h-5z' : 'M5 2 20 11 5 20Z');
    if (playing) {
      if (time.valueAsNumber === 100) {
        time.value = 0;
        display();
      }
      startTime = performance.now() - convert(time.valueAsNumber,0);
      animation = requestAnimationFrame(play);
    }
  }
  function play(now) {
    const elapsed = Math.max(0,now-startTime);
    const t=convert(elapsed,1);
    const ticks=t<5?20:t<25?10:4;
    const nextYear=Math.floor(t*ticks)/ticks;
    if (nextYear > time.valueAsNumber) {
      time.value = nextYear;
      display();
    }
    if (time.valueAsNumber === 100) setPlaying(false);
    else animation = requestAnimationFrame(play);
  }
  function select(next) {
    cell = next;
    const count = model.counts[cell];
    $('yes').textContent = count;
    $('no').textContent = 100-count;
    $('fraction').style.width = count + '%';
    status.textContent = count + ' scenarios above 10 centimetres. ' + (100-count) + ' at or below.';
    display();
  }
  function enter(next) {
    cancelRun();
    setPlaying(false);
    phase = next;
    toggleSection(false);
    compare = false;
    // Only the sensor experiment forces a particular observation time.
    if (phase === 'pick' || phase === 'result') time.value = 50;
    stage.dataset.phase = phase;
    for (const id of ['intro', 'pick', 'result', 'lab']) $(id).hidden = phase !== id;
    $('action').firstElementChild.textContent = { intro: 'Place a sensor', pick: 'Take reading', result: 'Try again', lab:'Run model' }[phase];
    $('explore').hidden = phase !== 'intro';
    $('original').hidden = true;
    $('co2').disabled = phase==='pick' || phase==='result';
    if ($('co2').disabled) setLayers(true,layers.methane);
    $('timeline').hidden = phase === 'pick';
    $('hint').hidden = phase !== 'pick';
    $('back').hidden = phase === 'intro';
    $('back').textContent = phase === 'result' ? 'Start over' : 'Back';
    $('compare').hidden = phase !== 'result';
    $('compare').textContent = 'Show all 100';
    if (phase === 'result') {
      reading = model.measure(cell, hidden);
      const n = reading.runs.length;
      $('excluded').textContent = (100-n) + (n === 99 ? ' future' : ' futures');
      $('reading').textContent = 'At year 50, the sensor found a free CO₂ column '
        + (reading.above ? 'above 10 cm.' : 'at or below 10 cm.');
      $('conclusion').textContent = n === 100 ? 'Every run agreed here. Try a spot where the outlines spread apart.'
        : (n === 1 ? 'One run matches' : n + ' runs match') + ' the reading. Move the timeline to explore what happens next.';
      status.textContent = $('result').textContent;
      $('compare').hidden = n === 100;
    }
    surface.reset();
    $('reset-view').hidden = true;
    surface.setMap(phase === 'pick');
    if (phase === 'lab') loadSample();
    else if (phase === 'pick') select(cell);
    else display();
  }
  function setLayers(co2,methane) {
    layers = { co2, methane };
    $('co2').setAttribute('aria-pressed',String(co2));
    $('methane').setAttribute('aria-pressed',String(methane));
  }
  $('co2').onclick = () => {
    setLayers(!layers.co2,layers.co2 || layers.methane);
    display();
  };
  $('methane').onclick = () => {
    setLayers(layers.methane || layers.co2,!layers.methane);
    display();
  };
  for (const [i,s] of samples.entries()) {
    $('scenario').add(new Option((i+1)+' / 100 · '+s.closure, i));
  }
  $('scenario').value = single[0];
  function loadSample() {
    single = [Number($('scenario').value)];
    const s = samples[single[0]];
    $('closure').value = s.closure;
    $('cap').value = s.cap;
    $('fault').value = Math.log10(s.fault);
    $('rock').textContent = s.pressure+' bar at datum · '+(100*s.porosity).toFixed(1)+'% porosity · '+Math.round(s.median)+' mD median permeability';
    updateInput();
  }
  function inputs() {
    const s = samples[single[0]], closure = $('closure').value;
    return {...s, closure, cap:closure==='none'?0:Number($('cap').value), fault:10**Number($('fault').value)};
  }
  function updateInput() {
    const s=inputs(), base=samples[single[0]];
    $('cap').disabled=s.closure==='none';
    $('cap-value').value=s.cap+' m';
    $('fault-value').value=s.fault.toPrecision(3);
    $('original').hidden=true;
    custom=null;
    compare=false;
    const changed=s.cap!==base.cap || s.closure!==base.closure || Math.abs(s.fault-base.fault)>1e-8;
    $('run-status').textContent = changed ? 'Original shown. Run the model to apply your changes.'
      : 'Original · '+base.injectedMt.toFixed(2)+' Mt injected over 30 years.';
    display();
  }
  function cancelRun() {
    task?.terminate();
    task=null;
    $('parameters').disabled=$('scenario').disabled=false;
    if(phase==='lab') $('action').firstElementChild.textContent='Run model';
  }
  function compareRuns() {
    const base=samples[single[0]];
    $('original').textContent=compare?'Show your run':'Show original';
    $('run-status').textContent=(compare?'Original · ':'Your run · ')+(compare?base.injectedMt:customMt).toFixed(2)
      +' Mt injected. At year 50 the CO₂ footprints differ over '+changedArea.toFixed(2)+' km².';
    display();
  }
  function runModel() {
    if(task) { cancelRun(); updateInput(); return; }
    setPlaying(false);
    const failed=message=>{
      cancelRun();
      $('run-status').textContent='Original shown. Run failed. '+message;
    };
    updateInput();
    try {
      const {worker,grid}=ThreeVE.browserWorker();
      task=worker;
      $('parameters').disabled=$('scenario').disabled=true;
      $('action').firstElementChild.textContent='Cancel run';
      $('run-status').textContent='Solving three-phase flow…';
      worker.onerror=e=>failed(e.message);
      worker.onmessage=({data})=>{
        if(task!==worker) return;
        if(data.error) return failed(data.error);
        if(data.result) {
          cancelRun();
          custom=model.setCustom(data.result);
          customSection=data.result.section;
          customMt=data.result.stats.injected/1e9;
          changedArea=model.differenceAt50(single[0],custom[0]);
          $('original').hidden=false;
          compareRuns();
        } else $('run-status').textContent='Solving year '+data.year+' of 100…';
      };
      worker.postMessage({grid,sample:inputs()});
    } catch(e) { failed(e.message); }
  }
  $('explore').onclick=()=>enter('lab');
  $('scenario').onchange=loadSample;
  $('cap').oninput=$('fault').oninput=$('closure').onchange=updateInput;
  $('original').onclick=()=>{compare=!compare;compareRuns();};
  $('action').onclick = e => {
    if (phase === 'lab') return runModel();
    if (phase === 'result') hidden = drawRun();
    enter(phase === 'pick' ? 'result' : 'pick');
    if (phase === 'pick' && e.detail === 0) viewport.focus({ preventScroll: true });
  };
  $('back').onclick = () => {
    hidden = drawRun();
    cell = startingCell;
    enter('intro');
  };
  $('compare').onclick = () => {
    compare = !compare;
    $('compare').textContent = compare ? 'Show matches' : 'Show all 100';
    display();
  };
  $('hint').onclick = () => {
    // Use the year-50 counts for the current ensemble.
    select(balanced[(balanced.indexOf(cell) + 1) % balanced.length]);
  };
  $('mode').onclick = () => surface.setMap(!surface.map);
  $('reset-view').onclick = () => { surface.reset(); $('reset-view').hidden = true; };
  $('play').onclick = () => setPlaying(!playing);
  time.onpointerdown = () => setPlaying(false);
  time.oninput = () => { setPlaying(false); display(); };
  document.addEventListener('visibilitychange', () => { if (document.hidden) setPlaying(false); });
  reduced.addEventListener('change', () => { if (reduced.matches) setPlaying(false); });
  new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) setPlaying(false);
  }).observe(stage);

  function moveSensor(e) {
    const next = surface.at(e.clientX, e.clientY);
    if (next !== null && next !== cell) select(next);
  }
  function inspect(e) {
    if (!surface.map || sectionOpen || phase==='pick') return;
    const c=surface.at(e.clientX,e.clientY);
    const probe=$('probe');
    probePoint=c==null ? null : {clientX:e.clientX,clientY:e.clientY};
    probe.hidden=c==null;
    if (probe.hidden) return;
    const {n,co2,gas}=surface.sample(c);
    const estimated=n>1 && !model.years.includes(time.valueAsNumber);
    probe.textContent=(estimated?'≈ ':'')+'CO₂ '+co2+'/'+n+'   ·   CH₄ '+gas+'/'+n;
    const rect=viewport.getBoundingClientRect();
    const left=Math.max(5,Math.min(rect.width-probe.offsetWidth-5,e.clientX-rect.left-probe.offsetWidth/2));
    probe.style.left=left+'px';
    probe.style.top=Math.max(0,e.clientY-rect.top-probe.offsetHeight-16)+'px';
  }
  function rotate(dx, dy) {
    surface.rotate(dx, dy);
    $('reset-view').hidden = false;
  }
  viewport.onpointerdown = e => {
    if (e.button !== 0 || !e.isPrimary) return;
    viewport.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY };
    if (phase === 'pick') moveSensor(e);
    else inspect(e);
  };
  viewport.onpointerleave = e => { if (e.pointerType !== 'touch') { probePoint=null; $('probe').hidden=true; } };
  viewport.onlostpointercapture = () => { drag = null; };
  viewport.onpointermove = e => {
    if (surface.map && phase!=='pick') { inspect(e); return; }
    if (!drag || !e.isPrimary) return;
    if (phase === 'pick') moveSensor(e);
    else if (!surface.map) rotate(e.clientX-drag.x, e.clientY-drag.y);
    drag = { x: e.clientX, y: e.clientY };
  };
  viewport.onkeydown = e => {
    if (e.key === 'Enter' && phase === 'pick') {
      e.preventDefault();
      if (!e.repeat) { enter('result'); $('action').focus(); }
      return;
    }
    const dx = { ArrowLeft: -1, ArrowRight: 1 }[e.key] || 0;
    const dy = { ArrowUp: -1, ArrowDown: 1 }[e.key] || 0;
    if (!dx && !dy) return;
    e.preventDefault();
    if (phase === 'pick') {
      const x = Math.min(127, Math.max(0, cell % 128 - dx));
      const y = Math.min(79, Math.max(0, Math.floor(cell/128) + dy));
      select(y*128+x);
    } else if (!surface.map) rotate(dx*16, dy*16);
  };
  $('menu').onclick = () => $('menu').setAttribute('aria-expanded', $('menu').getAttribute('aria-expanded') !== 'true');
  document.addEventListener('click', e => {
    if (!e.target.closest('#menu')) $('menu').setAttribute('aria-expanded', 'false');
  });
  document.querySelector('dialog a[href="#publications"]').onclick = () => document.querySelector('dialog').close();
  document.addEventListener('keydown', e => {
    if (e.key !== 'Escape' || document.querySelector('dialog').open) return;
    if ($('menu').getAttribute('aria-expanded') === 'true') $('menu').click();
    else if (phase !== 'intro') $('back').click();
  });
  $('explain').onclick = () => { setPlaying(false); document.querySelector('dialog').showModal(); };
  viewControls();
  display();
  surface.openView();
  if(!reduced.matches && !document.hidden) {
    autoStart=setTimeout(()=>{
      if(!document.hidden && phase==='intro' && !time.valueAsNumber) setPlaying(true);
    },1600);
  }
})();
