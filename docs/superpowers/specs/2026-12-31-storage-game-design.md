# "Run the storage site": game design and contracts

This is the design of the first version. `2027-01-02-storage-game-guide-and-speed.md` replaces its parts on the solver (section 3), the grid, the stored years and the drawing. It also has the new values of the dome and the slope.

A small browser game on its own page, `storage-game.html`. The player drills wells, sets the rates and stores a target amount of CO₂. The pressure must stay below its limit, and the CO₂ must stay away from the faults, the old wells and the licence line. The physics is the VE model of the site (`ve2d-model.js`), live, in a worker.

Rules for all text on the page and for all comments: short sentences, active voice, simple words, no contractions, no slang. Write "about", not false precision. Do not say that this is the first game of its kind. Use no company name and no real project name. Do not mention methane, gas caps or three phases: this page is about CO₂ and salt water only.

## 1. The game

### 1.1 Loop

1. **Plan.** The player sees the block. A tap on the reservoir drills a well there. A drag moves it. Each well has a rate slider.
2. **Inject.** The player presses "Start injection". One year takes about 1 second (a second speed is 3 times faster). The player changes the rates while the years pass, and can pause. The player can also drill a new well in the middle of a run, if the site allows more wells.
3. **Push or stop.** When the target is reached, the button "Stop and close the wells" appears. The player can stop, or go on for a higher number at a higher risk.
4. **Wait.** The wells close. The next centuries pass in about 8 seconds. The CO₂ still moves up the slope. The player can only watch.
5. **Result.** Three marks, the number of million tonnes, and where the CO₂ is now.

At any time the player can go back to an earlier year and try again from there. The page says why: "This is what a model is for. A real site has no way back."

### 1.2 Rules (exact)

- A model month is the smallest step. A new rate starts at the next month.
- **Well pressure limit.** The rule 40 CFR 146.88(a) holds the pressure of a CO₂ well below 90 % of the fracture pressure. The fracture pressure is 0.16 bar for each metre of depth, and the water pressure is 0.105 bar. So the limit over the water pressure is `(0.9 × 0.16 - 0.105) bar/m × depth of the reservoir top at the centre of the site`.
- **Well pressure.** It is the pressure of the cell plus the near-well term of Peaceman (equivalent radius 0.198 × the cell size, well radius 0.1 m). After the first month the rock near a CO₂ well holds only CO₂, so the term uses the mobility of CO₂ in the full thickness. A fine radial solution gives values within 3 bar at 33 mD (of 60 to 70 bar). At 150 mD the game is 10 to 19 % higher, because its cells are large.
- When the pressure of a well reaches the limit at the end of a month, the well closes itself. It stays closed for 12 months. Then its rate is 0 and the player can open it again. This is a "trip".
- The warning comes at 85 % of a well limit and at 70 % of a fault limit. A fault warns early, because its pressure continues to rise after the wells stop. The numbers are in `geometry.warn`.
- **CO₂ that leaves the block.** Each open site has a licence line on all sides, so this CO₂ crosses the line and the game is lost.
- **Fault pressure limit.** Each fault has its own, lower limit (a chosen number for each site). At the limit the fault slips and the site closes: the game is lost.
- **Contact.** The game is lost when a column of more than 0.5 m of mobile CO₂ is in a cell that the fault trace crosses, in the cell of an old well, or in a cell on or outside the licence line. This is also true in the waiting time.
- **Time.** The game is lost when the injection years end and the target is not reached.
- **Relief well** (one site only): it takes salt water out. It closes itself for good when a column of more than 0.5 m of CO₂ is in its cell.
- **Three marks:** (1) the target is stored and the site is still safe at the end of the wait; (2) no well closed itself; (3) one extra task for each site: a higher amount, fewer wells, or a share of the CO₂ that no longer moves.

### 1.3 Sites

These are the values after the tuning. `SITES` in `storage-game-engine.js` is the source.

| id | Name | Depth, permeability, thickness | Task | Third mark |
| --- | --- | --- | --- | --- |
| `dome` | The dome | 1300 m, 80 mD, 120 m, one wide dome | 20 Mt in 25 years, 1 or 2 wells | 55 Mt or more |
| `tight` | Tight rock | 1900 m, 22 mD, 120 m, two low domes | 28 Mt in 25 years, up to 4 wells | 38 Mt or more |
| `fault` | The fault | 2000 m, 40 mD, 90 m, one dome, one long fault with a limit of 10 bar | 25 Mt in 25 years, up to 3 wells | 30 Mt or more |
| `slope` | The slope | 2000 m, 60 mD, 90 m, a slope of 1.5°, three old wells up the slope | 20 Mt in 20 years, up to 3 wells, wait 500 years | 85 % of the CO₂ no longer moves |
| `box` | The closed box | 1600 m, 110 mD, 40 m, closed edges, one dome | 20 Mt in 25 years, up to 3 wells and 1 relief well | 25 Mt or more |

The permeability changes from place to place (factor `exp(s·G - s²/2)`, wavelengths from 4 km to 1 km, s = 0.35 on the faces and 0.2 at a well). `frame.wells[].perm` is the factor at a well, and the page shows it as easy, average or slow rock. The first rate of a well is `site.startRate`.

All sites are open from the start. There is no lock.

### 1.4 When the sites are good

For each site, a test or a script shows these results:

- A sensible plan gets all three marks. The plan is in the test file.
- A second plan with other well positions gets the target too.
- The careless plan (one or all wells at the most tempting place, the top of the dome, at the maximum rate from the first month) does not get all three marks. It loses or trips.
- Random play (600 games for each site: random wells inside the licence, random constant rates) reaches the target in 1 to 26 % of the games, and wins three marks in less than 1 %. The first site is the easiest.
- The best plan is not the maximum rate everywhere, and it is not the same trick on each site.
- One full game (25 years and the wait) needs less than 2 s of processor time on a desktop computer.

## 2. Files

| File | Role |
| --- | --- |
| `ve2d-model.js` | One small addition: several wells with free rates (section 3). |
| `storage-game-engine.js` | The rules, the sites, the game state. No drawing, no DOM. UMD, global `StorageGame`, needs `VE2D`. |
| `storage-game-worker.js` | Loads the two files above and answers the messages (section 4). |
| `storage-game-view.js` | The picture: one WebGL2 canvas, with a simple 2D canvas version as a fallback. No React, no rules. UMD, global `StorageGameView`. |
| `StorageGamePage.jsx`, `storage-game.css`, `storage-game.html` | The page. |
| `tests/storage-game-*.test.js` | Tests, run with `node --test`. |

All bundle files share one global scope. So each top-level name in `StorageGamePage.jsx` starts with `sg`, `Sg` or `SG_`.

## 3. The addition to the VE model

`ve2d-model.js` has one well with a constant rate. The game needs several wells with rates that change. Add this and nothing else:

- An optional array `model.wells = [{ cell, rate, water }]`. `rate` is CO₂ in kg/s (0 or more). `water` is salt water that is taken out in m³/s (0 or more). If `model.wells` is absent, each result stays the same to the last bit.
- `solvePressure` and `stepTransport` use `model.wells` when it is there: the pressure source of a cell is `rate / rhoG - water`, the CO₂ source is `rate / rhoG`. The step limit for the injector cell applies to each well. `state.injected` counts all wells.
- Export `solvePressure`, `stepTransport` and one function for the pressure of a well (the same formula as in `kpis`, for any cell and rate, also for a water well).

The game engine has its own time loop. After each change of a rate the pressure interval starts small again: `clamp(0.25 × time since the change, 2 days, 0.5 year)`.

Tests: `assets/story-run.json` stays equal to a fresh run, and a run through `model.wells` with one constant well agrees with `VE2D.run`.

## 4. Contracts

Distances are in metres in the contract, except in the site table (km). Pressure is the rise above the start, in bar. CO₂ is in million tonnes (Mt).

### 4.1 Engine

```js
StorageGame.SITES                    // frozen array of sites, in the order of the table
StorageGame.create(siteId) -> game   // plan phase, no wells

game.geometry   // static data for the picture, all plain or typed arrays:
// { id, lx, ly, nx, ny, dx, dy,          the model grid (80 × 48 cells of 250 m)
//   top: { nx, ny, values },             depth of the reservoir top in m on a finer grid, node values,
//                                         from the edge x = 0, y = 0 to x = lx, y = ly (241 × 145 nodes)
//   thick: { nx, ny, values },           thickness in m on the same nodes
//   around: { x0, y0, x1, y1, nx, ny, values },  the same depth on a coarse grid far outside the block
//   faults: [{ line: [x0,y0,x1,y1], throw, limitBar }],
//   licence: [x0,y0,x1,y1] | null, oldWells: [{ x, y }], closed: boolean,
//   wellLimitBar,
//   warn: { well, fault, near },         where the warnings start: two ratios and a distance in m
//   site }                               the entry from SITES

game.addWell({ x, y, kind })   // kind 'co2' (default) or 'water'. Snaps to the cell centre.
                               // -> { ok: true, id } or { ok: false, reason } (too many, on a hazard, on a well, outside)
game.moveWell(id, { x, y })    // only while the well has never run
game.removeWell(id)            // only while the well has never run
game.setRate(id, mtPerYear)    // the next month uses it
game.start()                   // plan -> inject
game.step()   -> frame         // one month, or one step of the wait
game.stop()                    // inject -> wait, only when the target is reached
game.rewind(year) -> frame     // back to a stored year; 0 is the plan with the same wells. The later years are lost.
game.frame()  -> frame         // the current state again
```

```js
frame = {
  phase: 'plan' | 'inject' | 'wait' | 'done' | 'failed',
  time,                       // years since the start
  h, trail, p,                // Float32Array(nx*ny): mobile column m, column with trapped CO2 m (hMax - h), pressure rise bar
  wells: [{ id, name, kind, x, y, rate, asked, bar, ratio, closedUntil, total, perm, canMove }],
  faults: [{ bar, ratio, distance }],         // distance from the CO2 to the fault, m, or null without CO2
  nearest: { kind: 'fault'|'old-well'|'licence', index, distance } | null,
  stored,                     // Mt injected and still below
  where: { dome, pores, dissolved, moving },  // Mt
  marks: { target, calm, extra },             // true, false, or null while open
  events: [{ type, ... }]     // events of this step only
}
```

Event types: `warn-well`, `warn-fault`, `trip`, `reopen`, `near` (CO₂ is closer than `geometry.warn.near` to a hazard), `target`, `relief-closed`, `closed` (the wells close, the wait starts), `lost` with `cause: 'fault-pressure' | 'fault-co2' | 'old-well' | 'licence' | 'time'`, `end`. A `warn` or `near` event comes once, and again only after the value went back.

Names of wells are A, B, C, D in the order of drilling, and W for the relief well.

The engine is deterministic: the same actions at the same months give the same result, also after a rewind.

### 4.2 Worker messages

In: `{ type: 'open', site }`, `{ type: 'do', call, args }` (a call from the list above), `{ type: 'step', count }`. Each message has an `id`.
Out: `{ type: 'opened', id, geometry, frame }`, `{ type: 'frame', id, frame, result }`, `{ type: 'error', id, message }`. The arrays of a frame are transferred, not copied.

The page asks for each step. So a hidden tab, a pause or a slow computer needs no special code in the worker.

### 4.3 View

```js
StorageGameView.create(canvas, { lite, force2d, onLost }) -> view
view.kind                      // 'webgl' | 'canvas'
view.setGeometry(geometry)
view.setFrame(frame, next, t)  // draws between two frames, t from 0 to 1. next can be null.
view.setWells(wells, selectedId)   // positions before the first run, and which one is chosen
view.setCamera('block' | 'above', animate)
view.setLayers({ pressure: true })
view.resize(cssWidth, cssHeight, devicePixelRatio)
view.pick(cssX, cssY) -> { x, y } | null       // metres on the reservoir top
view.project(x, y, where) -> { left, top, visible }   // where: 'roof' (sea level end of a well) or 'top' (reservoir)
view.draw()                    // draws one time if something changed
view.destroy()                 // frees all GPU objects
```

The view never starts a loop by itself, except for the camera move after `setCamera(…, true)`. It draws only when something changed.

## 5. The picture

One picture carries the page: a **block model on a geological map sheet**, like the block diagrams of a geological survey. It is not a copy of the homepage, the story page or the atlas.

- **The sheet.** The block stands on a printed map. The contour lines of the same rock surface go on across the paper around the block, thin and pale, and fade out to the page colour. So the page has no plain background, and the canvas has no visible edge.
- **The block.** An open corner. The floor is the top of the reservoir, as a relief with soft light from the north-west, fine contour lines and a tint by depth (pale at the top of a dome, deeper in the lows). The two walls at the back show the layers above, from the sea floor down to the seal. The two faces at the front show the reservoir and the layers below it. The layers follow the shape of the dome and get flatter towards the surface. Under a dome there is a salt pillow.
- **Layers.** Colours of a geological map, in soft print tints, each with its lithology pattern in a slightly darker tone: dots for sandstone, dashes for mudstone, bricks for chalk, small crosses for salt. The patterns are fine and quiet. The beds have thin bedding lines and are not of equal thickness.
- **Faults.** A real step in the relief and in the layers, a dark trace on the floor, and a faint glass-like plane above it. The trace takes the pressure colour as the pressure on it gets near its limit.
- **Wells.** Thin steel rods from the top edge of the block down to the floor, with a small well head. A quiet pulse goes down the rod only while CO₂ flows. A relief well has a pulse that goes up.
- **CO₂.** Petrol blue glass below the roof: deeper colour for a thicker column, a fine darker edge, a soft light on the surface. It is never a bright green. The trapped trail is a pale blue stipple.
- **Pressure.** Thin lines of equal pressure (each 5 bar) on the floor, from ochre to vermilion near the limit of a well. They appear only when a well runs.
- **Hazards.** The licence line is a dashed ink line on the floor. An old well is the map symbol of a closed well (a circle with a cross) and a short grey rod.
- **No text and no boxes on the picture.** Only the letters of the wells, small, at the well heads. The page draws them in HTML.
- **Nothing moves before its cause.** No idle animation.
- **Loss.** If CO₂ enters a fault, it rises along the fault plane. If a fault slips, the block shifts by a small step along it one time. No explosion, no red flash.

Vertical scale: the relief is stretched about 15 times and the layers above are compressed. The page says so.

Camera: parallel projection, turned about 24°, tilted about 48°. "From above" is straight down with north at the top. The change takes 600 ms. With reduced motion it is immediate.

Colours (a start; keep the family, tune the values on the screen):

| Token | Value | Use |
| --- | --- | --- |
| sheet | `#e9eef0` | page |
| ink | `#2a2947` | text, lines |
| ink soft | `#5b5a78` | second text |
| CO₂ | `#0f5a70` | CO₂, progress |
| trail | `#8fb7c6` | trapped CO₂ |
| pressure | `#c07a1c` to `#bf3a2b` | pressure lines, gauges |
| sandstone (floor) | `#f1dce0` to `#b98fa9` | reservoir top, high to deep |
| mudstone seal | `#a97f9f` | seal |
| Jurassic | `#a8cad4` | layer above |
| Lower Cretaceous | `#b9cca6` | layer above |
| chalk | `#e3e8d6` | layer above |
| Palaeogene | `#eec39b` | layer above |
| young sand | `#f2e7bd` | top layer |
| salt | `#ead9de` | below |
| old red rock | `#c98d78` | base |

Budgets: one canvas; at most 1.6 million pixels on a computer and 0.9 million on a touch screen; multisampling only on a computer; no texture larger than 512 × 512; less than 3 ms of script for each drawn frame on a desktop computer; 0 frames when nothing changes; less than 60 MB of GPU memory. If WebGL2 is absent, the context is lost, or the lite level is 2, the 2D version draws the map from above: tint, contours, faults, CO₂, wells.

## 6. The page

- `html` class `site-game`. The shared header and footer, in light colours as on the atlas page. The file loads no script from another server: use `assets/storage-map/` for React.
- Type: one family, **Cabin** (Google Fonts, the variable width and weight axes, loaded without blocking), after the lettering of British survey maps. Fallback: `'Gill Sans', 'Gill Sans MT', Calibri, sans-serif`. Condensed widths for the small labels, normal width for text. No all-caps labels, no small label above a heading.
- No cards and no panels with a filled background. The controls stand directly on the sheet, with space and alignment as the structure.

```
computer (1000 px and wider), all in the first screen
┌ header ─────────────────────────────────────────────────────────┐
│ Run the storage site           The dome  Tight rock  The fault … │   the site names are the tabs, each with its three marks
│                                                                  │
│   (block, about two thirds of the width)      Store 25 Mt        │
│                                               in 25 years        │
│                                               ▬▬▬▬▬▬▬──── 14.2   │
│                                               A  rate slider     │
│                                                  pressure gauge  │
│                                               B  …               │
│                                               Fault  pressure    │
│                                               Nearest danger …   │
│                                               [ Start injection ]│
│ ├──────●───────────25┤ years of injection ├──── 300 ┤ wait       │
│ one line that says what happens now                              │
└──────────────────────────────────────────────────────────────────┘
phone: title, site tabs (one row that scrolls), block, year line, message, button row, wells. The block and the button row stay in view while the player moves the sliders.
```

- **Marks:** three short segments of a drill core in a small tray. A won mark fills its segment with a rock tint. The tabs show the best result of each site from `localStorage` (key `storage-game-v1`; the page works without storage).
- **Rate and pressure in one control.** The rate slider (native `input type="range"`, step 0.1 Mt per year) with the pressure gauge directly below it on the same width: a thin track, a fill, and a tick at the limit. Numbers next to it: rate and "72 % of the limit".
- **Year line.** One slider for the time. The part of the wait has its own scale. The player can pull it back to look at an earlier year. "Play from here" goes on from there.
- **Message line.** One sentence at a time, `aria-live="polite"`. It names the thing, the cause and what to do: "Well B is at 88 % of its limit. Lower its rate."
- **Result.** The right column changes from controls to result: the three marks with one sentence each, the amount, one bar that shows where the CO₂ is (under the dome, held in the pores, dissolved in the water, still moves), the lesson of the site, and the buttons "Next site" and "Try again". After a loss: one sentence with the cause and the buttons "Go back 3 years" and "Start again".
- **Keyboard.** "Drill a well" puts a well in a free place. Each well letter on the picture is a real button. The arrow keys move the chosen well by one cell while it can move. Space is play or pause when no control has the focus.
- **Below the game:** a short key of the symbols, "What is real, and what is simple" (section 7), and links to the VE simulator and its method.
- Links to a site: `storage-game.html?site=fault`.

Accessibility and quality: text contrast 4.5 or more, targets 44 px on touch screens, visible focus, no horizontal scroll from 320 px, reduced motion, no console errors.

## 7. What the page says about the physics

**The physics**

- The game runs the same vertical-equilibrium model as the VE simulator on this site, live in the browser.
- Each well raises the pressure in the whole rock, and the wells add up.
- CO₂ is lighter than salt water. It rises, spreads below the seal and follows the shape of the rock. A part stays in the pores behind it, and a part dissolves.

**The simple parts**

- The sites are made up. They are not real places.
- The permeability changes from place to place, and the field is made up. The density and the thickness (viscosity) of the CO₂ do not change with pressure or temperature.
- The well limit comes from the depth only: 90 % of a typical fracture pressure. There is no calculation of rock mechanics.
- The pressure stays fixed at the open edges of the block, so it leaves a little more easily than in a very large rock.
- The limit of a fault is a number that we chose. A real fault needs its own study. Many faults hold CO₂ for a very long time, but in this game a fault must stay dry.
- Wells open and close at once. There are no costs, ships, pipes or surveys.
- The model has cells of 250 m. The heights in the picture are stretched, and the layers above the reservoir are a drawing.
- A real site has no way back in time. That is why people use models first.

"Use it to get a feeling for the problem, not to design a site."
