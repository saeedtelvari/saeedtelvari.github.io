// The large skeletons in the rock behind the homepage sections. Pure: tests/geological-bones.test.js evaluates this file.
// Each skeleton is one filled path. It is about 2 units long, the head is at the right, and y goes down.
// A solid part has one winding and a hole has the other, so a non-zero fill keeps the eyes and the other holes open.
const DESCENT_SKELETONS = (() => {
  const make = draw => {
    const parts = [], skin = [];
    const path = (points, hole, list = parts) => {
      const area = points.reduce((sum, [x, y], i) => { const [u, v] = points[(i + 1) % points.length]; return sum + x * v - u * y; }, 0);
      list.push((area > 0) === !hole ? points : [...points].reverse());
    };
    const poly = (...points) => path(points);
    // A smooth closed shape through the points.
    const round = (points, hole, list) => {
      const n = points.length;
      path(points.flatMap((b, i) => {
        const a = points[(i + n - 1) % n], c = points[(i + 1) % n], d = points[(i + 2) % n];
        return [0, .25, .5, .75].map(t => [0, 1].map(k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)));
      }), hole, list);
    };
    const oval = (x, y, a, b = a, hole = false) => path(Array.from({ length: 14 }, (_, n) => [x + a * Math.cos(n * Math.PI / 7), y + b * Math.sin(n * Math.PI / 7)]), hole);
    // A curve through the points. at(t) gives the place and the direction, with t from 0 to 1 along its length.
    const curve = points => {
      const line = [];
      for (let i = 0; i < points.length - 1; i++) {
        const b = points[i], c = points[i + 1], a = points[i - 1] || b, d = points[i + 2] || c;
        for (let n = 0; n < 24; n++) {
          const t = n / 24;
          line.push([0, 1].map(k => .5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)));
        }
      }
      line.push(points[points.length - 1]);
      const far = [0];
      for (let i = 1; i < line.length; i++) far.push(far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
      const length = far[far.length - 1];
      return { length, at: t => {
        const goal = Math.max(0, Math.min(1, t)) * length;
        let i = 1;
        while (i < far.length - 1 && far[i] < goal) i++;
        const [a, b] = [line[i - 1], line[i]], share = (goal - far[i - 1]) / (far[i] - far[i - 1] || 1), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        return { x: a[0] + (b[0] - a[0]) * share, y: a[1] + (b[1] - a[1]) * share, dx: (b[0] - a[0]) / l, dy: (b[1] - a[1]) / l };
      } };
    };
    // A limb bone: thin in the middle, with a knob at each end.
    const bone = ([x1, y1], [x2, y2], w) => {
      const l = Math.hypot(x2 - x1, y2 - y1) || 1, u = [(x2 - x1) / l, (y2 - y1) / l], e = Math.min(w * .55, l * .2) / l;
      const side = [[-e * .5, .2], [0, .52], [e, .5], [e * 2.4, .27], [.5, .22], [1 - e * 2.4, .27], [1 - e, .5], [1, .52], [1 + e * .5, .2]];
      const place = ([t, h], s) => [x1 + u[0] * l * t - u[1] * h * w * s, y1 + u[1] * l * t + u[0] * h * w * s];
      round([...side.map(p => place(p, 1)), ...[...side].reverse().map(p => place(p, -1))]);
    };
    const limb = (points, w, taper = .82) => points.slice(1).forEach((point, i) => bone(points[i], point, w * taper ** i));
    // The backbone: one block for each vertebra, with a spine above it (up) and a small arch below it (down).
    const spine = (line, count, size, up = () => 0, down = () => 0) => {
      for (let n = 0; n < count; n++) {
        const t = (n + .5) / count, p = line.at(t), h = size(t) / 2, w = line.length / count * .39;
        const at = (a, b) => [p.x + p.dx * a - p.dy * b, p.y + p.dy * a + p.dx * b];
        poly(at(-w, -h), at(-w * .55, -h * .78), at(w * .55, -h * .78), at(w, -h), at(w * .82, 0), at(w, h), at(-w, h), at(-w * .82, 0));
        if (up(t)) poly(at(-w * .5, -h * .7), at(-w * 1.15, -h - up(t)), at(-w * .15, -h - up(t) * 1.04), at(w * .4, -h * .7));
        if (down(t)) poly(at(-w * .3, h * .8), at(-w * 1.1, h + down(t)), at(-w * .55, h + down(t)), at(w * .3, h * .8));
      }
    };
    // Ribs from the backbone between two places on it. sign 1 goes down and -1 goes up; back is how far a rib leans to the tail.
    const ribs = (line, from, to, count, length, width, sign = 1, back = .35) => {
      for (let n = 0; n < count; n++) {
        const share = n / (count - 1), p = line.at(from + (to - from) * share), l = length(share);
        const at = (a, b) => [p.x + p.dx * a - p.dy * b * sign, p.y + p.dy * a + p.dx * b * sign];
        const middle = [0, .2, .45, .7, .9, 1].map(t => at(-back * l * Math.sin(t * 2.2) , l * t));
        const half = [.5, .62, .55, .45, .32, .12];
        path([...middle.map(([x, y], i) => [x + half[i] * width, y]), ...middle.map(([x, y], i) => [x - half[i] * width, y]).reverse()]);
      }
    };
    // A paddle: one short bone, then rows of small round bones to the tip.
    const paddle = ([x, y], angle, length, width, rows, wide) => {
      const u = [Math.cos(angle), Math.sin(angle)], at = (a, b) => [x + u[0] * a - u[1] * b, y + u[1] * a + u[0] * b];
      bone(at(0, 0), at(length * .24, 0), width * .62);
      for (let row = 0; row < rows; row++) {
        const t = (row + .5) / rows, count = Math.max(1, Math.round(wide * (1 - t * t * .72))), across = width * (1 - t * t * .8);
        for (let n = 0; n < count; n++) {
          const [a, b] = at(length * (.31 + .69 * t), ((n + .5) / count - .5) * across + width * .3 * t * t);
          oval(a, b, length * .69 / rows * .4, Math.min(across / count * .42, length * .69 / rows * .46));
        }
      }
    };
    const teeth = ([x1, y1], [x2, y2], count, size) => {
      const step = [(x2 - x1) / count, (y2 - y1) / count];
      for (let n = 0; n < count; n++) poly([x1 + step[0] * n, y1 + step[1] * n], [x1 + step[0] * (n + .45), y1 + step[1] * (n + .45) + size * (.7 + .3 * (n % 2))], [x1 + step[0] * (n + .8), y1 + step[1] * (n + .8)]);
    };
    draw({ poly, round, oval, curve, bone, limb, spine, ribs, paddle, teeth, hole: points => round(points, true), skin: points => round(points, false, skin) });
    const all = [...parts, ...skin].flat(), xs = all.map(([x]) => x), ys = all.map(([, y]) => y);
    // The middle of the box goes to 0 0 and the longer side becomes 2 units.
    const box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)], scale = 2 / Math.max(box[2] - box[0], box[3] - box[1]);
    const mid = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    const text = list => list.map(points => `M${points.map(([x, y]) => `${((x - mid[0]) * scale).toFixed(3)} ${((y - mid[1]) * scale).toFixed(3)}`).join('L')}Z`).join('');
    return { d: text(parts), skin: text(skin), w: (box[2] - box[0]) * scale / 2, h: (box[3] - box[1]) * scale / 2 };
  };
  const hump = (t, middle, width) => Math.exp(-(((t - middle) / width) ** 2));

  const megalosaur = make(({ round, oval, curve, bone, limb, spine, ribs, teeth, hole }) => {
    const back = curve([[-1.02, -.2], [-.62, -.13], [-.12, -.16], [.24, -.17], [.42, -.24], [.5, -.37], [.61, -.45]]);
    spine(back, 46, t => .012 + .042 * hump(t, .62, .34), t => .006 + .05 * hump(t, .56, .26), t => (t < .48 ? .008 + .05 * t : 0));
    ribs(back, .56, .77, 11, s => .1 + .17 * Math.sin((s * .75 + .2) * Math.PI), .017, 1, .3);
    round([[-.24, -.2], [-.1, -.24], [.05, -.2], [.03, -.13], [-.07, -.09], [-.2, -.12]]); // hip
    bone([-.06, -.1], [.05, .08], .03); bone([-.1, -.1], [-.2, .05], .024);
    limb([[-.08, -.12], [.08, .11], [-.1, .32]], .068); bone([-.1, .32], [-.01, .49], .042);
    [[.15, .52], [.12, .56], [.05, .57]].forEach(end => bone([-.01, .49], end, .024));
    limb([[-.1, -.12], [-.09, .15], [-.35, .29]], .058); bone([-.35, .29], [-.36, .47], .036);
    [[-.22, .5], [-.25, .54], [-.33, .56]].forEach(end => bone([-.36, .47], end, .021));
    bone([.25, -.2], [.41, -.05], .036); limb([[.41, -.06], [.36, .04], [.45, .06]], .028); bone([.45, .06], [.5, .1], .015); bone([.45, .06], [.51, .06], .015);
    round([[.6, -.5], [.67, -.565], [.76, -.575], [.86, -.545], [.96, -.49], [1.01, -.42], [.99, -.385], [.84, -.375], [.7, -.38], [.62, -.41]]);
    hole([[.655, -.505], [.69, -.52], [.69, -.45], [.66, -.45]]);
    hole([[.725, -.535], [.76, -.53], [.76, -.49], [.735, -.485]]);
    hole([[.8, -.51], [.87, -.475], [.86, -.43], [.79, -.43]]);
    oval(.945, -.45, .017, .011, true);
    teeth([.98, -.39], [.74, -.38], 11, .036);
    round([[.61, -.4], [.67, -.345], [.78, -.29], [.92, -.285], [.965, -.305], [.95, -.325], [.8, -.335], [.7, -.36]]);
    teeth([.94, -.322], [.78, -.335], 8, -.024);
  });

  const sauropod = make(({ round, curve, bone, limb, spine, ribs, hole, teeth }) => {
    const back = curve([[-1.05, .13], [-.78, .02], [-.48, -.09], [-.18, -.18], [.12, -.17], [.32, -.17], [.52, -.3], [.72, -.42], [.9, -.42]]);
    spine(back, 66, t => .009 + .044 * hump(t, .5, .3), t => .004 + .036 * hump(t, .47, .22), t => (t < .4 ? .004 + .05 * t : t > .66 ? .008 : 0));
    ribs(back, .46, .64, 12, s => .13 + .15 * Math.sin((s * .8 + .15) * Math.PI), .017, 1, .22);
    round([[-.33, -.18], [-.2, -.235], [-.08, -.2], [-.1, -.13], [-.2, -.1], [-.3, -.12]]);
    limb([[-.2, -.12], [-.15, .12], [-.2, .31]], .075); limb([[-.25, -.12], [-.31, .1], [-.38, .29]], .064);
    [[-.2, .31], [-.38, .29]].forEach(([x, y]) => [0, 1, 2].forEach(n => bone([x - .02 + n * .02, y + .012], [x - .01 + n * .036, y + .055], .021)));
    bone([.1, -.17], [.25, -.01], .05); limb([[.24, -.03], [.2, .15], [.24, .31]], .06); limb([[.22, -.03], [.29, .13], [.36, .28]], .05);
    [[.24, .31], [.36, .28]].forEach(([x, y]) => [0, 1, 2].forEach(n => bone([x - .016 + n * .016, y + .01], [x - .012 + n * .025, y + .055], .018)));
    round([[.89, -.45], [.93, -.49], [.98, -.475], [1.03, -.42], [1.045, -.385], [1, -.375], [.93, -.39]]);
    hole([[.94, -.465], [.965, -.46], [.96, -.43], [.94, -.43]]); hole([[.985, -.44], [1.005, -.42], [.985, -.41]]);
    round([[.9, -.4], [.95, -.365], [1.02, -.35], [1.035, -.365], [.97, -.38]]); teeth([1.035, -.382], [.97, -.386], 5, .015);
  });

  const stegosaur = make(({ round, poly, curve, bone, limb, spine, ribs, hole }) => {
    const back = curve([[-1, .02], [-.7, -.06], [-.4, -.24], [-.12, -.33], [.18, -.24], [.42, -.06], [.62, .04], [.74, .05]]);
    spine(back, 46, t => .014 + .044 * hump(t, .5, .32), t => .006 + .036 * hump(t, .48, .26), t => (t < .4 ? .01 + .05 * t : 0));
    ribs(back, .5, .74, 11, s => .12 + .17 * Math.sin((s * .85 + .1) * Math.PI), .018, 1, .22);
    // Two rows of plates: each plate stands on the back, and the largest are above the hip.
    for (let n = 0; n < 15; n++) {
      const t = .15 + n * .056, p = back.at(t), size = .05 + .15 * hump(t, .47, .24), w = size * .5, lift = .058 * hump(t, .48, .28) + .012;
      const at = (a, b) => [p.x + p.dx * a + p.dy * b, p.y + p.dy * a - p.dx * b];
      round([at(-w * .45, lift), at(-w, lift + size * .5), at(-w * .1, lift + size * 1.12), at(w * .85, lift + size * .5), at(w * .42, lift)]);
      poly(at(-.0035, lift + size * .2), at(.0035, lift + size * .2), at(.0035, lift + size * .85), at(-.0035, lift + size * .85));
    }
    [[-.98, .02, -1.12, -.14], [-.95, .01, -1.02, -.2], [-.9, 0, -1.04, .14], [-.86, -.01, -.93, .14]].forEach(([a, b, c, d]) => poly([a - .018, b], [c, d], [a + .018, b]));
    round([[-.24, -.33], [-.1, -.37], [.03, -.31], [0, -.24], [-.1, -.2], [-.22, -.24]]);
    limb([[-.1, -.24], [-.04, .06], [-.1, .33]], .075); limb([[-.14, -.24], [-.2, .05], [-.29, .31]], .064);
    [[-.1, .33], [-.29, .31]].forEach(([x, y]) => [0, 1, 2].forEach(n => bone([x - .018 + n * .018, y + .012], [x + n * .034, y + .062], .022)));
    bone([.24, -.18], [.4, .06], .05); limb([[.39, .04], [.31, .18], [.35, .34]], .058); limb([[.37, .04], [.41, .19], [.48, .32]], .048);
    [[.35, .34], [.48, .32]].forEach(([x, y]) => [0, 1, 2].forEach(n => bone([x - .014 + n * .014, y + .01], [x + n * .024, y + .05], .017)));
    round([[.73, .015], [.79, -.01], [.87, .02], [.96, .07], [1, .105], [.96, .115], [.84, .1], [.75, .085]]);
    hole([[.8, .02], [.835, .03], [.825, .06], [.8, .055]]); hole([[.9, .06], [.93, .075], [.9, .085]]);
    round([[.75, .09], [.84, .115], [.96, .125], [.97, .14], [.86, .145], [.77, .12]]);
  });

  const ichthyosaur = make(({ round, oval, curve, spine, ribs, paddle, teeth, skin }) => {
    const back = curve([[-1.02, .3], [-.92, .14], [-.78, .02], [-.45, -.06], [0, -.09], [.4, -.06]]);
    spine(back, 74, t => .01 + .05 * hump(t, .72, .42), t => .004 + .045 * hump(t, .72, .26), t => (t > .16 && t < .46 ? .02 : 0));
    ribs(back, .44, .95, 25, s => .08 + .17 * Math.sin((s * .72 + .18) * Math.PI), .012, 1, .55);
    round([[.38, -.13], [.47, -.19], [.57, -.16], [.68, -.075], [.86, -.045], [1.05, -.03], [1.05, -.012], [.8, -.004], [.55, .012], [.41, .01]]);
    round([[.4, .02], [.55, .03], [.8, .012], [1.03, .002], [1.03, .02], [.8, .045], [.58, .075], [.44, .06]]);
    oval(.515, -.075, .062, .058, true); oval(.515, -.075, .045, .041); oval(.515, -.075, .022, .02, true);
    teeth([1.03, -.014], [.66, .002], 19, .017);
    paddle([.3, .1], 2.05, .32, .13, 8, 5); paddle([-.32, .1], 2.2, .19, .08, 6, 4);
    skin([[1.06, -.02], [.7, -.13], [.42, -.24], [.12, -.27], [.0, -.44], [-.08, -.26], [-.45, -.17], [-.76, -.06], [-.98, -.3], [-.91, .03], [-1.08, .34], [-.8, .13], [-.42, .15], [0, .22], [.36, .17], [.7, .08]]);
  });

  const plesiosaur = make(({ round, curve, bone, spine, ribs, paddle, teeth, hole }) => {
    const back = curve([[-1, -.08], [-.72, 0], [-.4, .02], [0, 0], [.2, -.02], [.45, .06], [.68, .04], [.86, -.11], [1, -.15]]);
    spine(back, 78, t => .014 + .05 * hump(t, .38, .24), t => (t < .5 ? .005 : .012), t => (t > .5 ? .01 : 0));
    [1, -1].forEach(sign => ribs(back, .22, .54, 15, s => .07 + .13 * Math.sin((s * .86 + .07) * Math.PI), .015, sign, .45));
    [[.02, .1, 1.95, .42], [.02, -.1, -1.8, .42], [-.5, .08, 2.25, .36], [-.5, -.06, -2.2, .36]].forEach(([x, y, angle, length]) => paddle([x, y], angle, length, .12, 9, 4));
    round([[.98, -.2], [1.05, -.215], [1.13, -.19], [1.21, -.15], [1.22, -.128], [1.12, -.12], [1.0, -.12]]);
    hole([[1.04, -.185], [1.07, -.185], [1.07, -.155], [1.04, -.155]]); hole([[1.11, -.17], [1.135, -.16], [1.11, -.148]]);
    round([[1, -.105], [1.1, -.095], [1.2, -.105], [1.21, -.09], [1.12, -.07], [1.02, -.08]]); teeth([1.215, -.126], [1.08, -.118], 8, .024);
  });

  const pterosaur = make(({ round, curve, bone, limb, spine, ribs, hole, skin }) => {
    const back = curve([[-.02, .36], [.0, .2], [.01, .02], [.03, -.1], [.12, -.2]]);
    spine(back, 24, () => .032, () => 0);
    [1, -1].forEach(sign => ribs(back, .36, .66, 7, s => .07 + .035 * Math.sin(s * Math.PI), .011, sign, .2));
    [-1, 1].forEach(s => {
      limb([[s * .04, -.04], [s * .22, .06], [s * .42, -.14], [s * .54, -.2]], .046, .85);
      limb([[s * .54, -.2], [s * .72, -.11], [s * .86, .02], [s * .95, .17], [s * 1, .32]], .034, .8);
      [[.57, -.27], [.6, -.25], [.61, -.22]].forEach(([x, y]) => bone([s * .54, -.2], [s * x, y], .013));
      limb([[s * .03, .24], [s * .15, .32], [s * .12, .5]], .03, .85); bone([s * .12, .5], [s * .14, .58], .014); bone([s * .12, .5], [s * .11, .58], .014);
      skin([[s * .05, -.06], [s * .22, -.02], [s * .4, -.19], [s * .56, -.24], [s * .76, -.14], [s * .92, .04], [s * 1.01, .33], [s * .84, .22], [s * .6, .16], [s * .36, .24], [s * .14, .42], [s * .05, .28]]);
    });
    round([[.1, -.24], [.0, -.34], [.14, -.3], [.24, -.29], [.4, -.31], [.62, -.4], [.4, -.255], [.24, -.2], [.14, -.18]]);
    hole([[.15, -.265], [.185, -.265], [.18, -.23], [.15, -.23]]); hole([[.24, -.27], [.34, -.28], [.26, -.235]]);
    round([[.15, -.175], [.26, -.185], [.42, -.24], [.58, -.34], [.42, -.215], [.27, -.16]]);
  });
  return { megalosaur, sauropod, stegosaur, ichthyosaur, plesiosaur, pterosaur };
})();
