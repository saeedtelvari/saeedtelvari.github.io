// One well. A hundred futures. All coordinates below are in 250 m grid cells.
// The heat-map texture, 3D mesh and the overhead picker share the model grid.
(function (root) {
  'use strict';
  const [nx, ny] = [128, 80];
  const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
  const level = 63.5; // Encoded values 64..127 exceed 10 cm.

  function decode(encoded) {
    const raw = atob(encoded);
    const values = new Uint8Array(nx * ny);
    let at = 0;
    for (let i = 0; i < raw.length; i++) {
      const b = raw.charCodeAt(i);
      const n = b & 128 ? raw.charCodeAt(++i) : 1;
      values.fill(b & 127, at, at + n);
      at += n;
    }
    if (at !== values.length) throw Error('Incomplete CO₂ frame');
    return values;
  }

  // Fractional index into the nonuniform time schedule. Exact survey times
  // always select their stored states, including the year-50 observation.
  function frameIndex(years, year) {
    const k=years.findIndex(t=>t>=year);
    if(k<0) return years.length-1;
    if(!k || years[k]===year) return k;
    return k-1+(year-years[k-1])/(years[k]-years[k-1]);
  }

  function ensemble(data) {
    const cache = new Map();
    let custom;
    function frame(index, methane=false) {
      const key=index*2+Number(methane);
      if (!cache.has(key)) {
        if (cache.size>=6) cache.delete(cache.keys().next().value);
        cache.set(key, (methane ? data.methane : data.frames)[index].map(decode));
      }
      return cache.get(key);
    }
    const survey = data.years.indexOf(50);
    if (survey < 0) throw Error('Missing year-50 observation');
    const observation = frame(survey);
    const all = observation.map((_, i) => i);
    const positive = (i, cell) => observation[i][cell] > level;
    const counts = new Uint8Array(nx * ny);
    for (const i of all) {
      for (let c = 0; c < counts.length; c++) if (positive(i, c)) counts[c]++;
    }
    function measure(cell, hidden) {
      const above = positive(hidden, cell);
      return { above, runs: all.filter(i => positive(i, cell) === above) };
    }
    function differenceAt50(i,j) {
      let cells=0;
      for(let c=0;c<nx*ny;c++) if(positive(i,c)!==positive(j,c)) cells++;
      return cells * .25 * .25;
    }
    function setCustom(result) {
      custom=[result.co2.map(decode),result.methane.map(decode)];
      observation[all.length]=custom[0][survey];
      return [all.length];
    }
    function visit(year, runs, draw, methane=false) {
      const step = frameIndex(data.years,year);
      const isCustom=runs.length===1 && runs[0]===all.length;
      const get=k=>isCustom ? custom[Number(methane)][k] : frame(k,methane);
      const a=get(Math.floor(step)), b=get(Math.ceil(step));
      const t = step % 1;
      const blend = new Float32Array(nx * ny);
      for (const i of runs) {
        const from=isCustom?a:a[i], to=isCustom?b:b[i];
        if (!t) draw(from);
        else {
          for (let c = 0; c < blend.length; c++) blend[c] = from[c] * (1 - t) + to[c] * t;
          draw(blend);
        }
      }
    }
    return { years:data.years, all, counts, measure, visit, setCustom, differenceAt50 };
  }

  // A map of run frequency, not 100 superimposed outlines. A cell
  // contributes once per realization, independent of plume thickness.
  function frequency(model,year,runs,methane) {
    const values=new Float32Array(nx*ny);
    model.visit(year,runs,field=>{
      for(let i=0;i<values.length;i++) if(field[i]>level) values[i]++;
    },methane);
    for(let i=0;i<values.length;i++) values[i]/=runs.length;
    return values;
  }
  // Shared by the legend and texture. Evenly spaced stops are 0,25,50,75,100%.
  const scales = {
    co2:['#d9f8f4','#6de0ce','#00afa9','#0079a5','#153e98'],
    methane:['#f7e5ff','#ebacee','#d064d0','#a131a1','#681675']
  };
  function ramp(colors) {
    const stops=colors.map(hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16)));
    return Array.from({length:101},(_,n)=>{
      const i=Math.min(3,Math.floor(n/25));
      return stops[i].map((v,k)=>v+(stops[i+1][k]-v)*(n/25-i));
    });
  }
  const blue=ramp(scales.co2), violet=ramp(scales.methane);

  // Cache just the two adjacent survey maps during playback. Blending
  // frequencies avoids making an entire ring appear on a single frame.
  function mapSampler(model) {
    const cache=new Map();
    let lastGroup;
    return (year,runs,methane)=>{
      if(runs.length===1) return frequency(model,year,runs,methane);
      if(lastGroup!==runs) {cache.clear(); lastGroup=runs;}
      const step=frameIndex(model.years,year);
      const get=k=>{
        const key=2*k+Number(methane);
        if(!cache.has(key)) {
          if(cache.size>=4) cache.delete(cache.keys().next().value);
          cache.set(key,frequency(model,model.years[k],runs,methane));
        }
        return cache.get(key);
      };
      const a=get(Math.floor(step)), t=step%1;
      if(!t) return a;
      const b=get(Math.ceil(step)), values=new Float32Array(a.length);
      for(let i=0;i<a.length;i++) values[i]=a[i]+(b[i]-a[i])*t;
      return values;
    };
  }
  function paintContours(ctx,sample,year,runs,layers) {
    const scale=ctx.canvas.width/nx;
    const co2=sample(year,runs,false), gas=sample(year,runs,true);
    // Continuous colour between sampled cells. The occupancy test and
    // sensor counts above use the unsmoothed phase fields.
    const tile=document.createElement('canvas');
    tile.width=nx; tile.height=ny;
    const film=tile.getContext('2d'), pixels=film.createImageData(nx,ny);
    for(let i=0;i<co2.length;i++) {
      const c=layers.co2 ? co2[i] : 0, m=layers.methane ? gas[i] : 0, j=i*4;
      const a=Math.min(1,c*8), b=Math.min(1,m*8);
      const opacity=a*(1-b)+b;
      if(!opacity) continue;
      const t=b/opacity, water=blue[Math.round(c*100)], cap=violet[Math.round(m*100)];
      for(let k=0;k<3;k++) pixels.data[j+k]=water[k]*(1-t)+cap[k]*t;
      pixels.data[j+3]=255*opacity;
    }
    film.putImageData(pixels,0,0);
    ctx.clearRect(0,0,nx,ny);
    ctx.drawImage(tile,0,0,nx,ny);
    ctx.save();
    ctx.lineJoin='round'; ctx.lineCap='round';
    const contour=(field,v,color,width)=>{
      const seg=VE2D.contourSegments(field,nx,ny,v);
      ctx.strokeStyle=color;ctx.lineWidth=width/scale;
      ctx.beginPath();
      for(let i=0;i<seg.length;i+=4) {
        ctx.moveTo(.5+seg[i],.5+seg[i+1]);ctx.lineTo(.5+seg[i+2],.5+seg[i+3]);
      }
      ctx.stroke();
    };
    const one=runs.length===1;
    if(layers.co2) {
      if(!one) contour(co2,.10,'#08757b',2.1);
      contour(co2,.50,'#e1fffa',3.0);
      if(!one) contour(co2,.90,'#82ecea',2.2);
    }
    if(layers.methane) {
      if(!one) contour(gas,.10,'#843584',2.1);
      contour(gas,.50,'#64186b',5.0);
      contour(gas,.50,'#ffe7fa',3.1);
    }
    // Each ribbon follows the same trace as the transmissibility barrier.
    for(const f of ThreeVE.formation.faults) {
      ctx.beginPath();
      for(let j=0;j<=120;j++) {
        const y=f[1]+(f[2]-f[1])*j/120;
        ctx.lineTo(ThreeVE.trace(f,y)/250,y/250);
      }
      ctx.setLineDash([]);ctx.strokeStyle='#1c344be8';ctx.lineWidth=5.2/scale;ctx.stroke();
      ctx.setLineDash([1.25,.82]);ctx.strokeStyle='#f6fcfe';ctx.lineWidth=2.6/scale;ctx.stroke();
    }
    ctx.restore();
    return { co2, gas, total:runs.length };
  }

  // Orthographic relief with depth contours on the top and stratigraphy
  // on its exposed sides. The footprint overlay never alters elevation.
  const vertexShader = `
    attribute float below;
    varying vec3 world;
    varying float thickness;
    void main() {
      world=position;
      thickness=below;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`;
  const fragmentShader = `
    uniform sampler2D ink;
    uniform float flatness;
    varying vec3 world;
    varying float thickness;
    float rule(float v) {
      float w=max(fwidth(v),.0001);
      return (1.-smoothstep(0.,w*.84,abs(fract(v+.5)-.5)))*(1.-smoothstep(.35,.9,w));
    }
    void main() {
      vec2 cell=vec2(world.x,-world.z);
      vec2 uv=cell/vec2(128.,80.);
      vec3 normal=normalize(cross(dFdx(world),dFdy(world)));
      vec3 sun=normalize(vec3(-.48,.65,-.58));
      float light=clamp(dot(normal,sun),0.,1.);
      float z=world.y;
      float strata=rule(z/1.6);
      float major=rule(z/8.);
      vec3 base=mix(vec3(.44,.55,.64),vec3(.91,.96,.97),clamp(.49+z/27.,0.,1.));
      vec3 rock=base*(.63+.52*light);
      rock-=vec3(.15,.14,.13)*(.62*strata+.9*major);
      rock+=.10*vec3(.9,.96,1.)*max(rule(cell.x/4.),rule(cell.y/4.))*flatness;
      vec4 plume=texture2D(ink,uv);
      vec3 color=mix(rock,plume.rgb*(.95+.08*light),plume.a);
      if(thickness>.001){
        float band=.72+.11*sin(thickness*6.+.4*sin(cell.x*.3))+.15*rule(thickness*1.5);
        color=base*band*(.86+.33*light);
      }
      gl_FragColor=vec4(color,1.);
    }`;

  const height=(x,y)=>(1500-ThreeVE.depth(x*250,y*250))*.105;

  // Keep the rock relief and depth contours even when WebGL is unavailable.
  // Compute this once. The changing plume texture is a separate layer.
  function shadedMap() {
    const tile=document.createElement('canvas'), detail=4;
    const w=tile.width=nx*detail, h=tile.height=ny*detail;
    const ctx=tile.getContext('2d'), image=ctx.createImageData(w,h);
    const z=Float32Array.from({length:w*h},(_,i)=>height((i%w+.5)/detail,(Math.floor(i/w)+.5)/detail));
    for(let i=0;i<z.length;i++) {
      const dx=i%w ? (z[i]-z[i-1])*detail : 0;
      const dy=i>=w ? (z[i]-z[i-w])*detail : 0;
      const sun=clamp((.48*dx+.65-.58*dy)/Math.hypot(dx,1,dy),0,1);
      const t=clamp(.49+z[i]/27,0,1), shade=255*(.63+.52*sun);
      const j=4*i;
      image.data[j]=shade*(.44+.47*t);
      image.data[j+1]=shade*(.55+.41*t);
      image.data[j+2]=shade*(.64+.33*t);
      image.data[j+3]=255;
    }
    ctx.putImageData(image,0,0);
    ctx.translate(.5,.5);
    for(let k=-12;k<=12;k++) {
      const seg=VE2D.contourSegments(z,w,h,k*1.6);
      ctx.strokeStyle=k%5 ? '#24435744' : '#24435778';
      ctx.lineWidth=.65;
      ctx.beginPath();
      for(let i=0;i<seg.length;i+=4) {
        ctx.moveTo(seg[i],seg[i+1]); ctx.lineTo(seg[i+2],seg[i+3]);
      }
      ctx.stroke();
    }
    return tile;
  }

  function terrain(T) {
    const vertices=[],triangles=[],below=[];
    const detail=3, stride=nx*detail+1;
    for(let j=0;j<=ny*detail;j++) {
      for(let i=0;i<stride;i++) {
        const x=i/detail, y=j/detail;
        vertices.push(x,height(x,y),-y); below.push(0);
        if(!i||!j)continue;
        const k=i+j*stride;
        triangles.push(k-stride-1,k-stride,k,k,k-1,k-stride-1);
      }
    }
    for(const [x0,y0,sx,sy,n] of [[0,0,1,0,nx],[0,ny,1,0,nx],[0,0,0,1,ny],[nx,0,0,1,ny]]) {
      for(let i=0;i<=n*detail;i++) {
        const x=x0+sx*i/detail,y=y0+sy*i/detail,z=height(x,y),k=below.length;
        vertices.push(x,z,-y,x,z-6.3,-y); below.push(0,6.3);
        if(i)triangles.push(k-2,k-1,k,k,k-1,k+1);
      }
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geometry.setAttribute('below',new T.Float32BufferAttribute(below,1));
    geometry.setIndex(triangles);
    return {geometry,height};
  }

  function make3D(canvas, ink) {
    const T = root.THREE;
    const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias:true });
    const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 400);
    const scene = new T.Scene();
    scene.background = null;
    renderer.setClearColor(0,0);
    const { geometry, height } = terrain(T);
    const texture = new T.CanvasTexture(ink);
    texture.flipY = false;
    texture.minFilter = T.LinearMipmapLinearFilter;
    const material = new T.ShaderMaterial({
      uniforms: { ink: { value: texture }, flatness: { value: 0 } },
      vertexShader, fragmentShader, side: T.DoubleSide
    });
    scene.add(new T.Mesh(geometry, material));
    function resize(width, height) {
      renderer.setPixelRatio(Math.min(1.65, devicePixelRatio || 1));
      renderer.setSize(width, height, false);
    }
    function render(view, changed) {
      const { w, h, cx, cy, scale, yaw, pitch, flat } = view;
      if (changed) texture.needsUpdate = true;
      material.uniforms.flatness.value = flat;
      camera.left = -cx / scale;
      camera.right = (w-cx) / scale;
      camera.top = cy / scale;
      camera.bottom = (cy-h) / scale;
      const x = Math.sin(yaw), z = Math.cos(yaw), horizontal = Math.cos(pitch);
      const center = 65 - flat;
      camera.position.set(center + 120*x*horizontal, -3 + 120*Math.sin(pitch), -40 + 120*z*horizontal);
      camera.up.set(-x*Math.sin(pitch), horizontal, -z*Math.sin(pitch));
      camera.lookAt(center, -3, -40);
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    }
    function project(x, y, { w, h }) {
      const p = new T.Vector3(x, height(x, y), -y).project(camera);
      return [(1+p.x)*w/2, (1-p.y)*h/2];
    }
    return { resize, render, project };
  }

  function create(viewport, model, well, onViewChange) {
    const ink = document.createElement('canvas');
    const resolution = matchMedia('(max-width: 760px)').matches ? 8 : 12;
    ink.width = nx * resolution;
    ink.height = ny * resolution;
    const ctx = ink.getContext('2d');
    const sampleMap=mapSampler(model);
    ctx.scale(resolution, resolution);
    const injector = document.querySelector('.injector');
    const sensor = document.querySelector('.sensor');
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    const canvas = document.createElement('canvas');
    viewport.append(canvas);
    let gpu = null, map = false, flat = 0, raf, view;
    let year = -1, runs, layers, field, cell = null;
    const home = { yaw: 2.66, pitch: .55 };
    let angle = { ...home };
    let opening = false;
    let fallback, relief;
    function useFallback() {
      cancelAnimationFrame(raf);
      opening = false;
      gpu = null;
      map = true;
      flat = 1;
      fallback = document.createElement('canvas').getContext('2d');
      relief = shadedMap();
      viewport.replaceChildren(fallback.canvas);
      resize();
      onViewChange();
    }
    function point(pin, c) {
      const x = c % nx + .5, y = Math.floor(c / nx) + .5;
      const [left, top] = gpu ? gpu.project(x, y, view)
        : [view.cx + (64-x)*view.scale, view.cy + (y-40)*view.scale];
      pin.style.left = left + 'px';
      pin.style.top = top + 'px';
      pin.classList.toggle('flip', left > view.w - 116);
      pin.classList.toggle('low', top < 80);
      pin.hidden = left < 0 || left > view.w || top < 0 || top > view.h;
    }
    function render(changed = false) {
      const w = viewport.clientWidth, h = viewport.clientHeight;
      if (!w || !h) return;
      const small = matchMedia('(max-width: 760px)').matches;
      const mix = (a, b) => a + flat * (b-a);
      const cx = w * (small ? .5 : .565), cy = h * .49;
      const width = (small ? .96 : .82) * w;
      const depth = 24 + (Math.abs(Math.sin(angle.yaw))*nx + Math.abs(Math.cos(angle.yaw))*ny)*Math.sin(angle.pitch);
      const across=nx*Math.abs(Math.cos(angle.yaw))+ny*Math.abs(Math.sin(angle.yaw));
      const scale = mix(Math.min(width / (across+6), h * .91 / depth), Math.min(width / nx, h * .79 / ny));
      view = { w, h, cx, cy, scale, flat, yaw: mix(angle.yaw, Math.PI), pitch: mix(angle.pitch, Math.PI/2) };
      if (gpu) gpu.render(view, changed);
      else {
        fallback.setTransform(1,0,0,1,0,0);
        fallback.clearRect(0,0,w,h);
        fallback.setTransform(-scale,0,0,scale,cx+64*scale,cy-40*scale);
        fallback.drawImage(relief,0,0,nx,ny);
        fallback.fillStyle = '#effaff60';
        for (let i = 0; i <= nx; i+=4) fallback.fillRect(i,0,.06,ny);
        for (let j = 0; j <= ny; j+=4) fallback.fillRect(0,j,nx,.06);
        fallback.drawImage(ink,0,0,nx,ny);
      }
      point(injector, well);
      placeSensor();
      viewport.dataset.view = map ? 'map' : '3d';
    }
    function placeSensor() {
      sensor.hidden = cell == null;
      if (cell != null) point(sensor, cell);
    }
    function resize() {
      const w = viewport.clientWidth, h = viewport.clientHeight;
      if (gpu) gpu.resize(w,h);
      else { fallback.canvas.width = w; fallback.canvas.height = h; }
      render();
    }
    function setMap(next) {
      map = next || !gpu;
      cancelAnimationFrame(raf);
      opening = false;
      const from = flat, to = Number(map), start = performance.now();
      function tick(now) {
        const progress = reduced.matches || from === to ? 1 : clamp((now-start)/600,0,1);
        flat = from + (to-from) * progress * progress * (3-2*progress);
        render();
        if (progress < 1) raf = requestAnimationFrame(tick);
      }
      tick(start);
      onViewChange();
    }
    function at(clientX, clientY) {
      if (!map) return null;
      // An early tap during the tilt should land on the final map.
      if (flat !== 1) {
        cancelAnimationFrame(raf);
        flat = 1;
        render();
      }
      const rect = viewport.getBoundingClientRect();
      const x = Math.floor(64 + (view.cx + rect.left - clientX)/view.scale);
      const y = Math.floor(40 + (clientY - rect.top - view.cy)/view.scale);
      return x >= 0 && x < nx && y >= 0 && y < ny ? x + y*nx : null;
    }
    // One short camera move establishes depth. Stop on input and leave
    // the renderer idle after it settles.
    function openView() {
      if (!gpu || reduced.matches) return;
      opening = true;
      const start = performance.now();
      function tick(now) {
        const t = clamp((now-start)/1800, 0, 1);
        const offset = (1-t) ** 3;
        angle.yaw = home.yaw + .26 * offset;
        angle.pitch = home.pitch + .10 * offset;
        render();
        if (t < 1) raf = requestAnimationFrame(tick);
        else opening = false;
      }
      tick(start);
    }
    function stopOpening() {
      if (!opening) return;
      cancelAnimationFrame(raf);
      opening = false;
      angle = { ...home };
    }
    function show(t, group, location, visible) {
      stopOpening();
      const changed = year !== t || runs !== group || layers !== visible;
      layers = visible;
      year = t;
      runs = group;
      cell = location;
      if (changed) {
        field=paintContours(ctx, sampleMap, year, runs, layers);
        render(true);
      } else placeSensor();
    }
    try { if (root.THREE && canvas.getContext('webgl2')) gpu = make3D(canvas, ink); }
    catch (error) { console.warn('Using the overhead map', error); }
    if (!gpu) useFallback();
    else {
      canvas.addEventListener('webglcontextlost', useFallback, { once: true });
      resize();
    }
    new ResizeObserver(resize).observe(viewport);
    return {
      show, at, setMap, openView,
      sample(c) {
        return { n:field.total, co2:Math.round(field.co2[c]*field.total), gas:Math.round(field.gas[c]*field.total) };
      },
      get map() { return map; },
      get available() { return Boolean(gpu); },
      rotate(dx, dy) {
        if (opening) { cancelAnimationFrame(raf); opening = false; }
        angle.yaw = clamp(angle.yaw - dx*.006, .55, 4.4);
        angle.pitch = clamp(angle.pitch + dy*.004, .13, 1.2);
        render();
      },
      reset() { stopOpening(); angle = { ...home }; render(); }
    };
  }
  root.FuturesSurface = { ensemble, create, decode, frequency, frameIndex, mapSampler, scales };
})(typeof window === 'undefined' ? module.exports : window);
