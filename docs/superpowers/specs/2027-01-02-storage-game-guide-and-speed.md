# "Run the storage site", second version: guide, solver and picture

This document adds to `2026-12-31-storage-game-design.md`. Where the two differ, this one wins.

The request of Sa'eed (2027-01-02): audit the game and make it better, with a guide that tells the player how to play and what the rules are. Correct root causes. Do not use workarounds. Caches, timeouts, limits and caps are a crutch until the code is fast. On hot paths, compute the hardware limit, work until the code is near it, and keep only measured gains.

## 1. Audit

Computer: Ryzen 7 5700X (one core is about 4.6 GHz), RTX 5060.

| Part | Now | Root cause |
| --- | --- | --- |
| One game (25 years and the wait) | 650 to 1160 ms on one core | The pressure solve takes 80 to 88 %. It needs about 1.8 ms for 3840 cells, or 470 ns for each cell. CG with a Jacobi preconditioner needs a number of iterations that grows with the grid. |
| Cells of 250 m | The well pressure is 10 to 19 % high at 150 mD | The grid is coarse, because the solver is slow. |
| Plume shape | A well in even rock gives a rounded diamond | The five-point stencil flows more easily along the grid axes. Uneven rock hides the fault of the scheme. |
| One picture | 0.13 to 0.27 ms on this graphics card, so about 10 to 20 ms on a weak phone | Each frame computes the sheet, the relief, the contour lines and the layers again. They do not change. |
| Picture size | A cap of 1.3 million pixels and a ratio of 2 | The frame is too expensive for the real size of the screen. |
| Change of site | A task of 165 to 190 ms (4× slower processor) | The mesh work runs on the main thread. |
| Start button | A hold of 400 ms after each change of label | Start and Pause share one place, so a double tap does both. |
| Stored years | Full copies of all arrays for each year | It was simple. At 16 times more cells it would need more than 100 MB. |
| New player | No aim, no rules, no meaning of the gauges before the first tap | There is no guide. |

## 2. Solver

New file `storage-game-solver.js`, used only by the game. `ve2d-model.js` goes back to the version on `main`, so the simulator and the story do not change.

### 2.1 Numerics

- **Same equations** as the VE simulator: two fluids (CO₂ and salt water), sharp interface, `s = phi [(1 - Swr) h + Sgr (hMax - h)]`, compressible pressure equation, convective dissolution, fault multipliers.
- **Nine-point flux.** On square cells each cell has links to 8 neighbours. In even rock the weight is 2/3 for a face link and 1/6 for a diagonal link. This is the isotropic Laplacian: the first error term has no direction. A face link on a boundary row has 5/6. Diagonal links use the permeability at their midpoint and the fault multiplier when they cross a fault. The CO₂ flux of each link uses the same hybrid upwind rule as `ve2d-model.js`.
- **Near-well term.** The equivalent radius of a nine-point stencil is not 0.198 × the cell. Compute it from the discrete Green's function and say the value.
- **Cells of 62.5 m** (320 × 192 = 61,440 cells) are the goal. A convergence study decides: 250, 125 and 62.5 m, and 31.25 m as the reference.
- **Pressure:** conjugate gradients with one symmetric multigrid V-cycle as the preconditioner. 320 × 192 halves six times to 5 × 3, and a direct solve ends it. The number of iterations must not grow with the grid.
- **Transport:** explicit, on the cells that hold CO₂ and their neighbours only.

### 2.2 The limit of the hardware

One worker has one core. GitHub Pages sends no COOP and COEP headers, so there is no shared memory and no threads. WebAssembly has SIMD of 128 bits.

- Arithmetic: two additions and two multiplications of 128 bits in each cycle. This is 16 operations of 32 bits or 8 of 64 bits: 74 and 37 GFLOP/s at 4.6 GHz.
- One V-cycle plus one outer step is about 7 passes over the grid × 1.33 × 18 operations: about 10 MFLOP for 61,440 cells. At half of the peak this is 0.3 ms.
- Memory: about 10 MB for each iteration. The L3 cache gives about 60 GB/s or more to one core: 0.17 ms.
- 4 iterations with a warm start: **about 1 to 1.5 ms for one pressure solve at 62.5 m**. The present code needs 1.8 ms for 16 times fewer cells.
- Transport: about 120 operations for each active cell. At 4 operations for each cycle this is 30 cycles, or 6.5 ns. 10,000 active cells need **about 0.07 ms for one step**.

**Goal:** one month in 2.5 ms or less on this computer, 62.5 m cells, and one full game in 1 s or less. A phone with a core that is 4 times slower then needs 10 ms for one month. The fastest play speed asks for a month each 28 ms.

There is no WebAssembly compiler on this computer, and we do not download one. Write the kernels in a small assembler in JavaScript that makes the module in the worker at start. First write each kernel in plain JavaScript. It is the reference in the tests and the fallback for a browser without SIMD. Keep a WebAssembly kernel only when it is measurably faster.

### 2.3 Stored years

The worker keeps the years. One stored year has the pressure and only the cells that hold or held CO₂. The page keeps no frames: when the player moves the year line, the worker sends that year. Goal: 15 MB or less for a full game.

### 2.4 Tests that must pass

- Even rock, one well, 25 years: the radius of the plume at 0° and 45° differs by 2 % or less. (Measure the present scheme too.)
- The result at 62.5 m agrees with `VE2D.run` on a fine grid for one well, apart from the effect of the grid.
- Mass balance to 1e-12. The well pressure agrees with a fine radial solution within 3 % at 33 and 150 mD.
- The same actions give the same bits, also after a rewind.

## 3. Picture

- **Static and moving parts are separate.** A static pass draws the sheet, the relief, the contours, the layers and the edges, with antialiasing, when the camera, the size or the site changes. It also stores the place on the reservoir for each pixel. The frame pass reads these and adds only the CO₂, the trail, the pressure lines, the wells and the state of the faults.
- **Full resolution** of the screen. No cap on the pixels and no lower ratio.
- **Limit.** A weak phone has about 0.25 TFLOP/s, 77 times less than this card. At 120 Hz, 6 ms are free for the frame. So the frame pass must need 0.08 ms or less here at 1.0 million pixels. The static pass runs in each frame of a camera move at 60 Hz, so it must need 0.18 ms or less here.
- **Memory** on a phone screen: 30 MB or less. The multisample buffer lives only for the static pass.
- **Mesh work in the worker.** The worker makes the vertex arrays and transfers them. The main thread only uploads. No task of more than 50 ms on a 4× slower processor at a change of site.
- The look does not change.

## 4. Guide

The guide looks like the printed explanation of a geological map sheet. It has two parts. Nothing lies over the picture.

### 4.1 Learn by playing

At the first visit, the side column asks: **"You run a CO₂ storage site. Put the CO₂ deep under the sea floor and keep it there."** with the buttons **"Show me how to play"** and **"Play without help"**. A tap on the block also starts a free game. The button "How to play" next to the title is always there.

The guided game runs on the dome site with the real rules. One step is visible at a time, with "Step 2 of 7" and a way out. A step ends when the player does the action or when the game reaches the state. It never ends by a timer.

1. **Read the rock.** You look at the top of the storage rock. We lifted the seal off. Light ground is high, dark ground is deep. CO₂ is lighter than salt water, so it goes to high ground. Action: tap the light top of the dome. A ring marks the place.
2. **Choose the place.** The word next to the well tells how easily fluid moves there. Drag the well if you want another place. Action: Next.
3. **Set the rate.** The line "At this pace" tells how much you will store. It must be 20 Mt or more. Action: move the slider to 1.5 Mt per year.
4. **Start, and watch the gauge.** It shows the pressure at the well. At the limit the well closes itself for 12 months. Action: Start.
5. **Read the picture.** Blue is CO₂. Orange lines are pressure. Action: Pause. Then: you can change a rate, drill a well, or move the year line back. Action: Play.
6. **Reach the target.** When 20 Mt are in the rock, you can stop, or go on for more. Action: stop, or the last year comes.
7. **Wait.** The wells are closed. Now the CO₂ moves by itself for 300 years. It must not cross the dashed line.

The result then explains the three marks and names the next goal.

### 4.2 How to play

A section directly below the game. The button next to the title moves there, and the game pauses. Each loss has a link to its rule.

- **Your job** in two sentences.
- **One game in four steps:** drill, set the rate, watch, wait. Four small drawings.
- **What ends the game.** One row for each cause, with a drawing, the exact rule, and how to avoid it: the fault slips, CO₂ reaches the fault, CO₂ reaches an old well, CO₂ crosses the licence line, the time runs out.
- **What closes a well.** The pressure limit, the 12 months, the lost mark.
- **The three marks.**
- **The gauges.** One drawing of a gauge with its parts: fill, warning, limit.
- **Good habits.** Short rules that are true in the model: wells far apart share less pressure; lower the rate before the warning; slow wells for a long time store more than one fast well; the pressure reaches a fault before the CO₂; put the relief well far away and deep.
- **Controls.** Mouse, touch and keyboard.
- **A hint for each site,** closed until the player opens it.

All numbers in the guide come from the engine. No number is typed into the page.

## 5. Result

### 5.1 Solver

All times are on one core of the Ryzen 7 5700X, with no other load. The old solver has 3,840 cells and the new one 61,440.

| Part | Old | New | Goal |
| --- | --- | --- | --- |
| Cells | 250 m | 62.5 m | 62.5 m |
| Median month with its picture data | 1.3 to 2.1 ms | 1.7 to 2.0 ms | 2.5 ms |
| One full game | 0.62 to 1.12 s | 0.93 to 1.22 s | 1 s |
| Iterations for one pressure solve in a game | grows with the grid | 1.1 to 1.4 | does not grow |
| Radius of a plume at 45° against 0° | −12 % | −0.7 % | 2 % |
| Well pressure against the radial solution | 10 to 19 % high at 150 mD | within 3 % at 33 and 150 mD | 3 % |
| Stored years of a game | a full copy of all arrays for each year | 5 to 10 MB for all years | 15 MB |

- The stencil has an equivalent well radius of 0.162079 × the cell. A five-point stencil has 0.198506.
- Near a well only CO₂ flows, and buoyancy moves it. The near-well term uses `h² = he² + C ln(re/r)`. It has no fitted number.
- The pressure kernels need 1.2 to 2.5 times their arithmetic limit. The two kernels of the CO₂ flow need 3 to 4 times their limit, because the runs of active cells are short and the kernels divide.
- Not reached: three sites need a little more than 1 s, and a site opens in 130 to 210 ms. The depth field of `ve2d-model.js` takes 28 ms of this, and we do not change that file.

### 5.2 Picture

The values are for 1.01 million pixels on the RTX 5060.

| Part | Old | New | Goal |
| --- | --- | --- | --- |
| Graphics card, one frame | 0.20 to 0.24 ms | 0.045 ms | 0.08 ms |
| Graphics card, static pass with a frame | 0.22 ms | 0.148 ms | 0.18 ms |
| Processor, one frame | 0.11 to 0.13 ms | 0.008 to 0.016 ms | 0.05 ms |
| Memory of the card on a phone | 23.9 MB at 780 × 578 | 18.1 MB at 1170 × 867 | 30 MB |

The largest gain came from the floor mesh. The old mesh had triangles of about 3 pixels, so the card shaded each pixel many times.

At 2.58 million pixels (a large screen with a ratio of 2) one frame takes 0.45 ms, and 0.35 ms of this is the copy of the stored picture. The copy moves 21 MB, so it runs at about 60 GB/s. This is the memory speed of the card at a low load. The shaders of the frame take 0.10 ms.

Each frame first clears the screen buffer (about 0.002 ms at 1.01 million pixels). Chrome owes this clear after each shown frame and does it at the next draw, but not at a copy. Without it, the block disappeared when nothing was drawn before the copy.

### 5.3 Page

The values are for a processor that is 4 times slower.

- The running game keeps the full rate of the screen. It has no task of more than 50 ms.
- The page computed the tops of the domes and the background lines again and again. Now it computes each height one time. The first render went from 159 to 77 ms, and the answer to a new site from 124 to 44 ms.
- The largest task that remains is `bundle.js` with 260 to 280 ms. It is the code of the home page. The game needs only its header and footer. A small shared bundle would remove this task.

### 5.4 Changes to the sites

- The dome has 100 mD and a target of 24 Mt. With 20 Mt, 29 % of random games reached the target.
- The box has 180 mD, because the relief well now has a lower pressure limit.
- The slope has another roof pattern, and its third mark is 24 Mt or more. With the old mark, 3.2 % of random games won all three marks.
- The fault multiplier applies to a length of 250 m. Without this rule, smaller cells made the fault more open.

### 5.5 Rules that the reviews changed

Two reviewers looked at the joined game: one checked the physics with separate code, and one played as a beginner.

- **A well closes after the pressure step that reaches its limit.** Before, the engine looked one time in each month.
- **The third closing ends the game.** Wells that close in the same month count as one closing. Before, a player who set each well to its maximum again and again won the dome with 81 Mt and 24 closings. Now this player loses in year 2, after two warnings.
- **The relief well has a lower pressure limit:** half of the water pressure at its depth. Before, its pressure went below a vacuum. The limit is a term on the diagonal of the pressure matrix, so the solver finds the rate that the rock gives.
- **The words "Easy rock", "Average rock" and "Slow rock"** use permeability × thickness. The thickness has more effect on the gauge than the permeability.
- **The guide** keeps a step open while a well stands in a bad place or has a high rate. So after a loss it starts with the thing that the player must change. In an earlier year it says how to go back.
- **The advice after a loss** comes from what the player did in that game.
