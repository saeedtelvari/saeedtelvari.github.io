# Art style and color book

Use this file to make new images for the site. It lists the colors, the drawing rules, a prompt kit for AI image tools and the places where an AI image fits.

Sources: `colors_and_type.css` (lines 1–76 and 1842+), `hackathon.css`, `story.css`, `simulator-workbench.css` and the hero code in `SubsurfaceHero.jsx`.

## 1. The three looks

| Look | Pages | Mood |
| --- | --- | --- |
| **North Sea night** (dark navy) | Homepage, CV, simulator (default palette), GeoHackathon | A calm moonlit night over the sea. Technical, quiet, precise. |
| **Textbook cutaway** (light, flat) | `ve-story.html` | A printed geology textbook. Flat color, serif type, no gradients. |
| **Geothermal heat** (dark navy + orange) | `geohackathon.html` | The same navy night. Warm orange shows heat. Cool blue shows cold. |

The dark navy look is the main brand. Make new images for it first.

## 2. Color book

### 2.1 North Sea night (main palette)

| Role | Hex | Use |
| --- | --- | --- |
| Page background | `#0f1722` | Body, loader floor |
| Sky top | `#070d1a` | Top of the hero, deepest dark |
| Sky mid | `#111e32` → `#1a2a43` | Sky gradient, cloud deck |
| Surface | `#16212f` | Cards, sheets |
| Surface 2 / 3 | `#1c2a3b` / `#223349` | Raised panels |
| Rule (lines) | `#26354a` / `#34475f` | Borders, dividers |
| Ink (text) | `#e8edf2` | Main text |
| Ink muted | `#9fb0c0` | Second text |
| Ink faint | `#8396a9` | Labels |
| **Accent (amber)** | `#e8a15a` | The one accent: buttons, links, focus |
| Accent ink | `#1e1206` | Text on amber |

Scene colors (hero):

| Role | Hex |
| --- | --- |
| Moon | `#c9d8ea` (glow `rgba(201,216,234,.3)`) |
| Stars | `#c7dbed`, `#dbe8f4` |
| Rain | `#abc9df` |
| Sea, horizon | `#2b4263` |
| Sea, middle | `#12223b` |
| Sea, near | `#040a15` |
| Water band | `#15344f` → `#0e263c` → `#0a1a2c` |
| Seabed sand | `#6b6150` |
| Fog | `rgba(122,142,167,.6)` |
| Name gradient | `#f4f7fa` → `#bacbdc` |

Rock section (hero):

| Layer | Hex |
| --- | --- |
| Overburden | `#1c1726` |
| Caprock (plum seal) | `#2b2336` |
| Aquifer (navy) | `#0f3460` |
| Underburden (slate) | `#2c3238` |

Data colors (use only for data, never for decoration):

| Meaning | Hex | Glow |
| --- | --- | --- |
| Free CO₂ | `#1a8e8f` | `#0dfca2` / `#64ffda` |
| Residual CO₂ | `#125672` | `#20c997` |
| Leaked CO₂ | `#a8541c` | `#ffb547` (amber) |
| Dissolved | `#32a0c5` | `#79e0ff` |
| Structural | `#426bce` | `#6a99ff` |
| Danger / warning | `#ff8b80` / `#f2c66d` | |

### 2.2 Textbook cutaway (story page)

| Role | Hex |
| --- | --- |
| Sky / ground | `#c9d6dc` |
| Sea | `#2f5866` |
| Land | `#c9b26b` |
| Sand | `#d8a657` |
| Shale | `#8c7f70` |
| Chalk | `#ece6d6` |
| CO₂ (blue) | `#3b6cf0` |
| Methane (red) | `#c8463d` |
| Ink | `#1f2a30` |
| Cream | `#f3efe4` |
| Older rock | `#7d6b5d` |
| Footer brown | `#66564a` |

Type: Literata (serif).

### 2.3 Geothermal heat (hackathon page)

Heat `#f0884a` (deep `#e2763a`), cool `#4aa8e8`, ok `#64ffda`, bad `#ff8b6b`, warn `#f2c66d`, grey `#8796aa`, panel `rgba(22,33,47,.78)`.

### 2.4 Type

| Use | Font |
| --- | --- |
| Headings, name | Montserrat 600/700 |
| Body, UI | Open Sans |
| Numbers, labels, axes | JetBrains Mono |
| Story page only | Literata |

### 2.5 Logo

`assets/logo-minimalist.png`: a monogram "ST" made of two flowing ribbons (slate blue `#4f6a8f` and charcoal `#3c3c3c`) with one water drop. Flat vector, white outline gaps. Do not redraw it with AI.

## 3. Art style rules

These rules come from the hero. The README calls them "one art style".

1. **One navy palette.** Every dark image stays inside the navy range above. Amber is the only warm color. Teal and green are for CO₂ only.
2. **Crisp made things, soft nature.** Platforms, ships, turbines and pipes have clean edges. Sea, cloud, fog and rock are soft.
3. **Three line weights.** Thin (about 1 px), medium (about 2 px), heavy (about 3 px). No other weights.
4. **Light on water is short horizontal dashes.** Do not draw smooth reflection streaks.
5. **Moonlight comes from the upper right.** Rim light on the right side of objects.
6. **Always night.** Never a day sky on a dark page.
7. **Calm, slow, low contrast.** No drama, no lens flare, no sparks, no rainbow.
8. **Flat tone bands.** The sea uses flat bands and short ripple arcs, not photographic water.
9. **No text in images.** The site draws all labels in HTML.
10. **No company names, no logos, no people.**

Textbook look (story page only): flat fills, no gradients, no glow, thin dark outline `#1f2a30`, cream paper tone.

Rock textures: photographic close-ups, graded to about 55 % chroma, warmer and darker (see `docs/geology-textures.md`).

## 4. Prompt kit

Put this **style block** at the start of every prompt. Then add the subject.

> Style: flat illustrated night scene, restrained and calm, crisp hard-edged man-made shapes, soft natural forms, three line weights only. Palette limited to deep navy (#070d1a, #0f1722, #16212f, #2b4263), slate blue-grey (#9fb0c0), moon white (#c9d8ea) and one warm amber accent (#e8a15a). Moonlight from the upper right. Light on water as short horizontal white dashes. Low contrast, no glow bloom, no lens flare, no rainbow colors. No text, no letters, no numbers, no logos, no people, no watermark.

Subject prompts:

| Image | Subject text |
| --- | --- |
| Loading backdrop | "A wide empty night sea under a dark sky, flat horizon at 45 % height, a faint moon at the upper right, nothing else. Very dark and quiet." |
| Section backdrop | "Dark abstract sediment layers in cross-section, thin horizontal bands of navy, plum and slate, very low contrast, seamless horizontally." |
| Contact backdrop | "A distant offshore platform on the horizon at night, tiny, with a few small red and white lights. Large empty sky." |
| Geothermal backdrop | "Deep earth in cross-section fading from navy to a warm orange glow at the bottom, thin rock strata, calm." |
| Social card base | "Wide dark night sea and sky with empty space on the left for a title." |
| Texture | "Seamless tileable texture of [material], orthographic, flat even light, fine detail, no large features." |

**Negative list** (add if the tool has a negative field): text, watermark, logo, person, face, hand, ship name, brand, neon, lens flare, bloom, HDR, saturated colors, cartoon, 3D render, stock photo look.

**Check each result:**
- Does it stay inside the navy palette? Sample five pixels in an editor.
- Does it hold up when the page puts text over it? Check contrast of `#e8edf2` text (aim for 4.5 : 1).
- Is the file small? Use the budgets in section 5.

## 5. Where AI images fit

### Good fit

| Place | File or code | Why it fits | Budget |
| --- | --- | --- | --- |
| **Loading screen** | `#app-loader` in `index.html` | Today it is a flat gradient with a 2 px amber bar. A dark sea and sky backdrop with the horizon at `max(42vh, 480px)` makes the first paint feel finished. It fades out into the live hero. | Under 25 KB WebP, or a tiny blurred version scaled up. It blocks the first paint, so keep it very small. |
| **Social cards** | `assets/social-card*.jpg` | Today they are screenshots. An AI night-sea base gives clean space for the title. | 1200 × 630, under 150 KB |
| **Section backdrops** | `GeologicalDescent.jsx` (SVG patterns) | The rock below the hero already uses AI textures. Extra strata, a sediment-grain overlay or a soft vignette add depth behind the sheets. | 640 px tile, under 100 KB |
| **Contact section** | `HomeSections.jsx` | A quiet far-platform night scene behind the contact sheet closes the page and links back to the hero. | 1600 px wide, under 80 KB |
| **Hackathon hero** | `hackathon.css` | A deep-earth glow from navy to orange suits the heat theme. | 1600 px wide, under 80 KB |
| **404 page** | New file | The site has none. A lost-at-sea scene is a good use. | Under 60 KB |
| **Story page paper grain** | `story.css` | A very light cream paper grain gives the textbook look. Flat vector art does not suit AI, but grain does. | 512 px tile, under 40 KB |
| **Print / CV header** | `CVPage.jsx` | Only on screen. Not in print. | Under 40 KB |

### Poor fit (keep as they are)

| Place | Why |
| --- | --- |
| Charts, maps, plume figures, 4D survey image | They show data. A generated image would look like a result that does not exist. |
| Simulator and story diagrams | They come from the model. The model is the proof. |
| Project card screenshots (`project-simulator.webp`, `project-geohackathon.webp`) | Real screenshots build trust. |
| The logo and favicon | Hand-made vector. AI cannot hold the exact shape. |
| Hero sea, sky, platform | Already drawn in code. They move, so a still image would break the effect. |

## 6. Rules for AI images on this site

1. **Make them atmosphere, not evidence.** Never place an AI image where a visitor might read it as data or as a photo of a real site.
2. **Grade every image.** After generation, pull it into the palette: lower chroma, shift hue toward navy, darken. Do this the same way as the geology textures.
3. **Convert to WebP.** Use width/height attributes so the page does not jump. Load below-the-fold images lazily.
4. **Keep a text fallback.** Every backdrop needs a flat CSS color under it (`#0f1722`) for slow networks.
5. **Respect reduced motion and data saver.** Backdrops are still, so no change is needed. Skip large images if the browser asks to save data.
6. **Record the prompt.** Add a row to `docs/geology-textures.md` or to a new table here, with the date, the tool and the prompt. Then the next image matches.
7. **Check the tool's license.** Confirm that the terms allow use on a public site.
8. **Say so where it matters.** If an AI image appears near scientific content, add a short caption such as "Illustration, AI-generated".

## 7. Image log

Record each AI image here: the date, the tool, the file and the prompt. The next image then matches.

| Date | Tool | File | Prompt |
| --- | --- | --- | --- |
| 2026-12-09 | Nano Banana 3, 4:3 | `assets/story-plate.webp` (end panel of the story page) | **Survey plate.** A vintage 19th-century geological survey lithograph on cream paper (#f3efe4): a cross-section of the North Sea basin drawn in fine ink hatching and cross-hatching in sepia and slate, with soft hand-tinted watercolor washes in ochre (#d8a657) and teal-slate (#2f5866), and one cobalt blue accent (#3b6cf0) for a CO2 plume trapped under a dome. A plain ruled border. Paper grain and slight foxing, museum-archive feel. Flat, matte, no glow. No lettering at all. |
| 2026-12-09 | Nano Banana 3, 4:3 | **Not used.** Tried as a banner of the agent section, then removed: too cliché. Do not repeat the constellation idea. | **Constellation agent.** A night sky where stars are joined into a constellation shaped like a flowchart, in a ring around one bright central node. Most nodes are cool blue-white, a few are warm amber. Below the constellation, a thin horizon with the silhouette of a small geothermal plant and soft steam. The constellation reflects faintly in still water. |
| 2026-12-09 | Nano Banana 3, 1:1 sheet of nine, then nine variations of concept 05 | `assets/logo-s.svg` (nav logo), `favicon.ico`, `assets/favicon-32.png`, `assets/apple-touch-icon.png` | **Logo.** A story-only prompt (who Sa'eed is, reservoir simulation, and the one goal of making simulation fast), with no design directions, asked for nine logos. Concept 05, an S of rock layers with streaks of speed, was chosen. A second run made nine variations of it, and variation 1 was traced to SVG (flat colours, 14 shapes). |
| 2026-12-09 | Nano Banana 3, 16:9 | `assets/social-simulator.jpg` (with HTML title text) | **Two worlds, one waterline.** A split-level scene cut by a razor-straight waterline at 40 % height. Above: a vast moonlit North Sea night, a half moon at the upper right, a lone offshore platform with a few amber windows, a CO2 carrier ship alongside with small deck lights, tiny red beacons. Below the waterline: a deep glass-blue water column with drifting marine snow like slow stars and a few fish silhouettes. The platform's steel legs descend through the water, and a thin glowing teal pipe continues into the seabed, down through layered rock, to a hidden glowing pool of CO2. Short horizontal moon dashes sit on the mirror line of the surface. |
| 2026-12-09 | Nano Banana 3, 16:9 | `assets/social-card.jpg` (with HTML title text) | **Lantern under the dome.** A dramatic cutaway of the Earth beneath a dark sea, like a diorama sliced with a knife. A massive dome of dark plum caprock arches over a porous sandstone reservoir. Under the dome a luminous teal CO2 plume gathers like a captured lantern, its light spilling into the grains and rim-lighting the strata above. One hair-thin glowing well descends from the sea surface through the layers into the glow. Far above, a tiny moonlit offshore platform on the horizon. The left third stays dark and empty for a title. |
| 2026-12-08 | Gemini | `assets/backdrop-hackathon.webp`, `assets/backdrop-strata.webp`, `assets/404-night.webp` | Section 4 of this file. The two curved lines of the hackathon image were removed in the web copy. |
