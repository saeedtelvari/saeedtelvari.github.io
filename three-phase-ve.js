// Three sharp layers for the One well experiment. Telvari et al. (2026),
// doi:10.31223/X5P49D, §2.2 and Appendix A. Depth is positive downwards.
// Same code in the browser worker and in tools/futures-precompute.js.
(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) module.exports = factory(require('./ve2d-model.js'));
  else root.ThreeVE = factory(root.VE2D);
})(globalThis, function createThreeVE(VE) {
  'use strict';
  const bar = 1e5, g = VE.GRAVITY / bar, rb = 1000, year = VE.YEAR;
  // Table A.3, in order a0, a1, b1, ... . Pressure argument converted
  // to bar, derivatives below with respect to bar. Viscosity in Pa s.
  const fits = [
    [.01377,464.7,-378.3,-163.1,-114.2,16.74,2.506,56.76,20.21,22.51,6.303,-3.976,-.9955,-4.553,-.2635,.7068,.4358,1.176],
    [.004909,68.11,-61.91,137.2,-7.962,-28.07,-1.246,22.4,4.839,-7.902,-1.827,.2764],
    [.01398,4.717e-5,-1.989e-5,-2.211e-5,-8.102e-6,-2.916e-6,-3.038e-6,3.585e-6,-5.284e-7,2.918e-6,5.821e-7,8.952e-7,5.955e-7,9.503e-9,2.104e-7,-4.759e-8],
    [.006545,2.058e-5,-9.762e-6,1.016e-6,1.302e-6,7.019e-7,6.118e-8,-4.160e-7]
  ];
  // Tabulate once. No extrapolation beyond the pressure range.
  const stride = 12, resolution = 20;
  const table = new Float64Array((300*resolution+2)*stride);
  for (let i=0; i<table.length/stride; i++) {
    for (let f=0; f<4; f++) {
      const a = fits[f], off = i*stride + [0,4,8,10][f];
      table[off] = a[1];
      for (let j=2; j<a.length; j+=2) {
        const w = a[0]*j/2, t = w*i/resolution;
        const c = Math.cos(t), s = Math.sin(t);
        const v = a[j]*c+a[j+1]*s, d = w*(a[j+1]*c-a[j]*s);
        table[off] += v;
        table[off+1] += d;
        if (f < 2) { table[off+2] -= w*w*v; table[off+3] -= w*w*d; }
      }
    }
  }
  function prop(p, off) {
    const x = p * resolution, i = Math.floor(x), k = i*stride+off;
    return table[k] + (x-i)*(table[k+stride]-table[k]);
  }

  // Each cell contributes a 3x3 block to its own row and to each neighbour.
  // BiCGSTAB with block ILU(0) avoids a dense 11520 x 11520 matrix.
  function sparse(nx, n) {
    const N = n*3, row = nx*3;
    const block = () => new Float64Array(n*9);
    const D=block(), L=block(), R=block(), B=block(), T=block(), inv=block();
    function subProduct(a,b,c,k,j) {
      for(let r=0;r<9;r+=3) {
        const x=a[k+r]*inv[j]+a[k+r+1]*inv[j+3]+a[k+r+2]*inv[j+6];
        const y=a[k+r]*inv[j+1]+a[k+r+1]*inv[j+4]+a[k+r+2]*inv[j+7];
        const z=a[k+r]*inv[j+2]+a[k+r+1]*inv[j+5]+a[k+r+2]*inv[j+8];
        for(let s=0;s<3;s++) c[k+r+s]-=x*b[j+s]+y*b[j+s+3]+z*b[j+s+6];
      }
    }
    function factor() {
      inv.set(D);
      for(let k=0;k<n*9;k+=9) {
        if(k>=9) subProduct(L,R,inv,k,k-9);
        if(k>=9*nx) subProduct(B,T,inv,k,k-9*nx);
        const a=inv[k],b=inv[k+1],c=inv[k+2],d=inv[k+3],e=inv[k+4],f=inv[k+5],
              h=inv[k+6],i=inv[k+7],j=inv[k+8];
        const det=a*(e*j-f*i)-b*(d*j-f*h)+c*(d*i-e*h);
        inv[k]=(e*j-f*i)/det; inv[k+1]=(c*i-b*j)/det; inv[k+2]=(b*f-c*e)/det;
        inv[k+3]=(f*h-d*j)/det; inv[k+4]=(a*j-c*h)/det; inv[k+5]=(c*d-a*f)/det;
        inv[k+6]=(d*i-e*h)/det; inv[k+7]=(b*h-a*i)/det; inv[k+8]=(a*e-b*d)/det;
      }
    }
    function mul(a,k,x,i) { return a[k]*x[i]+a[k+1]*x[i+1]+a[k+2]*x[i+2]; }
    function apply(x,y) {
      for(let i=0;i<N;i+=3) {
        for(let r=0;r<3;r++) {
          const k=3*(i+r);
          let v=mul(D,k,x,i);
          if(i>=3) v+=mul(L,k,x,i-3);
          if(i>=row) v+=mul(B,k,x,i-row);
          if(i<N-3) v+=mul(R,k,x,i+3);
          if(i<N-row) v+=mul(T,k,x,i+row);
          y[i+r]=v;
        }
      }
    }
    function triangular(x,y) {
      for(let i=0;i<N;i+=3) {
        const k=3*i;
        let a=x[i],b=x[i+1],c=x[i+2];
        if(i>=3) { a-=mul(L,k,y,i-3); b-=mul(L,k+3,y,i-3); c-=mul(L,k+6,y,i-3); }
        if(i>=row) { a-=mul(B,k,y,i-row); b-=mul(B,k+3,y,i-row); c-=mul(B,k+6,y,i-row); }
        y[i]=inv[k]*a+inv[k+1]*b+inv[k+2]*c;
        y[i+1]=inv[k+3]*a+inv[k+4]*b+inv[k+5]*c;
        y[i+2]=inv[k+6]*a+inv[k+7]*b+inv[k+8]*c;
      }
      for(let i=N-3;i>=0;i-=3) {
        const k=3*i;
        let a=0,b=0,c=0;
        if(i<N-3) { a=mul(R,k,y,i+3); b=mul(R,k+3,y,i+3); c=mul(R,k+6,y,i+3); }
        if(i<N-row) { a+=mul(T,k,y,i+row); b+=mul(T,k+3,y,i+row); c+=mul(T,k+6,y,i+row); }
        y[i]-=inv[k]*a+inv[k+1]*b+inv[k+2]*c;
        y[i+1]-=inv[k+3]*a+inv[k+4]*b+inv[k+5]*c;
        y[i+2]-=inv[k+6]*a+inv[k+7]*b+inv[k+8]*c;
      }
    }
    function dot(a,b) {
      let sum=0;
      for(let i=0;i<N;i++) sum+=a[i]*b[i];
      return sum;
    }
    const [r,p,v,h,t,z]=Array.from({length:6},()=>new Float64Array(N));
    function solve(rhs, x) {
      factor();
      x.fill(0); r.set(rhs); p.set(r);
      let rho=dot(rhs,r);
      // Inexact Newton. Stop the linear solve at ~0.3% relative residual
      // and reassemble all three balances before accepting any time step.
      const tol=rho*1e-5;
      for(let k=0;k<300;k++) {
        triangular(p,h); apply(h,v);
        const alpha=rho/dot(rhs,v);
        for(let i=0;i<N;i++) { r[i]-=alpha*v[i]; x[i]+=alpha*h[i]; }
        if(dot(r,r)<=tol) return true;
        triangular(r,z); apply(z,t);
        const omega=dot(t,r)/dot(t,t);
        for(let i=0;i<N;i++) { r[i]-=omega*t[i]; x[i]+=omega*z[i]; }
        if(dot(r,r)<=tol) return true;
        const next=dot(rhs,r);
        if(!Number.isFinite(next)) return false;
        const beta=next/rho*alpha/omega;
        for(let i=0;i<N;i++) p[i]=r[i]+beta*(p[i]-omega*v[i]);
        rho=next;
      }
      return false;
    }
    return {D,L,R,B,T,solve};
  }
  // A synthetic rift field. Metres, positive down. Each fault
  // trace has a smooth map-view bend and tapers to zero throw at its tips.
  const nx=128, ny=80, spacing=250;
  const formation = {
    nx, ny, spacing, H:60, wellX:18125, wellY:8375,
    // mid-trace x, starting y, ending y, dx/dy, bow, signed throw
    faults:[
      [16700,1800,17900,.13,520,24],
      [5200,400,13000,.28,630,31],
      [8400,9100,19100,.21,-430,23],
      [10700,2400,13000,.32,470,-19],
      [13400,12600,19600,.06,280,16],
      [20800,300,10500,.33,-480,-20],
      [23000,8100,18800,.27,590,32],
      [26700,1300,14500,-.16,650,17],
      [28300,11100,19700,.17,-230,-25]
    ]
  };
  function trace(f,y) {
    const u=(y-f[1])/(f[2]-f[1])-.5;
    return f[0]+f[3]*(y-(f[1]+f[2])/2)+f[4]*(Math.cos(5*u)-.5)+.13*f[4]*Math.sin(12*u);
  }
  function throwAt(f,y) {
    const t=(y-f[1])/(f[2]-f[1]);
    return t<=0 || t>=1 ? 0 : f[5]*Math.sin(Math.PI*t);
  }
  // Gently plunging folds and en echelon closures on a regional dip.
  // The same continuous function drives the flow grid and the 3D mesh.
  const ridges=[
    [3.8,4.2,2.1,4.0,.26,54],[6,15.6,2,3.5,.18,47],
    [13.35,8.5,1.55,2.55,.35,97],[19.8,12.9,1.75,2.55,.29,101],
    [14.5,12.9,1.15,2.45,.17,29],[21.9,6.3,1.2,2.7,.32,50],
    [25.9,15.8,1.9,2.9,.3,57],[29,6,1.3,4.2,-.10,33],
    [17.7,5.8,2.4,3,.15,-28],[9.75,11.2,1.9,5,.35,-35]
  ];
  function depth(x,y) {
    const X=x/1000,Y=y/1000;
    let z=1520+4.6*(X-16)-2.2*(Y-10)+16*Math.sin(.64*X-.29*Y)+9*Math.cos(.67*Y+.28*X);
    for(const [cx,cy,sx,sy,tilt,h] of ridges) {
      const v=Y-cy, u=X-cx-tilt*v-.17*Math.sin(v);
      z-=h*Math.exp(-.5*((u/sx)**2+(v/sy)**2));
    }
    for(const f of formation.faults) {
      const t=throwAt(f,y);
      if(!t) continue;
      const d=x-trace(f,y);
      z+=t*(d>0?.68:-.32)*Math.exp(-Math.abs(d)/1750);
    }
    return z+3.8*Math.sin(1.43*X+.5*Y)*Math.cos(1.3*Y)+2.1*Math.sin(2.8*X-1.83*Y)+1.3*Math.cos(3.4*Y+X);
  }
  function grid() {
    const {H,wellX,wellY,faults}=formation, n=nx*ny;
    const xc=Float64Array.from({length:nx},(_,i)=>(i+.5)*spacing);
    const yc=Float64Array.from({length:ny},(_,j)=>(j+.5)*spacing);
    const zt=Float64Array.from({length:n},(_,c)=>depth(xc[c%nx],yc[Math.floor(c/nx)]));
    const tx=new Float64Array(n+ny), ty=new Float64Array(n+nx);
    const mx=new Float64Array(n+ny).fill(1), my=new Float64Array(n+nx).fill(1);
    const permMd=500;
    function overlap(x,y,dx,dy) {
      let mult=1;
      for(const f of faults) {
        if((x-trace(f,y))*(x+dx-trace(f,y+dy))>0) continue;
        mult*=1-Math.abs(throwAt(f,y+dy/2))/H;
      }
      return mult;
    }
    for(let j=0;j<ny;j++) for(let i=0;i<=nx;i++) {
      const k=j*(nx+1)+i, boundary=i===0||i===nx;
      tx[k]=VE.MD*permMd*(boundary?2:1);
      if(!boundary) mx[k]=overlap(xc[i-1],yc[j],spacing,0);
    }
    for(let j=0;j<=ny;j++) for(let i=0;i<nx;i++) {
      const k=j*nx+i, boundary=j===0||j===ny;
      ty[k]=VE.MD*permMd*(boundary?2:1);
      if(!boundary) my[k]=overlap(xc[i],yc[j-1],0,spacing);
    }
    const well=Math.floor(wellY/spacing)*nx+Math.floor(wellX/spacing);
    return {nx,ny,n,xc,yc,zt,H,dx:spacing,dy:spacing,area:spacing**2,tx,ty,mx,my,well,
            p:{phi:.2,k:VE.MD*permMd},scenario:{permMd}};
  }
  function sampleRuns() {
    return VE.latinHypercube(100,6,VE.mulberry32(321)).map(([cap,trans,p,phi,k,pos],i)=>({
      seed:107+i, cap:Math.round(5+30*cap), fault:10**(-4+4*trans),
      pressure:Math.round(115+60*p), porosity:.14+.14*phi, median:75*10**k,
      closure:pos<.34?'west':pos<.67?'east':'both'
    }));
  }
  function configure(m,s) {
    const {nx,ny,n,dx,dy}=m;
    // Anisotropic, spatially correlated log permeability with a
    // realization-specific azimuth, continuity and geometric mean.
    const random=VE.mulberry32(s.seed);
    const a=random()*Math.PI, length=900+random()*1800;
    const field=new Float64Array(n);
    for(let j=0;j<48;j++) {
      const phase=random()*2*Math.PI, direction=random()*2*Math.PI;
      const u=Math.cos(direction)/length, v=Math.sin(direction)/(280+random()*430);
      const kx=dx*(u*Math.cos(a)-v*Math.sin(a)), ky=dy*(u*Math.sin(a)+v*Math.cos(a));
      for(let c=0;c<n;c++) field[c]+=Math.cos(phase+kx*(c%nx)+ky*Math.floor(c/nx));
    }
    const order=Array.from(field.keys()).sort((a,b)=>field[a]-field[b]);
    order.forEach((c,i)=>{ field[c]=Math.max(10,Math.min(4000,s.median*10**(2.4*(i/(n-1)-.5)))); });
    const face=(a,b)=>2*a*b/(a+b)/m.scenario.permMd;
    for(let j=0;j<ny;j++) for(let i=0;i<=nx;i++) {
      const c=j*nx+i, f=j*(nx+1)+i;
      m.tx[f]*=face(field[i?c-1:c],field[i<nx?c:c-1]);
      if(m.mx[f]<1) m.mx[f]*=s.fault;
    }
    for(let j=0;j<=ny;j++) for(let i=0;i<nx;i++) {
      const c=j*nx+i;
      m.ty[c]*=face(field[j?c-nx:c],field[j<ny?c:c-nx]);
      if(m.my[c]<1) m.my[c]*=s.fault;
    }
    m.p.phi=s.porosity;
    return field;
  }
  function gasCap(m,s) {
    const h=new Float64Array(m.n);
    for(const west of [true,false]) {
      if(s.closure!=='both' && s.closure!==(west?'west':'east')) continue;
      const side=c=>{
        const x=m.xc[c%m.nx], y=m.yc[Math.floor(c/m.nx)];
        return west ? x>10000 && x< trace(formation.faults[0],y) && y>3200 && y<14300
                    : x>trace(formation.faults[0],y) && x<23000 && y>7400 && y<17700;
      };
      let crest=-1;
      for(let c=0;c<m.n;c++) {
        if(side(c) && (crest<0 || m.zt[c]<m.zt[crest])) crest=c;
      }
      const contact=m.zt[crest]+s.cap, queue=[crest];
      const visit=c=>{
        if(!h[c] && side(c) && m.zt[c]<contact) { h[c]=contact-m.zt[c]; queue.push(c); }
      };
      h[crest]=s.cap;
      for(let i=0;i<queue.length;i++) {
        const c=queue[i];
        if(c%m.nx) visit(c-1);
        if(c%m.nx<m.nx-1) visit(c+1);
        if(c>=m.nx) visit(c-m.nx);
        if(c<m.n-m.nx) visit(c+m.nx);
      }
    }
    return h;
  }

  // Fully implicit finite volumes. Per cell x = [Pc (bar), hc (m), hm (m)].
  // Three residuals are masses per pore area divided by reference densities.
  function solver(m, initial, pressure, { eastOnly=false, limit=230 }={}) {
    const {nx,ny,n,H,area,zt,p}=m, pv=p.phi*area;
    const matrix=sparse(nx,n);
    const {D,L,R,B,T}=matrix;
    const vec=()=>new Float64Array(3*n);
    const x=vec(), saved=vec(), res=vec(), delta=vec(), mass=vec(), old=vec();
    const rho=vec(), dr=vec(), phase=vec(), mob=vec();
    const dp=new Float64Array(n*9), dm=new Float64Array(n*9);
    const scale=[rb,600,100];
    const datum=1500;
    for(let c=0;c<n;c++) {
      const pb=pressure+rb*g*(zt[c]+H-datum);
      let pc=pb;
      for(let it=0;it<10;it++) pc=pb-(rb-prop(pc,0))*g*(H-initial[c]);
      x[3*c]=pc; x[3*c+2]=initial[c];
    }
    // Integrate the density expansion from the phase's lower interface
    // (Eq. 34). Differentiate with respect to lower pressure and height.
    function gas(j,h,base,off) {
      const r=prop(base,off), d=prop(base,off+1), d2=prop(base,off+2), d3=prop(base,off+3);
      const z=g*h, norm=scale[j%3];
      const b=h*(d-(d*d+r*d2)*z/2+(d3*r*r+2*d2*r*d)*z*z/6)/norm;
      const a=(r-d*r*z+d2*r*r*z*z/2)/norm;
      mass[j]=h*(r-d*r*z/2+d2*r*r*z*z/6)/norm;
      const i=j-j%3, methane=off===4;
      D[3*j]=b*(1-dr[i+1]*g*(H-x[i+2]-(methane?0:x[i+1])));
      D[3*j+1]=methane?0:a+b*rho[i+1]*g;
      D[3*j+2]=(methane?a:0)+b*rho[i+1]*g;
    }
    function properties() {
      for(let c=0;c<n;c++) {
        const i=3*c, k=3*i, pc=x[i], hc=x[i+1], hm=x[i+2], hb=H-hc-hm;
        if(!(pc>=12 && pc<=300)) return false;
        const rc=prop(pc,0), rm=prop(pc,4), dc=prop(pc,1), dmc=prop(pc,5);
        rho[i]=rb; rho[i+1]=rc; rho[i+2]=rm; dr[i+1]=dc; dr[i+2]=dmc;
        mass[i]=hb; D[k]=0; D[k+1]=-1; D[k+2]=-1;
        gas(i+1,hc,pc-rc*g*hb,0);
        gas(i+2,hm,pc-rc*g*(H-hm),4);
        phase[i]=pc+(rb-rc)*g*hb;
        phase[i+1]=pc;
        phase[i+2]=pc-(rc-rm)*g*(H-hm);
        dp[k]=1-dc*g*hb; dp[k+1]=dp[k+2]=-(rb-rc)*g;
        dp[k+3]=1; dp[k+6]=1-(dc-dmc)*g*(H-hm); dp[k+8]=(rc-rm)*g;
        mob[i]=hb/.001; dm[k+1]=dm[k+2]=-1000;
        for(let l=1;l<3;l++) {
          const j=i+l, off=6+2*l, mu=prop(pc,off);
          const factor=rho[j]/(scale[l]*mu);
          mob[j]=factor*x[j];
          dm[3*j]=mob[j]*(dr[j]/rho[j]-prop(pc,off+1)/mu);
          dm[3*j+l]=factor;
        }
      }
      return true;
    }
    function face(c,d,a,b,t) {
      const dz=.5*g*(zt[c]-zt[d]);
      for(let l=0;l<3;l++) {
        const i=c*3+l, j=d*3+l;
        const diff=phase[i]-phase[j]-(rho[i]+rho[j])*dz;
        const up=diff>=0?i:j, v=mob[up]*t, f=v*diff;
        res[i]+=f; res[j]-=f;
        for(let q=0;q<3;q++) {
          const k=3*i+q, w=3*j+q;
          const left=v*(dp[k]-(q?0:dr[i]*dz))+(up===i?t*diff*dm[k]:0);
          const right=-v*(dp[w]+(q?0:dr[j]*dz))+(up===j?t*diff*dm[w]:0);
          D[k]+=left; a[k]=right; b[w]=-left; D[w]-=right;
        }
      }
    }
    const out=[0,0,0];
    const wi=3*m.well;
    let actual=0;
    function boundary(c,t) {
      // Prescribed exterior brine head. No gas enters from outside.
      const i=c*3;
      const diff=phase[i]-pressure-rb*g*(zt[c]+H-datum);
      for(let l=0;l<3;l++) {
        const j=i+l, v=diff>0?mob[j]:l===0?H/.001:0;
        res[j]+=v*t*diff; out[l]+=v*t*diff;
        for(let q=0;q<3;q++) D[3*j+q]+=t*(v*dp[3*i+q]+(diff>0?diff*dm[3*j+q]:0));
      }
    }
    function assemble(dt,source) {
      out.fill(0);
      if(!properties()) return Infinity;
      for(let i=0;i<res.length;i++) res[i]=mass[i]-old[i];
      res[m.well*3+1]-=source/(pv*scale[1]);
      const unit=bar*dt*year/pv;
      for(let c=0;c<n;c++) {
        const i=c%nx, f=c+Math.floor(c/nx);
        if(i) face(c-1,c,R,L,unit*m.tx[f]*m.mx[f]);
        else if(!eastOnly) boundary(c,unit*m.tx[f]);
        if(i===nx-1) boundary(c,unit*m.tx[f+1]);
        if(c>=nx) face(c-nx,c,T,B,unit*m.ty[c]*m.my[c]);
        else if(!eastOnly) boundary(c,unit*m.ty[c]);
        if(c>=n-nx && !eastOnly) boundary(c,unit*m.ty[c+nx]);
      }
      // Rate target with an injector-cell pressure constraint (not BHP).
      // At the cap, solve for pressure and recover the delivered mass from
      // the discarded CO2 row. Release the constraint if the target binds.
      actual=source;
      if(source>0 && x[wi]>=limit-1e-9 && res[wi+1]<0) {
        actual+=res[wi+1]*pv*scale[1];
        res[wi+1]=x[wi]-limit;
        for(const a of [D,L,R,B,T]) a.fill(0,3*wi+3,3*wi+6);
        D[3*wi+3]=1;
      }
      let err=0;
      for(let i=0;i<res.length;i++) err=Math.max(err,Math.abs(res[i]));
      return err;
    }
    if(!properties()) throw Error('Initial pressure outside PVT range');
    const totals=()=>{
      const v=[0,0,0];
      for(let i=0;i<mass.length;i++) v[i%3]+=mass[i]*pv*scale[i%3];
      return v;
    };
    const start=totals(), exited=[0,0,0];
    let injected=0;
    function step(dt,source) {
      saved.set(x); old.set(mass);
      for(let it=0;it<16;it++) {
        const error=assemble(dt,source);
        if(error<2e-8) {
          if(actual<0) break;
          for(let j=0;j<3;j++) exited[j]+=out[j]*pv*scale[j];
          injected+=actual;
          return it;
        }
        if(!Number.isFinite(error)||!matrix.solve(res,delta)) break;
        for(let i=0;i<x.length;i+=3) {
          x[i]=Math.min(i===wi && source>0 ? limit : 299, Math.max(15,x[i]-delta[i]));
          x[i+1]=Math.max(0,x[i+1]-delta[i+1]);
          x[i+2]=Math.max(0,x[i+2]-delta[i+2]);
          if(x[i+1]+x[i+2]>H) x[i+1]=Math.max(0,H-x[i+2]);
        }
      }
      x.set(saved); mass.set(old);
      return -1;
    }
    function inventory() {
      const end=totals();
      return {start,end,exited:exited.slice(),injected,
        balance:end.map((v,l)=>v+exited[l]-start[l]-(l===1?injected:0))};
    }
    return {x,step,inventory};
  }
  // Stop the actual time integrator at each saved time, including the
  // short initial intervals when the CO₂ front moves most rapidly.
  const years = [0];
  for (const [end, interval] of [[1,.25], [5,.5], [15,1], [25,2.5], [100,5]]) {
    while (years.at(-1) < end) years.push(years.at(-1) + interval);
  }
  function simulate(s,onFrame,options={}) {
    const m=options.grid || grid();
    const field=configure(m,s);
    const sim=solver(m,gasCap(m,s),s.pressure);
    let time=0, dt=.25, cuts=0, steps=0, iterations=0;
    for(const target of years) {
      while(time<target-1e-10) {
        const interval=Math.min(dt,target-time);
        const count=sim.step(interval,time<30-1e-9?interval*1e9:0);
        if(count<0) {
          dt=interval/2; cuts++;
          if(dt<.0001) throw Error('Nonconvergence at year '+time+' for seed '+s.seed);
        } else {
          steps++; iterations+=count;
          time+=interval;
          dt=Math.min(options.maxStep||5,dt*(count<9 ? 1.7 : count>12 ? .65 : 1.15));
        }
      }
      const inv=sim.inventory();
      onFrame(target,sim.x,inv,field);
    }
    return {steps,cuts,iterations,...sim.inventory()};
  }
  const threshold = .1;
  // Preserve the strict binary test at every cell, with six bits of extra
  // precision near the contour. Long runs of dry or interior cells cost two
  // bytes each. The high bit signals a run followed by its length.
  function encode(field) {
    const bytes = [];
    const quantize = h => h > threshold
      ? Math.min(127, 64 + Math.floor(32 * Math.log2(h / threshold)))
      : Math.floor(63 * h / threshold);
    const cells = Uint8Array.from(field, quantize);
    for (let i = 0; i < cells.length;) {
      let n = 1;
      while (n < 255 && cells[i + n] === cells[i]) n++;
      if (n >= 3) bytes.push(128 | cells[i], n);
      else for (let j = 0; j < n; j++) bytes.push(cells[i]);
      i += n;
    }
    return btoa(String.fromCharCode(...bytes));
  }

  // East to west across the two dome centres. Use the nearest cell
  // centre on each grid column, and save the two actual gas heights in dm.
  const sectionCells=Array.from({length:87},(_,i)=>{
    const col=109-i, y=8500+((col+.5)*spacing-13350)*4400/6450;
    return Math.floor(y/spacing)*nx+col;
  });
  function runCase(sample, progress, options={}) {
    const co2=[], methane=[], section=[];
    let maxError=0, minPressure=Infinity, maxPressure=0;
    const stats=simulate(sample,(t,x,inv)=>{
      const c=new Float64Array(x.length/3), m=new Float64Array(c.length);
      for(let i=0;i<c.length;i++) {
        const pc=x[i*3];
        c[i]=x[i*3+1]; m[i]=x[i*3+2];
        if(!(pc>=12 && pc<=300 && c[i]>=0 && m[i]>=0 && c[i]+m[i]<=60+1e-8))
          throw Error('Unphysical column at year '+t);
        minPressure=Math.min(minPressure,pc);
        maxPressure=Math.max(maxPressure,pc);
      }
      for(let l=0;l<3;l++) {
        const relative=Math.abs(inv.balance[l])/Math.max(1, l===1 ? inv.injected : inv.start[l]);
        if(!(relative<1e-6)) throw Error('Mass imbalance at year '+t+' phase '+l+': '+relative);
        maxError=Math.max(maxError,relative);
      }
      co2.push(encode(c)); methane.push(encode(m));
      const bytes=[];
      for (const j of sectionCells) {
        const top=Math.round(m[j]*10), bottom=Math.round((m[j]+c[j])*10);
        bytes.push(top>>8,top&255,bottom>>8,bottom&255);
      }
      section.push(btoa(String.fromCharCode(...bytes)));
      progress?.(t);
    },options);
    return {co2,methane,section,maxError,minPressure,maxPressure,stats};
  }
  function browserWorker() {
    // Construct from the same factory, so previews also run under file://.
    const m=grid();
    delete m.depthAt;
    const src='const api=('+createThreeVE.toString()+')({GRAVITY:'+VE.GRAVITY+', YEAR:'+year+', mulberry32:'+VE.mulberry32.toString()+'});'+
      'onmessage=({data})=>{try{postMessage({result:api.runCase(data.sample,year=>postMessage({year}),{grid:data.grid})})}catch(e){postMessage({error:e.message})}}';
    const url=URL.createObjectURL(new Blob([src],{type:'text/javascript'}));
    const worker=new Worker(url);
    URL.revokeObjectURL(url);
    return {worker,grid:m};
  }
  return { prop, formation, depth, trace, throwAt, grid, configure, gasCap, solver, sampleRuns, years, simulate, runCase, sectionCells, browserWorker };
});
