# "The injection bet": game design and contracts

A small game on its own page, `injection-bet.html`. The player gets limited data about a closed block of rock. The player bets on a water injection rate and on a number of years. Then the page shows the real field and compares the bet with the volume that the rock can take.

Text rules (page and comments): short sentences, active voice, simple words, no contractions, no slang, no em-dash. Do not use "should", "could", "may", "might" or "would". Write "about", not false precision. Use "points", never money words. No company name, no real field name. The fluid is salt water. Do not mention gas, methane, CO₂ or three phases. Do not say that this is the first game of its kind.

## 1. The physics

One well injects water at a constant rate `q` into a closed block that is full of water. Both are slightly compressible. After a short start, the pressure rise at the well is

    rise(t) = q × (t / S + R)
    S = area × net × porosity × ct                                   room for each unit of pressure (m³/Pa)
    R = viscosity × ln(4 × area / (1.781 × 31.62 × rw²)) / (4π × perm × net)     resistance near the well

This is the pseudo-steady-state solution for a well in the centre of a closed circle. `limit` is the pressure rise that the rock can take before it can crack.

- **Full room** (volumetric, no time limit) = `S × limit`.
- **Longest safe time** at rate q = `S × (limit / q − R)`.
- **Highest safe rate** for T years = `limit / (T / S + R)`. In a graph of rate against years this is the limit curve.
- Constants: `ct` = 1e-4 per bar (water 4.5e-5, rock 5.5e-5), viscosity 0.6 mPa·s, well radius 0.1 m, no skin, 365.25 days in a year. Calculate in SI.
- Before `tDA = perm × t / (porosity × viscosity × ct × area) = 0.0796`, show the pressure with the infinite-acting solution `rise = q × viscosity / (4π perm net) × (ln(tD) + 0.80907)`, `tD = perm × t / (porosity × viscosity × ct × rw²)`, not below 0. The result of a bet always uses the first formula. For the median of each field, `tDA = 0.0796` comes before 1.5 years.

## 2. The game

- One game has **five fields**. The player starts with **100 points** and has **six tests** for the whole game.
- **Data.** Each field has five unknown numbers: area (km²), net thickness (m), porosity (%), permeability (mD), pressure limit (bar). Each has a range. The real value is in its range 8 times in 10.
- **Test.** One test makes one range much narrower. Each number can be tested one time in each field.
- **Bet.** The player sets the rate (m³ per day), the years (3 to 30, whole years) and the stake (10 %, 25 % or 50 % of the points).
- **Rent.** Each field has a rent in m³ per day. "The first 120 m³ of each day pay for the site." So the net volume is `(q − rent) × T`. The rent is why a long, slow bet is not always the best one.
- **Result.** If the pressure reaches the limit before the end of the chosen years, the bet is lost: the player loses the stake. If not, `share = net volume / best net volume` of the real field (over all whole years from 3 to 30) and the change is `stake × (3 × share − 1)`. So one third of the best bet returns the stake, and the best bet gives back three times the stake. A net volume below 0 counts as share 0.
- Points stay as decimals in the engine. The page shows whole numbers. Points never reach 0.

### 2.1 Fair fields

Each unknown is log-normal: `ln x = mu + sigma × z`. The game draws the real value from exactly the distribution that the player sees. The shown range is `exp(mu ± 1.2816 sigma)`. A test gives a reading `y = ln x + noise × z2`, and the range becomes the exact Bayes result: `s² = 1 / (1/sigma² + 1/noise²)`, `m = s² × (mu/sigma² + y/noise²)`. No clipping and no second draw. A test shows the coverage.

A seed makes the whole game (mulberry32). All random numbers of a game come from the seed at the start, so the order of the tests does not change a reading. `injection-bet.html?game=12345` opens the same five fields.

### 2.2 Fields

| id | Name | Medians: area, net, porosity, perm, limit | Sigmas: area, net, porosity, perm, limit |
| --- | --- | --- | --- |
| `start` | The first block | 18 km², 40 m, 20 %, 30 mD, 100 bar | .14 .30 .08 .35 .10 |
| `thin` | The thin sheet | 44 km², 12 m, 22 %, 150 mD, 80 bar | .36 .14 .08 .35 .10 |
| `tight` | The tight sand | 12 km², 60 m, 14 %, 6 mD, 140 bar | .14 .12 .08 .80 .18 |
| `box` | The small box | 5.5 km², 90 m, 24 %, 40 mD, 120 bar | .14 .12 .08 .35 .28 |
| `dark` | The unknown block | 18 km², 45 m, 18 %, 20 mD, 110 bar | .32 .26 .12 .60 .15 |

Noise of a test (area, net, porosity, perm, limit): 0.05, 0.05, 0.04, 0.15, 0.04. Rent: 30 m³ per day in each field. Each field has one sentence of story that agrees with its widest ranges.

### 2.3 When the rules are good (`tools/injection-bet-balance.js` prints this)

Results with the values of section 2.2, 2,000 games for each player, stake 25 %, start 100 chips:

| Player | Median end | Bets held |
| --- | --- | --- |
| **Wise**: buys a clue only when it raises the expected end result, then takes the bet with the best expected share | 212 | 90 % |
| **Wise without clues** | 167 | 84 % |
| **All clues** in all fields | 186 | 96 % |
| **Middle**: the bet on the curve of the median values | 82 | 48 % |
| **Timid**: a bet that is safe in 99 % of the fields | 101 | 99 % |
| **Random** bets, with all stakes | 28 | 31 % |

The rules that stay true after a change of values:

- Wise ends between 170 and 350 chips. Wise without clues and "all clues" end lower than Wise.
- Middle and Random end below 100. "The average is not a safe bet."
- Wise buys between 1 and 3 clues in a typical field. The best clue is not the same property in all fields.
- The best number of years with the median values is inside 5 to 25 years in at least four fields, and it differs between the fields.
- The coverage of each range is 80 % ± 1.5 %, before and after a clue.

## 3. Files

| File | Role |
| --- | --- |
| `injection-bet-engine.js` | Physics, fields, rules, state. No DOM. UMD, global `InjectionBet`. |
| `InjectionBetPage.jsx`, `injection-bet.css`, `injection-bet.html` | The page. Top-level names start with `ib`, `Ib` or `IB_`; classes start with `ibet-`. |
| `tests/injection-bet.test.js` | `node --test`. |
| `tools/injection-bet-balance.js` | Section 2.3. |

`build.js` gets `injection-bet-bundle.js` and a page check. `App.jsx` gets the page `injection-bet`. The page follows the pattern of `storage-map.html`: local React from `assets/storage-map/`, the shared header and footer in light colours, class `site-bet` on `<html>`. Do not add the page to the homepage, the menu or the sitemap yet. Add `<meta name="robots" content="noindex">`.

Engine contract:

```js
InjectionBet.FIELDS, KEYS                         // ['area','net','porosity','perm','limit'], display units as in the table
InjectionBet.limits(values) -> { S, R, room, pore }   // values in display units, SI out, room and pore in m³
InjectionBet.safeRate(values, years) -> m³/day
InjectionBet.safeYears(values, rate) -> years (0 when the rate is too high from the start)
InjectionBet.rise(values, rate, years) -> bar     // the display curve, with the start
InjectionBet.best(values, rent) -> { rate, years, net }
InjectionBet.create(seed) -> game
game.view()  -> { seed, index, points, testsLeft, phase: 'bet'|'result'|'end', field, ranges: {key: {low, mid, high, tested}}, history }
                                                  // never contains the real values in the phase 'bet'
game.lines(n) -> [values]                         // possible fields. Fixed standard normals for each field, so a test moves the same lines
game.test(key) ; game.bet({ rate, years, stake }) -> result ; game.next()
result = { truth, held, endYear, total, net, share, best, room, pore, change, points,
           chance,                                // share of 4,000 possible fields where this bet is safe, with the data of the player
           wise: { rate, years, chance, share } } // best expected share with the same data, and its share in the real field
```

## 4. The page

**The idea: uncertainty is blur.** The page is one section through the earth. The block of sand has soft, wide edges where the data is weak. A test makes its edge sharp. The result makes the whole picture sharp.

```
computer, all in the first screen at 1440 × 900 and at 1280 × 720
┌ header ───────────────────────────────────────────────────────────────┐
│ The injection bet     Field 2 of 5: The thin sheet      100 points · 6 tests │
│~~~~~~~~~~~~ section through the rock, full window width ~~~~~~~~~~~~~~~~│
│~~~~~~~~~~~~ well, sand block with soft edges, faults ~~~~~~~~~~~~~~~~~~~│
│ What we know                     │ Your bet                             │
│ Area       ▒▒▓▓█▓▓▒▒  20–44 km² [Test]│  graph: rate against years      │
│ Thickness  …                     │  thin lines, your rectangle, rent    │
│ …                                │  rate slider, years slider, stake    │
│                                  │  total            [ Start injection ]│
└───────────────────────────────────────────────────────────────────────┘
phone: title and score, section (about 170 px), graph with the two sliders, stake and button, data rows. No horizontal scroll from 320 px.
```

- **Section (SVG).** Full window width, no frame. Natural beds of unequal thickness with fine bedding lines and light lithology marks (dots for sand, dashes for mudstone, bricks for limestone). Two normal faults cut and move all beds and close the block. The bottom bed goes on, very pale, behind the controls, so the page has no plain background and the picture has no hard lower edge. The well goes from the surface to the sand.
  - The width of the block shows the area and its height shows the net thickness. The band of blur at the faults and at the base has the width of the range.
  - Porosity: the size of the pore dots. Permeability: how far the water colour spreads. Do not explain these in the picture.
  - Water: a clear blue that spreads from the well while the years run. Its strength is the real pressure rise divided by the limit.
- **Graph (SVG).** Years on x (0 to 30), rate on y. About 24 thin lines: the limit curves of 24 possible fields. The text says: "Each line is a field that fits the data. One of them can be close to the real one." The bet is a rectangle from the origin to (years, rate). The part below the rent line is hatched: it pays the rent. The player drags the corner of the rectangle or uses the two sliders (native range inputs). A line that cuts the rectangle gets the warning colour. A switch "Show the lines" is on at the start. When it is off, only the data helps the player.
- **Data rows.** Name, a soft band for the range on a log scale, the range in numbers, a button "Test". Each test has a real name: "Seismic survey", "Second well", "Core sample", "Well test", "Leak-off test".
- **Run.** "Start injection" plays the years in about 4 seconds: the rectangle fills from left to right, the water spreads, the year counts. If the limit comes first, the fill stops at that year and the message names it. A click or a key ends the animation. With reduced motion there is no animation.
- **Result.** The real limit curve draws itself over the lines, in dark ink. The section becomes sharp. The data rows show the real value as a mark in each range. The control column changes to:
  1. One sentence: "The rock held. You used 71 % of the best bet: +11 points." or "The pressure reached the limit in year 7 of 15: −25 points."
  2. Three bars on one scale: your total, the best bet, the full room of the block.
  3. The calculation with the real numbers: `30 km² × 40 m × 20 % = 240 million m³ of water in the rock. × 0.0001 per bar × 100 bar = 2.4 million m³ of room.` Then: "Only about 1 % of the water volume fits on top, because water and rock compress very little."
  4. Luck or judgement: "Your bet was safe in 7 of 10 possible fields. With the same data, the careful bet was 420 m³ per day for 14 years."
  5. "Next field".
- **End.** The points, the five bets in small rectangles with their curves, one sentence about the style of the player that comes from the numbers (mean chance of the bets), "Play again" and "Copy the link to these fields".
- **First visit.** Two sentences above the graph, no dialog: "Choose how fast to inject and for how long. If the pressure reaches the limit before the last year, you lose your stake."
- **Below the game:** "How the game calculates" (section 1 in simple words, with the two formulas) and "What is simple here".

What is simple here: The fields are made up. The block is closed on all sides; most real rock leaks some pressure to its surroundings and takes more. One well in the centre, one constant rate, the same rock everywhere. The pressure limit is one number; a real limit needs tests and a study of the rock stress. The five numbers do not depend on each other; in real rock, porosity and permeability often go together. Points are only points. Use it to get a feeling for uncertainty, not to design a well.

### 4.1 Look

Light, quiet, exact. No cards, no filled panels, no large dark area, no cartoon colours, no emoji, no all-caps labels, no small label above a heading. Space and alignment make the structure. Do not copy the look of the homepage, the story page or the atlas.

| Token | Value | Use |
| --- | --- | --- |
| ground | `#edf0ea` | page |
| ink | `#22323a` | text, real curve |
| ink soft | `#55656b` | second text |
| sand | `#dfc08a` | block |
| mudstone | `#9aa7a6` | seal |
| marl | `#c3cbb6` | bed |
| limestone | `#e2e0cf` | bed |
| red bed | `#c79a80` | thin bed |
| water | `#2c6a94` | bet, water, main button |
| limit | `#a9432c` | lines that cut the bet, lost bet |

Type: Alegreya Sans (400, 500, 700) for all, Alegreya 500 for the title only, from Google Fonts without blocking. Tabular lining figures for all numbers. Text 16 px or more, labels 14 px or more.

Quality: text contrast 4.5 or more, 44 px targets on touch screens, visible focus, `aria-live="polite"` for the message, a text for each picture, no work when nothing changes, no console errors, no canvas and no WebGL. SVG blur filters are only on a few small elements, or use gradients.

## 5. Changes that Sa'eed approved on 2026-12-31 (they win over the sections above)

1. **Clues cost chips.** There is no fixed number of tests. The score unit is "chips" on the whole page (also in the engine: `chips`, not `points`). "Chips are only a score" is in the text below the game; no money words.
   - The price of a clue is a percentage of the chips at the start of the field, as a whole number of at least 1: seismic survey 6 %, second well 5 %, well test 4 %, core sample 3 %, leak-off test 3 % (start values, tune them). So a clue stays a real decision when the player has many chips.
   - The button shows the price: "Well test, 4 chips". Prices are paid at once. The stake is a percentage of the chips that are left. `game.view()` has `prices: {key: chips}`.
   - The player starts each field with almost nothing: wide ranges. The tension is when to stop and bet.
   - Balance: Wise buys a clue only when it raises the expected end result. The targets of 2.3 stay. Also: "buy all clues in all fields" ends lower than Wise, and Wise buys between 1 and 3 clues in a typical field.
2. **The player watches the bet.** The block fills at the chosen rate while the pressure climbs to a visible limit (a slim pressure gauge at the well, part of the section). At the limit, fine cracks go from the well into the rock and the injection stops. No explosion, no red flash. After a held bet, the empty part of the room stays visible: this is the wasted space.
3. **The odds against 100 fields.** The result shows 100 small marks, one for each of 100 possible fields that fit the same clues: held or cracked for this bet (shape and colour, not colour alone). Sentence: "Your bet held in 72 of 100 fields that fit your clues." plus a short verdict from two facts, good or bad odds and held or cracked: for example "Good bet, bad luck." or "Lucky: most of these fields crack." The number in the sentence is the count of these 100 marks. The 24 lines of the graph are the first 24 of the 100. `result.fields = [{ held }]`.
4. **Fields of the day.** The page opens with the five fields of the day, the same for all visitors, without a server: the seed comes from the UTC date (`InjectionBet.dailySeed(date)`). `?game=` still wins. At the end: "Copy my result" (date, chips, five small marks and the link) and "Play new fields" (a random seed). The page keeps the first result of the day in `localStorage` (key `injection-bet-v1`), and works without storage.

One field takes less than one minute. The game stays quick and about guesses.

## 6. Changes after the audit of 2027-01-02 (they win over all sections above)

Sa'eed asked for an audit of the whole game and for the fix of each root cause.

### 6.1 Physics

The limit curve, the safe time, the result and the gauge use the same function of time. Before `tDA = 0.0796` this is the infinite-acting formula. After it, this is `t / S + R`. `safeRate` and `safeYears` are exact inverses of `rise`. The tank formula alone gave rock with a low permeability too little time.

### 6.2 Score

- All chips are whole numbers. The player always keeps the last 5 chips (`KEPT_CHIPS`). A clue that leaves fewer than 5 chips is refused (`view().canBuy`).
- Stakes: 20 %, 50 % or 80 % (`STAKES`). Change for a held bet: `stake × (2.5 × share − 1)` (`PAYOUT`). So 40 % of the best bet gives back the stake.
- Reason: with the old stakes (10, 25, 50 %) and the old payout of 3, the largest stake was always the best one. Now the best stake depends on the clues.
- Prices as a percentage of the chips at the start of the field: seismic survey 10, second well 10, core sample 5, well test 8, leak-off test 8. With the old prices, a purchase of almost all clues was the best plan.

Results of the balance tool, 2,000 games for each player, start 100 chips:

| Player | Median end | Bets held |
| --- | --- | --- |
| Wise: the clues and the stake with the best mean growth | 308 | 90 % |
| Wise, but always stake 20 % | 81 | 90 % |
| Without clues, best stake | 144 | 83 % |
| Without clues, always stake 80 % | 92 | 83 % |
| All clues in all fields | 147 | 95 % |
| Middle | 32 | 49 % |
| Timid | 62 | 99 % |
| Random | 5 | 31 % |

The rules that stay true: Wise ends clearly above "without clues" and "all clues". Middle, Timid and Random end below 100. Wise buys 1 to 3 clues, and not the same ones in each field.

### 6.3 Engine contract

- `careful(lines, rent)` finds the exact best bet with an upper bound for each bin of rates. It sorts only the bins that can win. A test compares it with a full sort.
- `bet()` does not calculate the careful bet. `game.wise()` does this, and only in the phase `result`.
- `view()` also has `canBuy` and `stakes`. The result has `staked` and no `wise`.

### 6.4 Page

- The rock has static paths. A clue only moves them. Water, gauge and the fill of the rectangle are boxes that change only transform and opacity, so the browser runs the animation without a new drawing.
- Storage key `injection-bet-v2`: the rules version, the seed, the list of actions of the open game, and the first result of the day. A refresh plays the actions again. Increase `IB_RULES` after each change of the rules or of the fields.
- Only the first try of the day goes into the copied result.
- In the run, only Escape, Enter, the space bar or a click ends the animation.
- The shown calculation uses three digits, so the numbers multiply out.
