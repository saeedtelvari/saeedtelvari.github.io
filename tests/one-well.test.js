const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const VE = require('../ve2d-model.js');
const V = require('../three-phase-ve.js');
const { FuturesSurface } = require('../futures-surface.js');
const file = path.join(__dirname, '../assets/futures/runs.js');
const data = JSON.parse(fs.readFileSync(file, 'utf8').split('window.futuresData = ')[1].trim().slice(0, -1));
const model = FuturesSurface.ensemble(data);
const survey = data.years.indexOf(50);

test('all 100 three-phase runs have complete snapshots, interfaces and matching inputs', () => {
  assert.equal(data.version, 5);
  assert.deepEqual(data.years, V.years);
  assert.ok(survey>0);
  assert.equal(data.threshold, .1);
  assert.equal(data.well, V.grid().well);
  assert.deepEqual(data.samples.map(({injectedMt,...s})=>s),V.sampleRuns());
  for (const phase of [data.frames,data.methane]) {
    assert.equal(phase.length,data.years.length);
    for (const frame of phase) {
      assert.equal(frame.length,100);
      for (const run of frame) assert.equal(FuturesSurface.decode(run).length,128*80);
    }
  }
  for (const run of data.section) {
    assert.equal(run.length,data.years.length);
    for(const field of run) {
      const buf=Buffer.from(field,'base64');
      assert.equal(buf.length,V.sectionCells.length*4);
      for(let i=0;i<buf.length;i+=4) {
        const m=buf.readUInt16BE(i), gas=buf.readUInt16BE(i+2);
        assert.ok(m<=gas && gas<=600);
      }
    }
  }
  model.visit(0,model.all,v=>assert.ok(v.every(x=>x===0)));
  model.visit(0,model.all,v=>assert.ok(v.some(x=>x>63)),true);
  assert.equal(new Set(data.frames[survey]).size,100);
});

test('Appendix A properties and gravity ordering over the operating range',()=>{
  for(let p=100;p<=240;p++) {
    assert.ok(1000>V.prop(p,0) && V.prop(p,0)>V.prop(p,4) && V.prop(p,4)>0);
    assert.ok(V.prop(p,8)>V.prop(p,10) && V.prop(p,10)>0);
    assert.ok(V.prop(p,1)>0 && V.prop(p,5)>0);
  }
  assert.ok(Math.abs(V.prop(150,0)-558.33)<.01);
  assert.ok(Math.abs(V.prop(150,4)-99.54)<.01);
});

test('changing the fault affects only intersected faces and preserves the permeability map',()=>{
  const a=V.grid(),b=V.grid(),s=data.samples[1];
  const k=V.configure(a,{...s,fault:1});
  assert.deepEqual(k,V.configure(b,{...s,fault:.001}));
  assert.ok(Math.max(...k)/Math.min(...k)>100);
  assert.deepEqual(a.tx,b.tx);
  assert.deepEqual(a.ty,b.ty);
  for(const key of ['mx','my']){
    let touched=0;
    for(let i=0;i<a[key].length;i++) {
      if(a[key][i]===1) assert.equal(b[key][i],1);
      else {assert.equal(b[key][i],a[key][i]*.001); touched++;}
    }
    assert.ok(touched>0);
  }
  const west=V.gasCap(a,{...s,closure:'west'}),east=V.gasCap(a,{...s,closure:'east'});
  assert.equal(Math.max(...west),s.cap);
  assert.equal(Math.max(...east),s.cap);
  assert.ok(west.every((v,i)=>v*east[i]===0));
});

test('pressure-limited seed 125 reproduces saved phases and conserves three masses',()=>{
  const s=data.samples[18];
  assert.equal(s.seed,125);
  const run=V.runCase(s);
  assert.ok(run.maxPressure<=230+1e-8);
  assert.ok(run.stats.injected>0 && run.stats.injected<30e9);
  assert.ok(run.maxError<1e-7);
  assert.equal(run.stats.injected/1e9,s.injectedMt);
  assert.deepEqual(run.co2,data.frames.map(f=>f[18]));
  assert.deepEqual(run.methane,data.methane.map(f=>f[18]));
  assert.deepEqual(run.section,data.section[18]);
});

test('Case 1 flat 10 km benchmark remains static without injection, then advances the front',()=>{
  const nx=1000, dx=10, T=100*VE.MD/dx;
  const grid={nx,ny:1,n:nx,H:50,area:dx,p:{phi:.2},well:0,
    tx:new Float64Array(nx+1).fill(T),mx:new Float64Array(nx+1).fill(1),zt:new Float64Array(nx).fill(1475)};
  grid.tx[nx]=2*T;
  const sim=V.solver(grid,new Float64Array(nx).fill(25),150,{eastOnly:true,limit:290});
  const initial=sim.x.slice();
  assert.equal(sim.step(.1,0),0);
  assert.deepEqual(sim.x,initial);
  let time=0,dt=.003;
  // Approximate leading edges read from the VE curves in Fig. 2, not exact reference data.
  for(const [target,edge] of [[10,2700],[20,4900],[30,7100]]) {
    while(time<target-1e-9) {
      dt=Math.min(dt,target-time);
      if(sim.step(dt,dt*2000*365.25)<0) {
        dt*=.5; assert.ok(dt>=1e-6);
        continue;
      }
      time+=dt;dt=Math.min(dt*1.25,.25);
    }
    let front=0;
    for(let i=0;i<nx;i++) {
      const hc=sim.x[3*i+1], hm=sim.x[3*i+2];
      assert.ok(hc>=0 && hm>=0 && hc+hm<=50+1e-8);
      if(hc>.1) front=i*dx;
    }
    assert.ok(Math.abs(front-edge)<400, String(front));
    assert.ok(sim.inventory().balance.every(err=>Math.abs(err)<.01));
  }
});

test('with identical injection, methane and fault changes separately alter the CO₂ footprint',()=>{
  const s={...data.samples[1],cap:25,fault:.5};
  const first=V.runCase(s);
  for(const other of [{...s,closure:'none'},{...s,fault:.0001}]) {
    const run=V.runCase(other);
    assert.equal(run.stats.injected,first.stats.injected);
    const ref=FuturesSurface.decode(first.co2[survey]), next=FuturesSurface.decode(run.co2[survey]);
    assert.ok(ref.filter((v,i)=>(v>=64)!==(next[i]>=64)).length>50);
    const original=FuturesSurface.decode(data.frames[survey][1]);
    const [id]=model.setCustom(run);
    assert.equal(model.differenceAt50(1,id),original.filter((v,i)=>(v>=64)!==(next[i]>=64)).length/16);
    assert.equal(model.all.length,100);
    if(other.closure==='none') assert.ok(run.stats.end[2]===0);
  }
});

test('both possible readings keep precisely half of the runs at the balanced sites', () => {
  const balanced = Array.from(model.counts.keys()).filter(i => model.counts[i] === 50);
  assert.ok(balanced.length > 0);
  for (const cell of balanced) {
    const positive = [];
    model.visit(50, model.all, field => positive.push(field[cell] >= 64));
    for (const hidden of model.all) {
      const { above, runs } = model.measure(cell, hidden);
      assert.equal(above, positive[hidden]);
      assert.equal(runs.length, 50);
      assert.deepEqual(runs, model.all.filter(i => positive[i] === above));
    }
  }
});

test('unanimous readings keep all runs, and moving time cannot change the evidence', () => {
  for (const expected of [0, 100]) {
    const cell = model.counts.indexOf(expected);
    assert.notEqual(cell, -1);
    assert.deepEqual(model.measure(cell, 30).runs, model.all);
  }
  const original = model.measure(1792, 41);
  assert.ok(model.counts.some(count=>count>0 && count<100));
  model.visit(73, original.runs, field => assert.ok(field.every(Number.isFinite)));
  assert.deepEqual(model.measure(1792, 41), original);
});

test('field geometry and the display share a 32 × 20 km grid and nine faults',()=>{
  const m=V.grid();
  assert.equal(m.nx*m.dx,32000);
  assert.equal(m.ny*m.dy,20000);
  assert.equal(V.formation.faults.length,9);
  for(const f of V.formation.faults) {
    assert.equal(V.throwAt(f,f[1]),0);
    assert.ok(Math.abs(V.throwAt(f,f[2]))<1e-9);
    assert.ok(Math.abs(V.throwAt(f,(f[1]+f[2])/2))>10);
  }
  assert.ok(V.sectionCells.every(c=>c>=0 && c<m.n));
  const co2=FuturesSurface.frequency(model,50,model.all,false);
  for(let i=0;i<m.n;i++)assert.equal(Math.round(100*co2[i]),model.counts[i]);
  const ch4=FuturesSurface.frequency(model,0,model.all,true);
  assert.ok(ch4.some(value=>value>.5));
  assert.ok(ch4.every(value=>value>=0 && value<=1));
});

test('the 100-year timeline resolves early injection and preserves exact survey states',()=>{
  const years = data.years;
  assert.equal(years[0],0);
  assert.equal(years.at(-1),100);
  years.forEach((year,i)=>{
    assert.equal(FuturesSurface.frameIndex(years,year),i);
    if(!i) return;
    const dt=year-years[i-1];
    assert.ok(dt>0 && dt<=(year<=1?.25:year<=5?.5:year<=15?1:year<=25?2.5:5));
    assert.equal(FuturesSurface.frameIndex(years,year-dt/2),i-.5);
  });
  const coverage=years.slice(0,5).map(t=>FuturesSurface.frequency(model,t,model.all,false).reduce((n,x)=>n+x,0));
  for(let i=1;i<coverage.length;i++)assert.ok(coverage[i]>coverage[i-1]);
  model.visit(50,[0],field=>assert.deepEqual(field,FuturesSurface.decode(data.frames[survey][0])));
});

test('intermediate ensemble maps blend adjacent solves and recover exact phase frequencies at survey years',()=>{
  const sample=FuturesSurface.mapSampler(model);
  for(const gas of [false,true]) {
    const first=FuturesSurface.frequency(model,0,model.all,gas);
    const next=FuturesSurface.frequency(model,.25,model.all,gas);
    const mid=sample(.125,model.all,gas);
    assert.ok(mid.every((v,i)=>Math.abs(v-(first[i]+next[i])/2)<1e-6));
    assert.deepEqual(sample(.25,model.all,gas),next);
    const group=model.measure(model.counts.indexOf(50),0).runs;
    assert.deepEqual(sample(50,group,gas),FuturesSurface.frequency(model,50,group,gas));
    assert.deepEqual(sample(50,model.all,gas),FuturesSurface.frequency(model,50,model.all,gas));
  }
});
