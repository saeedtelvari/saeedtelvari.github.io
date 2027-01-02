# Sa'eed Telvari — personal site and VE simulator

The homepage, the story page, the CV and the browser-based VE simulator of Sa'eed Telvari, PhD candidate in Petroleum Engineering at Heriot-Watt University.

React 18 (UMD) components. Babel precompiles them into six bundles. These are the main looks:

- The homepage, the CV and the simulator use the dark "North Sea night" look. The simulator gets it from its default palette, `north-sea`.
- The story page uses a light flat look: art direction C, the textbook cutaway.
- The storage game looks like a printed sheet of a geological map.

---

## Pages

1. **Homepage (`index.html`).** This is the restored earlier design. The tag `homepage-archive-2026-10` keeps the original.
   - **Hero (`SubsurfaceHero.jsx`).** A moonlit offshore platform above a live vertical-equilibrium (VE) section of CO₂ injected into a faulted saline aquifer. It has two buttons: "Open the VE simulator" (primary) and "How VE models work" (the story page).
     - **Source of the claim.** "About two orders of magnitude faster" (the wording of the published paper, not "100×") links to the paper card (`#pub-ve-depleted-gas-2026`), as "(paper, 2026)".
     - **Text.** The top section is short on purpose: one sentence and a small player. The sections below keep their full text. Publications show the two latest papers first, and a button opens the others.
     - **Colour with depth.** Each section has the colour of the rock behind it: sea blue, green slate, plum shale and indigo (`DESCENT_ZONES` in `GeologicalDescent.jsx` and `--sec*` in `colors_and_type.css`). A canvas moves a slow, soft light through each bed, and a weak lamp follows the mouse. The lamp finds four hidden skeletons, which stay clear for some seconds, and it shows the names of the skeletons and of the oil and gas. Without a mouse, a hidden skeleton shows in the middle of the window. With reduced motion all of them show.
     - **One art style.** The sky, the sea, the platform and the carrier follow the same rules: one navy palette; crisp man-made shapes and soft nature; three stroke weights; light on water is always short horizontal dashes; moonlight from the upper right; slow motion only, still under reduced motion.
     - **Sea (`HeroSea.jsx`).** A WebGL shader draws the sea strip (`--hero-sea-h`, about 88 px at 1440 × 900, 52 px at 860 px and below) in true perspective, in the drawn style: rows of short ripple arcs come towards the viewer, flat tone bands, a light path of dashes under the moon or the sun that is strong on the near water, and a lit horizon line. Its colours come from the height of the sun (`HeroLight.js`). It draws at most 30 frames per second, caps the pixel ratio at 2, stops off-screen, in a hidden tab and under reduced motion (one frame), and starts after the page is idle. The shader runs in a worker on an `OffscreenCanvas` (made from a Blob at run time), so even the WebGL context costs the page thread nothing; browsers without `OffscreenCanvas` run it on the page thread. The program compiles in the background (`KHR_parallel_shader_compile`). Until it is ready, a flat gradient in the shader's base tones shows, and the canvas fades in over 400 ms. Without WebGL (or its derivatives extension, or after a context loss, or when the worker fails) an SVG sea in three drifting layers takes its place. The ripple arcs and the tone highlights scale with the light on the water (`heroSeaLight`: the daylight or the moon setting, lowered by rain), so a rainy new-moon sea is dark; a clear full moon looks as before.
     - **Horizon.** A far platform with a soft glow, a wind farm whose rotors turn with the live wind (`heroTurbinePeriod`; still below 1 m/s, stopped under reduced motion; each rotor is a small HTML box that the compositor turns), and a far ship at 38 %, clear of the main platform (hidden on phones). Rain falls at a slant set by the wind (`heroRainSlant`, 6° to 18°).
     - **Load order.** The hero renders in two steps. Step 0 is the name, the text, the buttons, the sky gradient, the cross-section, the well and the player; the loader leaves after it. Step 1, inside `React.startTransition`, adds the sky details, the sea and the platform with the carrier, in small slices. The hero clock starts after step 1. The static parts of the sky, the platform and the carrier are memoized; only the flow, the hose and the carrier's pose render on each frame. The weather reaches the sky through CSS variables (`--wx-stars`, `--wx-cloud`, `--wx-deck`, `--wx-fog`, `--wx-horizon`, `--wx-moon-op`), so a weather change does not build the sky again. `tests/hero-perf.test.js` keeps these rules.
     - **Platform and carrier (in `SubsurfaceHero.jsx`).** A fixed four-leg steel jacket converted for CO₂ injection: X-bracing, yellow splash-zone bands, the legs darker below the waterline, foam, a truss cellar deck, a process module, lit accommodation, orange lifeboats, a helideck with green lights, a lattice crane, a workover derrick over the well, red obstruction lights and white lights that flash Morse U. There is no flare. The platform is 20 % larger than before (`min(648px, 50.4vw)`, 62vw on phones). The CO₂ carrier (with a small "CO₂ carrier" label, hidden below 932 px) arrives in 2.2 s and moors alongside, with its deck lights and their reflections. During injection, small green droplets leave the perforations on a small canvas over the perforated interval (`HeroInjectionFlow`, at most 30 frames per second). At year 30 the pulses slow down and stop over 0.8 s and the hose empties before the carrier disconnects (`heroShutIn`); the well tubing stays filled with CO₂, drawn dim, as in a real shut-in.
     - **Sea state (`HeroWaves.js`).** The live wave height and mean period set a JONSWAP spectrum. Ten of its waves move on the sea strip and 22 on the water line, so high waves come in sets. A slow factor of about 0.6 to 1.6 (`heroWaveMood`, illustrative) adds calm and rough spells. The carrier rides the same waves.
     - **Water band (`HeroWater.jsx`, `HeroWaterLive.jsx`).** The sea at the site is 76 m deep (GEBCO 2020). A band of its own scale (`--hero-water`, 126 px at 1440 × 900, about 75 px on phones) lies between the sea level (`--hero-waterline`) and the seabed (`--hero-surface`, the top of the rock section). The jacket goes down to the seabed with X-braces, piles and scour rock, and the CO₂ flow goes on down the conductor. Three seabed sensors (at F1, F2 and next to the jacket) blink slowly, and a sonar ping rises from F2. On the seabed stand boulders with soft corals and anemones, starfish, a wellhead frame with a pipeline, and the wreck of a steam trawler far away. The seabed has dunes, two reefs with corals, sea pens, a crab and a hollow around the jacket feet (`heroWaterBed`). Phones leave out half of the small items. The jacket legs carry anemones and soft corals below the mussels. Faint lamp cones, moon shafts and mussels are static. A canvas (at most 30 frames per second, off when the hero is not in view) moves the sea surface and marine snow on the orbits of the live waves (they get smaller with depth, drawn 6× true size), lets each crest climb the jacket legs with spray and foam (`heroWaterAround`; illustrative), drifts the snow with the live current, adds a school of fish at the jacket, a warm top layer from June to September and a sediment haze in a gale. `HeroWaterLife.js` draws on the same canvas: two harbour porpoises that cross and come up to breathe, a herring school that opens when a porpoise comes near, four cod at the seabed, and an ROV with a tether and a light at the jacket. The only text: "76 m", and "seabed" on the axis.
     - **4D survey (`HeroSurvey.jsx`).** The "4D" button in the player runs a pass at the current year, at any year. No pass starts by itself. A survey ship sails across the hero and fires shots. The ship tows five streamers of 3 km. Behind it a difference image of the CO₂ appears. The image is a convolutional model of the time-lapse reflectivity: a fractional impedance change for mobile and residual CO₂ (and for leaked CO₂ in the overlying aquifer), a small pressure signal during injection, the velocity push-down below the CO₂, a lateral blur of 25 m, and a 30 Hz Ricker wavelet in depth. Thin CO₂ dims by itself through the tuning thickness. Band-limited noise and weak boundary residuals copy the non-repeatability of real 4D data. The "real" CO₂ differs a little from the model plume, as real monitoring never matches the model: the mobile column varies in thickness, the updip side is a few percent wider, and three thin baffle layers hold CO₂ near the well. The image fades in over half a streamer behind the gun (the fold), and each shot ring has an echo from the top of the CO₂. The image holds, then fades. The ship goes left to right, then right to left. During a pass the model clock runs at 0.03 of its speed until the image has almost gone, and the droplet emission slows with it. After the end of the run, a pass runs in real time: the image holds for about four seconds, fades, and the button works again. The image builds after the first painted frame. It is clear where nothing changed, over a thin shade, so the rock stays in view. The canvas exists only during a pass (at most 30 frames per second). The only text is the chip "4D survey · year N". The chip moves to a free place when the player card or the leak card covers its first place.
     - **Live weather (`HeroWeather.js`).** After the page has loaded and is idle, the browser asks Open-Meteo (`api.open-meteo.com` and `marine-api.open-meteo.com`) for the current weather (with the cloud at three heights, snow and visibility), waves (height, period and direction) and sea current at 57.5° N, 2.5° E, the North Sea point of the story page. The request carries no personal data, but Open-Meteo sees the visitor's IP address. While the page stays open in a visible tab, it asks again about every half hour. It is skipped when the browser asks to save data, times out after 4 s, and is kept for 30 minutes in localStorage (`hero-weather-v2`). The data maps to one of seven drawn states (fog, snow, rain, gale, overcast, partly cloudy, clear). Low and middle cloud close the sky, high cloud draws thin wisps, and visibility below 10 km makes the horizon pale. The scene looks south, so east is on the left. The real wind direction sets the side to which the clouds, the rain and the moonlit patches move, and the wave direction sets the side to which the waves run. The wind speed sets the speed of the clouds. Without data the hero shows typical weather, the approved default look, in the real light of the hour. The player names the source and links to open-meteo.com, as the CC BY 4.0 licence asks.
     - **Carrier and transfer (`HeroTransfer.js`).** The carrier follows the first CO₂ ships of the North Sea: two large cylinder tanks and a wind rotor. A window in each tank shows the cargo, which falls over the 30 injection years, and the empty hull floats higher. One ship stands for all the trips of these years. The carrier arrives, the hose swings over from the loading arm, and the CO₂ fills the hose, the deck pipe, the conductor and the well (`filling`) before the injection years start. One route (`#site-feed-route`) carries the hose, the CO₂ and the pulses. The wave loop in `HeroWaterLive.jsx` moves its end with the heave and the pitch of the hull, so the hose stays on the coupling. After year 30 the hose drains to the arm and swings back, and the carrier leaves.
     - **Daylight (`HeroLight.js`).** The browser calculates the height and the direction of the sun and of the moon at the same North Sea point, from the clock. No request is necessary. The times of sunrise and sunset agree with published times to 2 minutes, and the times of the moon to 6 minutes. Two colour tables (clear sky and closed sky) hold the sky, the clouds, the sea and the water below for six heights of the sun, and the rows in between are mixed. The colours are custom properties (`--wx-…`) on `#home`, so the static drawings do not build again. `heroTone()` mixes the night colour of the steel with a day colour. The lamps go off by day and stay partly on in dull weather. The light changes once per minute while the page is open. The side behind the text stays dark at every hour, so the text keeps its contrast. On phones the sun and the moon keep one free place at the top right.
     - **Moon.** The disc shows the real phase, computed in the browser (synodic month from the new moon of 2000-01-06 18:14 UTC). The strength of the moon path follows the lit fraction and the cloud cover; at a new moon, and while the moon is under the horizon, the path is off.
     - **Debug view.** `index.html#weather=clear|partly|overcast|rain|snow|fog|gale`, optionally with `&moon=<phase 0..1>`, `&from=<wind direction in degrees>`, `&time=<HH:MM, UTC>` and `&date=<YYYY-MM-DD>`, shows one state without a fetch. The open page follows a change of the hash.
     - **Pace (`HeroPace.js`).** The page measures its own frame time. It does not count a scroll or a covered window. After two slow windows of 1.5 s it goes to level 1 (20 drawn frames per second, no small movements inside the drawings) and, if that is not sufficient, to level 2 (10 frames per second; sea, sky and photo grain stay still). It never goes back up in the same visit. The model result does not change. On every computer the model clock draws at most 30 frames per second, and the stars are not built by day.
     - **Memory.** The rock photos are grey tiles with no seam, made before (`assets/rock-*.webp`), because filters and masks inside SVG patterns keep many large copies in graphics memory. The soft light in the lower rock has a canvas at a third of the resolution, and the skeletons that the light finds have a second canvas that is only as large as necessary. The model worker stops after its one run.
     - **Phones and tablets (`SiteLite.js`).** A touch screen gets a light version, because its browser closes a page that uses too much graphics memory: no rock photos, no blending or blur, no WebGL sea, no canvas over the lower rock, low-resolution canvases and fewer frames. A mark in `localStorage` shows that the page is open and in view. If the mark is still there at the next visit, the browser closed the page by itself, and a still version loads for a week. To see the versions on a computer, open `index.html#lite=1` or `index.html#lite=2`.
     - **Fast first paint.** `#app-loader` in `index.html` holds a static copy of the role, the name and the summary, with the same classes as the React hero. The visitor reads them before React runs. The loader is `aria-hidden`, so screen readers hear the text once. The Google Fonts stylesheet loads without blocking the render.
   - **Hero model (`hero-geology.js`).** The page, `hero-simulation-worker.js` and the tests share it. It is a conservative sharp-interface VE model:
     - residual-trapping hysteresis;
     - fault contacts that balance the gas-water level;
     - fault leakage into an overlying aquifer once the mobile column passes the fault rock's entry height;
     - a third phase: a methane cap (150 kg/m³) in the trap left of F1. It lies still until the injection overpressure at F1 passes the seal limit, after about 4 to 7 years. Then some of it goes up the fault with the same leak law. It has no residual trapping. The numbers are illustrative;
     - a 30-year injection followed by migration to year 2000.
   - **Hero display.** The player shows the CO₂ inventory (mobile, residual, leaked). The depth axis is linear below an explicit break. A fault leak is a flow of soft CO₂ droplets along the fault plane, drawn on one canvas (`HeroLeakFlow`): the droplets gather in the plume, squeeze up the damage zone, rise on the fault and spread under the overlying roof into the leaked pool. The rate follows the fault flow. No card shows numbers at the faults: the picture shows the leak. The methane is pale straw with small bubbles, as the gas fields in the lower rock, and has one label; its droplets use a second `HeroLeakFlow`. The rock beds (`HERO_BEDS`) use the tones, the photo strength and the thin contacts of the lower rock. The model runs one time and stays at its end: there is no play, slider, restart or speed control. At the end only the last frame stays in memory (`heroRunEnd`) and the model clock stops. The run waits off-screen, and reduced motion shows the end at once. The note says that this is a teaching model of a saline aquifer, and that the depleted-gas model is in the 2026 preprint. A small badge ("2,000 yr · 0.2 s") gives the real run time of the hero model in the visitor's browser (`run.computeMs` from the worker); the full sentence is there for screen readers. It never says "100×". At year 2000 the player reads "complete" and links to the VE simulator.
   - **Sections (`HomeSections.jsx`).** Research with recent activity, projects, publications (DOIs and BibTeX; each card has the id `pub-<id>`) and contact (with a link to the web CV). They sit on a geological descent (`GeologicalDescent.jsx`) that continues the hero's rock down to the basement: sandstone, shale and chalk, an erosion surface over tilted beds with coal, a salt dome, normal faults that cut each bed on the plane (`descentRock`), oil and gas at the top of the sands (`descentTraps`), a few fossils and six large skeletons (`descentSkeletons`, `GeologicalBones.js`): a megalosaur, a sauropod, a stegosaur, an ichthyosaur, a plesiosaur and a pterosaur. Narrow screens have fewer skeletons. The section is illustrative.
   - **Wording.** The text of the field-scale case study is "field-scale case study". Do not name the project or its partners anywhere on the site, as in `site-content.js`.
2. **Story page (`ve-story.html`, "How VE models work").** A scroll story in seven stages, from orbit to a live VE model.
   - **Stage.** The stage stays pinned for seven screens. One value, `progress`, from 0 to 1, sets the camera, the time and the captions. Each stage plays by itself after a scroll step; scrolling back shows the end state. The story removes detail in steps, and it keeps one dome, one fault and one gas cap from start to end. It names no company. The map of the North Sea names projects only.
   - **First screen.** The h1 is "How VE models work", shown as an eyebrow above the name. Under the ppm line are its source (NOAA, Mauna Loa annual mean) and "7 short steps, about 1 minute. Scroll, or press Play all."
   - **Chapters and Play all.** A chapter bar (`nav aria-label="Story chapters"`) names the seven stages. A click goes to a stage and plays it. "Play all" plays each stage, waits 1.5 s, then goes on to the next; any scroll, key or click stops it. On phones the bar shows "3 of 7 · Into the rock" with previous and next buttons. The art keeps clear of the measured caption block and of the bar.
   - **Skip.** A "Skip to the end" link is always on screen while the story is pinned. It goes to the end panel. `main#main-content` holds the whole story, so "Skip to content" lands at its start.
   - **Sources and text versions.** The VE caption has a source line for the speed-up (the 2026 paper). Each stage has a visually hidden description of its figure (`SITE_STORY.descriptions`). The cell counter says "in this sketch", because the count depends on the screen width.
   - **End panel.** One short panel follows the live stage. Beside the text is a survey plate (`assets/story-plate.webp`, an AI-generated illustration in the style of a 19th-century geological plate, with a caption that says so). It has three links: "Back to the homepage", "Open the VE simulator" and "Read the publications". It has no copy of the homepage sections.
   - **Header and footer.** The header is clear over the pinned story (ink text on the light sky) and a solid bar after it. The footer is small and in the same look.
   - **Reduced motion.** The story becomes seven static frames, each with its caption. The camera does not move. The chapter buttons jump to the frames, and "Play all" is not shown. The live frame has its controls (play, year slider, 3D cells) and does not autoplay.
3. **CV (`cv.html`, `CVPage.jsx`).** A still sea with the name, then four sheets over the rock of the homepage (`GeologicalDescent.jsx`), each in the colour of its rock. It prints black on white. Every fact comes from `site-content.js`, which the homepage shares. The site has no CV PDF at the moment: the printed copy was not good enough, so the PDF, its links and the print button are off the site until the print layout is fixed.
4. **VE simulator (`simulator.html`, `SimulatorPage.jsx`, `SimViews.jsx`, `SimCharts.jsx`, `GuidePage.jsx`, `SimFirstRun.jsx`, `SimReport.jsx`).** The address is still `simulator.html`. Only the name text changed.
   - **Model.** One SI vertical-equilibrium (VE) model (`ve2d-model.js`) drives a structure map, a WebGL block diagram (`sim-block3d.js`) and a geological section.
   - **Physics.** Hysteretic residual trapping, a compressible pressure solve during injection, faults with throw and threshold-gated leakage, convective dissolution and spill-point trap analysis.
   - **Inventory.** Six classes, with the mass-balance error shown.
   - **Trust line.** The outcomes rail ends with "Educational VE model of a saline aquifer", a link to the Method verification and a "Cite this run" button. That button copies a citation with the scenario link and the date.
   - **Uncertainty.** Latin hypercube sampling in a worker, with P10/P50/P90 and a tornado.
   - **Sharing and display.** Share links, CSV exports, night and day themes, and six palettes. `north-sea` (the homepage colours) is the default; a stored choice wins.
   - **First-run guide (`SimFirstRun.jsx`).** Three short cards on the first visit (key `ve-simulator-guide-seen`), with the goal "Move the well so that nothing leaks in 1,000 years" (the default scenario leaks 5.2 %). The "Guide" button next to "Layers" opens it again. It takes the focus only when the visitor opens it with that button.
   - **Screening report (`SimReport.jsx`).** Export → "Screening report" opens a two-page A4 report to print or save as PDF: inputs, results at the final and current year, mass balance, figures, uncertainty, limitations and references with DOIs. The report and the Method tab share their text through constants in `GuidePage.jsx`.
   - **Method guide.** `simulator.html#method` opens the Method guide directly. KaTeX loads only when the Method tab opens.
   - **Icons.** The simulator uses the site's inline SVG icons (`Icon` in `Primitives.jsx`), not Font Awesome.
5. **GeoHackathon showcase (`geohackathon.html`, `HackathonPage.jsx`, `HackathonAgent.jsx`, `HackathonBuilder.jsx`, `hackathon-data.js`, `hackathon.css`).** The SPE GeoHackathon 2026 entry (joint third place): an LLM agent on GEMINI designs a deep-geothermal heating and cooling plant.
   - **Sections.** A hero with the plant in section, then 01 the brief (daily demand), 02 the 720-design screen, 03 the simulated year, 04 the agent (flowchart) and 04b the replay board, 05 the models (test grid, behaviour table, cost against performance, run times), 05b the model picks against our 13 stress tests, 05c the agent picks against the screen, 06 the stress tests and uncertainty of our pick, 07 the economics, 08 the plant builder and 09 the GEMINI pull request. A sticky chapter bar with a progress line links the sections; a switch at its end turns on a light theme (a colour filter on the dark design, kept in localStorage as `hk-theme`; dark is the default).
   - **Data.** `hackathon-data.js` is generated from the committed study results of the private design repository (demand, daily dispatch, full screen, stress tests, Monte Carlo, weather years, tornado, model picks, the agent run ledgers). Do not edit it by hand. The benchmark grid, the CAPEX split and the pull-request figures are typed in `HackathonPage.jsx` from the submitted slides.
   - **The agent (`HackathonAgent.jsx`).** An animated flowchart of the agent, its 15 tools, the simulation and the six gates (after the submitted diagram). Then a replay board: one tab for each live session, which plays by itself; the bar moves the replay without stopping it, and only the button pauses it. A feed shows every LLM call and tool call at its time, with live statistics. Long simulations are shortened on the bar (`HK_GAP_CAP`). To add a model, add its session to `RUNS` in `tools/hackathon-data.py`, its steps to `HK_RUNS`, and its key to `HK_ROSTER`; a roster entry without data shows as a pending tab.
   - **Plant builder (`HackathonBuilder.jsx`).** Visitors choose doublets, depth, heat top-up, CHP, chiller, free cooling and an aquifer store. `HK_BUILDER_ENGINE.run` looks the plant up in the 720-plant screen and says when a choice is snapped to the nearest simulated plant. A live mode (for example the design models in the browser through Pyodide) can replace `run` and keep its interface.
   - **Names.** Every top-level name in `HackathonPage.jsx` starts with `hk` or `Hk`, and every class with `hk-`, because the page shares the global scope and the dark stylesheet with `bundle.js`.
   - **Motion.** Sections reveal once on scroll; the year and the agent replays play once when they come into view. Under reduced motion everything shows at once and nothing plays.
6. **Run the storage site (`storage-game.html`, `StorageGamePage.jsx`, `storage-game.css`).** A small game about CO₂ storage with five sites. The page is not public yet: the sitemap and the menu do not list it.
   - **Play.** Drill wells on the block, set the rate of each well, and start the injection. Keep the pressure below the limits. Keep the CO₂ away from old wells, faults and the licence line.
   - **Files.** `storage-game-engine.js` has the sites and the rules. It uses `ve2d-model.js` and runs in `storage-game-worker.js`. `storage-game-view.js` draws the block with WebGL, or in 2D without WebGL.
   - **Change a site.** Edit its entry in `SITES` in `storage-game-engine.js`. The page reads all numbers and texts of a site from that entry: task, hint, lesson and third mark. `SG_SITES` in `StorageGamePage.jsx` has only the order and the names of the tabs.
   - **Warnings.** The engine has the warning limits (`WARN`, `WARN_FAULT` and `NEAR`). The page and the picture read them from `geometry.warn`.
   - **After a change.** Bump `?v=` of the engine in the worker. Bump `?v=` of the worker in `SG_WORKER`. Run `node --test tests/storage-*.test.js`.
   - **Best results.** The browser stores them with the key `storage-game-v1`.
   - **Design.** `docs/superpowers/specs/2026-12-31-storage-game-design.md`.

## The seven stages of the story page

| # | Chapter | What the visitor sees |
| --- | --- | --- |
| 0 | Orbit | The Earth from orbit, with the North Sea near the top of the disc. A ppm counter goes from 280 to the current value. |
| 1 | North Sea map | The map card grows into a large map of the southern and central North Sea. Grey points are the gas fields that no longer produce. Then come the outlines of the project fields, the markers and the names of the CO₂ storage projects. A key and the attribution are on the map. A list ("Map data and sources") gives each project with its status and its source. |
| 2 | Descent | The layers of the map fade out. The map zooms in to the North Sea, and the camera goes down to an offshore platform. The caption says that the field of the next stages is a simplified model, not a site on the map. |
| 3 | Into the rock | A cutaway of the rock under the platform. It ends on a depleted gas field: a sandstone dome with a methane gas cap, brine below, and a fault on one flank. |
| 4 | Rock to grid | A 3D grid draws onto the dome. Then a 3D run starts: the CO₂ plume grows near the well and the gas cap moves a little. |
| 5 | 3D to VE | The horizontal cell boundaries fade out. The rock keeps its full thickness. Each column becomes one cell with a sharp gas interface at depth *h*. |
| 6 | Live VE | The same dome and fault run live in the browser with `ve2d-model.js`. The visitor can play, pause and scrub the years. Two links follow: "Open the VE simulator" and "Read the publications". Then the end panel follows. |

The spec is `docs/superpowers/specs/2026-10-25-homepage-story-design.md`.

## Bundles and page load

`node build.js` makes six bundles. A page loads only the bundles that it needs.

| Bundle | Source files | Loaded by |
| --- | --- | --- |
| `bundle.js` | `Primitives.jsx`, `site-content.js`, `Header.jsx`, `Footer.jsx`, `hero-geology.js`, `HeroTransfer.js`, `HeroLight.js`, `HeroWeather.js`, `HeroPace.js`, `HeroWaves.js`, `HeroSea.jsx`, `SubsurfaceHero.jsx`, `GeologicalBones.js`, `GeologicalDescent.jsx`, `HomeSections.jsx`, `CVPage.jsx`, `App.jsx` | All four pages. It is last on each page. |
| `story-bundle.js` | `story-content.js`, `ve2d-model.js`, `story-geometry.js`, `StoryStage.jsx`, `StoryChapters.jsx`, `StoryEarth.jsx`, `StoryFields.jsx`, `StoryRock.jsx`, `StoryBlock.jsx`, `StoryPage.jsx` | `ve-story.html` only, before `bundle.js`. |
| `hackathon-bundle.js` | `hackathon-data.js`, `HackathonPage.jsx`, `HackathonAgent.jsx`, `HackathonBuilder.jsx` | `geohackathon.html` only, before `bundle.js`. |
| `storage-map-bundle.js` | `StorageMapPage.jsx` | `storage-map.html` only, before `bundle.js`. |
| `open-data-bundle.js` | `OpenDataPage.jsx` | `open-data.html` only, before `bundle.js`. |
| `storage-game-bundle.js` | `storage-game-view.js`, `StorageGamePage.jsx` | `storage-game.html` only, before `bundle.js`. |
| `simulator-bundle.js` | `ve2d-model.js`, `sim-block3d.js`, `GuidePage.jsx`, `SimCharts.jsx`, `SimViews.jsx`, `SimFirstRun.jsx`, `SimReport.jsx`, `SimulatorPage.jsx` | `simulator.html` only, before `bundle.js`. |

`bundle.js` and `story-bundle.js` have no comments and no extra white space. `index.html` does not load `story-bundle.js`, `story.css`, the story JSON files or `land-110m.json`. `App.jsx` works on a page where `story-bundle.js` is absent.

## Styles

- `colors_and_type.css` is the dark look. The homepage, the CV, the simulator and the shared header and footer use it.
- `story.css` is style C. Only `ve-story.html` loads it, after `colors_and_type.css`, and only that page has the class `site-c` on `<html>`. Rules that change a shared part (body, buttons, skip link, header, footer) start with `.site-c`, so they override the dark rules on that page only. The story rules have names that no other page uses.
- `hackathon.css` is the GeoHackathon page only. It loads after `colors_and_type.css`, uses the dark tokens and has only `hk-` classes.
- `storage-map.css` is the storage map page only. That page is light with a dark map, and it has the class `site-atlas` on `<html>`. The file loads after `colors_and_type.css` and has only `smap-` classes and `.site-atlas` rules.
- `assets/land-<part>.json` are seven parts of a finer coast for that map. A part loads when the user zooms in there. `tools/land-parts.js` makes them from the `SMAP_PARTS` list in `StorageMapPage.jsx`.
- `assets/storage-relief.webp` is the picture of the mountains and the sea bottom on that map. Phones load `assets/storage-relief-small.webp`. Both come from the public domain picture "Gray Earth with shaded relief and ocean bottom" of Natural Earth. `tools/storage-relief.js` gives that picture the colours and the projection of the map. An update of the sites does not need this tool.
- `assets/storage-map/` holds the React files of that page and of the storage game. These pages load no code from other servers.
- `storage-game.css` is the storage game page only. That page has the class `site-game` on `<html>`. The file has only `sg` classes and `.site-game` rules.
- `tests/site-style.test.js` pins the border between the two files and keeps the shared rules unchanged.

## Repository structure

| Path | Role |
| --- | --- |
| `index.html`, `ve-story.html`, `cv.html`, `simulator.html` | Page entries. `App.jsx` picks the component from `data-page` on `#root`. |
| `colors_and_type.css` | The dark look: site tokens (the simulator's Earth night `--sim-*` values, kept identical by `tests/site-tokens.test.js`), base elements, hero, descent, sections, CV, header, footer and print. |
| `story.css` | Style C, for the story page only: the `--story-*` tokens, the story, its controls, the end panel, and the light header and footer. |
| `simulator-workbench.css` | The simulator's layout and its six palettes × night/day. `north-sea` is the default; the Earth tokens stay in the base `.ve-standalone` block. |
| `site-content.js` | Links, publications (verified DOIs, BibTeX), activity, projects and CV data. |
| `story-content.js` | The words and the ppm numbers of the story (`SITE_STORY`). |
| `Primitives.jsx` | Inline SVG icon set (`Icon`). |
| `Header.jsx`, `Footer.jsx` | Shared navigation. The site variant is transparent over the hero. On the story page (`story` prop) it is clear over the pinned story and a solid bar after it. The workbench variant is the simulator's bar. |
| `hero-geology.js`, `hero-simulation-worker.js`, `SubsurfaceHero.jsx` | The hero's geometry, model and rendering, with the platform and the carrier. |
| `HeroWater.jsx`, `HeroWaterLive.jsx`, `HeroWaterLife.js` | The hero's water band: the jacket to the seabed, the seabed and what stands on it, the live water canvas, and the animals and the ROV. The mouse or a tap leads the ROV. |
| `HeroPace.js` | The light mode for slow computers. |
| `HeroWaves.js` | The sea state: the wave spectrum and its slow change. |
| `HeroSea.jsx` | The hero sea: the WebGL shader and its SVG fallback. |
| `HeroTransfer.js` | The hose, the cargo of the carrier and the fill of the line to the well. |
| `HeroLight.js` | The daylight of the hero: the sun, the moon, the colours for each height of the sun, and the clock. |
| `HeroWeather.js` | Live North Sea weather (Open-Meteo), its seven drawn states, and the moon phase. |
| `GeologicalDescent.jsx` | The rock behind the homepage sections. |
| `GeologicalBones.js` | The large skeletons in that rock, as drawn paths. |
| `StoryPage.jsx` | The story page: the header, the stage, the end panel and the footer. |
| `StoryStage.jsx` | The pinned stage. It has the `progress` value, the chapter map, the captions, the skip link, the rail and the reduced-motion frames. The renderer API is in the first lines of the file. |
| `StoryChapters.jsx` | Placeholder art for each chapter. The art files below replace the placeholders. |
| `StoryEarth.jsx` | The art of chapters 0 and 2, and the camera of chapter 1: the globe, the map card, the large map and the platform. |
| `StoryFields.jsx` | The layers of chapter 1: the grey points, the outlines, the markers, the names, the key and the attribution. It places the names so that they do not overlap. It also has the list "Map data and sources". |
| `StoryRock.jsx` | The art of chapter 3: the cutaway. |
| `StoryBlock.jsx` | The art of chapters 4 to 6: the 3D grid, the VE columns and the live block with its controls. |
| `story-geometry.js` | The one scenario of the story (dome, fault, gas cap, well) and the section, grid and columns that come from it. The page, the worker, the precompute tool and the tests all read it. |
| `story-worker.js` | Runs the scenario once in a Web Worker for chapter 6. |
| `assets/story-run.json` | The stored run for chapters 3 to 5, at fixed years. A test keeps it equal to a fresh run. |
| `tools/story-precompute.js` | Writes `assets/story-run.json`. |
| `tools/cv-pdf.js` | Prints `cv.html` to `assets/cv.pdf` with headless Chrome (`CHROME_PATH` or the default path). The PDF is not on the site at the moment; do not commit it until the print layout is fixed. |
| `assets/land-110m.json` | The coastlines of chapters 0 to 2, as TopoJSON. They come from Natural Earth (public domain) at 1:110 m, through the `world-atlas@2.0.2` package. The page loads the file from this repository. It uses no CDN at run time. |
| `assets/north-sea-ccs.json` | The data of chapter 1: the gas fields that no longer produce, the outlines of the project fields and the projects (name, status, year, place, source). It has no company name. `tools/north-sea-map.js` makes it from the public map services of NSTA (UK) and NLOG (NL) and from `tools/north-sea-projects.json`. See the end of `docs/superpowers/specs/2026-10-28-north-sea-ccs-map-research.md`. |
| `ve2d-model.js` | The VE model. The simulator, the live chapter and the tests share it. |
| `HomeSections.jsx`, `CVPage.jsx`, `App.jsx` | The homepage sections, the CV and the page entries. |
| `sim-block3d.js`, `SimulatorPage.jsx`, `SimViews.jsx`, `SimCharts.jsx`, `GuidePage.jsx`, `SimFirstRun.jsx`, `SimReport.jsx`, `simulation-worker.js` | The VE simulator, its first-run guide and its screening report. |
| `storage-game.html`, `StorageGamePage.jsx`, `storage-game.css` | The storage site game: the page, the controls and the words. |
| `storage-game-engine.js`, `storage-game-worker.js`, `storage-game-view.js` | The sites and the rules of the game, its worker, and the picture of the block. |
| `bundle.js`, `story-bundle.js`, `simulator-bundle.js`, `storage-game-bundle.js` | Generated by `node build.js`. Do not edit. |
| `assets/` | Logo, favicons, the story data files, six geology textures (see `docs/geology-textures.md`), the project image and the social cards. |
| `docs/superpowers/` | Specs, plans and audits for the redesigns. |
| `tests/`, `tools/` | The tests, the script that makes the stored story run, the North Sea map tool and the CV PDF tool. |

## The archive tag

The tag `homepage-archive-2026-10` (commit `c9cc5f5`) keeps the earlier homepage. The homepage of this site is that design again, with the newer content. To compare, check out the tag and serve the folder. To bring back one file, run `git checkout homepage-archive-2026-10 -- <file>`.

## Run locally

Serve the folder with any static server:

```bash
python -m http.server 8000
```

If Python is not installed, use Node:

```bash
npx http-server -p 8080 -c-1
```

Open `http://localhost:8000` (or `:8080`).

## Rebuild and test

After you change a source file, rebuild the bundles and run the checks:

```bash
node build.js
node --test tests/*.test.js
node tests/site-smoke.js
```

`node build.js` loads the Babel compiler from cdnjs, so it needs a network connection. The tests that read `bundle.js` need a fresh build.

Assets use `?v=N` for cache busting. When `bundle.js` or `colors_and_type.css` change, bump the version on each page that loads them. `tests/site-smoke.js` checks that they match. `story-bundle.js`, `story.css`, `simulator-bundle.js` and `simulator-workbench.css` have their own version, on the page that loads them. `tests/site-smoke.js` also pins the current `simulator-bundle.js` version: change it there when you bump it.

If you change the story scenario or `ve2d-model.js`, write the stored run again:

```bash
node tools/story-precompute.js
```

To make a CV PDF for a check of the print layout (it needs a fresh `bundle.js`; the PDF is not on the site at the moment, so do not commit it):

```bash
node tools/cv-pdf.js
```

## Update the storage map

Do this every 6 to 12 months. `storage-map.html` reads `assets/co2-storage-sites.json` directly, so an update needs no build.

The file has the sites, the stops of the guided tour (`tour`) and the credit lines (`credits`). The type `oil` is for oil fields that use CO₂ to produce more oil. The map hides this group at the start (`SMAP_HIDDEN` in `StorageMapPage.jsx`), and the page gives it a separate list. A link such as `storage-map.html?site=sleipner&compare=weyburn` opens a site or a comparison, so do not change an `id` that is in use.

1. Run `node tools/check-storage-sites.js --registers`. It lists the entries that are older than 6 months, and the public registers.
2. Open each register from that list. Compare its rows with the map, and write down each site that the map does not have.
3. Open the source of each old entry. Change `status`, `stage`, `since`, `note` and `storedTonnes` where the source has new data. Write the new source and its date.
4. Set `checked` of each entry that you compared to the date of today.
5. Add the new sites. Copy an entry and change each field. A site needs its own public source, and a position from a source.
   - Write only what the source says. Write "Our sources show no ...", not that something does not exist.
   - Set `cancelled` only when a source shows that the plan stopped. A missing row is enough only in a register that lists all valid licences.
   - Do not use a source that forbids automatic access or needs a sign-in. The checker has the list of these hosts. A person can open the live permit table of Louisiana, but a program must not read it.
   - Add a line to `credits` when a new source asks for a credit.
6. Set `updated` at the top of the file to the date of today. Set the new counts and `checked` in `tools/storage-registers.json`.
7. Run the checker again, and `node --test tests/storage-map.test.js`.

The charts below the map (`SmapCharts` in `StorageMapPage.jsx`) count the same file, so they change with the data. They do not include the type `oil`. A site in construction has its planned start year in `expected`, if a current source gives one. When the site starts, write `since` and remove `expected`.

`tools/storage-registers.json` has each public list that we compared: permits, licences, project databases and reports. It also says how many rows each list had and why some rows are not on the map. The `readme` lines in the data file explain the fields. For a North Sea project that is also in `tools/north-sea-projects.json`, change both files. Use project names, not company names.

## Open data page

`open-data.html` helps a reader find public datasets for CO₂ storage models. It has our notes and the links only. The data stays with its publishers. Each dataset is a core in a tray. The length of the core shows the download size, on a log scale from 1 MB to 10 TB. A core without an end (it fades out) is a collection or a service without one size.

| File | Role |
| --- | --- |
| `open-data.html` | The page entry. It uses the React files in `assets/storage-map/`. |
| `OpenDataPage.jsx` | The component and its pure helpers. `node build.js` makes `open-data-bundle.js` from it. |
| `open-data.css` | The look of this page. It has only `odx-` classes and `.site-cores` rules. |
| `assets/co2-open-data.json` | The data. |
| `assets/open-data/rock-*.webp` | Six rock textures, one for each kind of data. |
| `tools/open-data-textures.js` | Makes the six textures again. It needs Chrome. |
| `tools/check-open-data.js` | Checks the data file. |
| `tests/open-data.test.js` | Tests the filters, the size scale, the address and the page links. |

The address keeps the choice of the reader, for example `open-data.html#need=grid,wells&use=commercial&signup=none&size=small&open=<id>`. Do not change an `id` that is in use.

On a wide screen, one dataset is open at the start. `OPEN_DATA_START` in `OpenDataPage.jsx` has its `id`. Without this `id` in the results, the first result opens.

The data file has `checked` (a date) and `entries`. Each entry has these fields. Use `null` when a value does not exist.

| Field | Content |
| --- | --- |
| `id` | Small letters, digits and `-`. Each one is different. |
| `name`, `publisher`, `place` | Texts. `place` can be `null`. |
| `kind` | The tray: `co2-site`, `synthetic`, `field`, `lab`, `regional` ("Maps and registers") or `portal` ("Collections and portals"). |
| `has` | One phrase or `null` for each of `grid`, `maps`, `wells`, `seismic`, `injection` and `lab`. One of them or more has a phrase. `maps` is for map layers and surfaces that a program can read, such as outlines, depth or thickness. |
| `size` | `text`, `bytes` and `basis` (`stated`, `sum`, `open` or `null`). `text` is the short form, such as `1.6 MB`. `open` is for a service or a collection without one size: `text` and `bytes` are `null`. |
| `formats` | A list of file formats. The page does not show it. |
| `licence` | `name`, `url`, `commercial`, `changed`, `credit` and `note`. Each answer is `yes`, `no` or `unclear`. `changed` can also be `same` (same licence). |
| `access` | `type` (`direct`, `form`, `account`, `approval` or `request`) and `note`. `type` is `null` when no source confirms it. |
| `good`, `watch` | Our two notes: the use of the data, and the risk. `watch` can be `null`. |
| `links` | `data`, `doi` and `paper`. Each link starts with `https`. The page does not show `doi`. |
| `year` | A year or `null`. The page does not show it. |
| `checked` | The date of the last check. |
| `unconfirmed` | The names of the fields that no source confirms. The label says "not confirmed" at each of these fields. With `size` in this list, the size is not used and the core has a broken end. |

To update the data:

1. Open the data page of each entry.
2. Change each field where the source has new data.
3. Add each new dataset with all the fields. Write only what the source says.
4. Set `checked` of each compared entry, and of the file, to the date of today.
5. Run `node tools/check-open-data.js`. It also finds words that our notes do not use, and notes that are too long.
6. Run `node --test tests/open-data.test.js`.

An update of the data needs no build, because the page reads the file directly.

## Update the ppm value

Do this before each release.

1. Open the NOAA file `https://gml.noaa.gov/webdata/ccgg/trends/co2/co2_annmean_mlo.txt`.
2. Take the last row of a complete year.
3. Write its year and its mean in `SITE_STORY.co2` in `story-content.js`, as `year` and `value`.
4. Run `node build.js` and `node --test tests/*.test.js`.

The ppm line is then `280 ppm in 1850. {value} ppm in {year}.` The value is a whole number. The first caption says "more than 420 ppm". A test fails if the value is not above 420. In that case, change the caption.

## Social cards

- `assets/social-card.jpg` (1200 × 630) is the card of the homepage and the CV. The picture is an AI-generated illustration (Nano Banana 3, 2026-12-09, prompt "Lantern under the dome" in `docs/art-style-and-color-book.md`). The title text is real HTML (Montserrat and Open Sans) over the picture, printed with headless Chrome at 1200 × 630, so the spelling is exact. Keep the file under about 150 KB.
- `assets/social-card-story.jpg` (1200 × 630) is the card of the story page: the first frame of the story, with the name, the line and the globe. To make it again, serve the site and open `ve-story.html` in headless Chrome at 1200 × 630. Hide the header, the skip link and the rail. Wait for the ppm line to finish. Save the frame as JPEG. Keep the file under about 150 KB.
- `assets/social-simulator.jpg` (1200 × 630) is the simulator card. It is made like the homepage card: an AI-generated illustration (Nano Banana 3, 2026-12-09, prompt "Two worlds, one waterline" in `docs/art-style-and-color-book.md`) with real HTML title text, printed with headless Chrome. The picture is cropped from the top with an offset of 70 px of the 2720 × 1530 original, and a dark gradient on the left keeps the text readable.
