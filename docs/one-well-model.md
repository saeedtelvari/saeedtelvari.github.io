# One well. A hundred futures.

The homepage uses a JavaScript implementation of the sharp-interface three-phase VE formulation in Telvari, Ramachandran, Wang and Doster, [A Vertical Equilibrium Model for CO₂ Migration in Depleted Gas Fields](https://doi.org/10.31223/X5P49D), §2 and Appendix A. The synthetic field, faults, uncertainty distributions, operating limit and sensor are specific to this example. They do not represent Hugin Formation East or a prediction for a storage site.

## From equations to code

| Paper | Implementation in `three-phase-ve.js` |
|---|---|
| Eqs. 18, 22 and Appendix A | The 60 °C Fourier coefficients in Table A.3 give separate gas densities and viscosities. A lookup table at 0.05 bar spacing supplies properties and pressure derivatives. The coordinate for pressure is bar and the coefficients use the corresponding frequency conversion. Brine is incompressible at 1,000 kg/m³ and 1 mPa s. |
| Eqs. 23–26 | The cell state is bottom CO₂ pressure and CO₂ and methane heights. Brine height is total thickness minus both gas heights. With depth positive downwards, bottom brine pressure is Pc + (ρb − ρc) g hb and methane pressure is Pc − (ρc − ρm) g (H − hm). Face gradients subtract the face-average density times gravity times the bottom depth difference. |
| Eqs. 27–32 | Flux is phase-potential upwind. A phase's integrated mobility is its thickness divided by its own viscosity, with unit endpoint relative permeability. Horizontal permeability is harmonically averaged across a face. The same face contribution enters its two adjacent cells with opposite signs. |
| Eqs. 33–35 | `gas` integrates density through each gas layer to second order, starting at its lower interface. The three residuals balance mass accumulation, outward flux and injected mass. A fully implicit finite-volume step uses a hand-assembled block Jacobian, Newton iteration and a block ILU(0) preconditioned BiCGSTAB linear solve. Failed steps roll back and retry with a smaller time step. |
| Sources and boundaries | One injector targets 1 Mt/yr for 30 years, followed by 70 years of migration. A 230 bar limit on injector-cell CO₂ pressure can reduce delivery. This is a synthetic control, not a wellbore or fracture-pressure calculation. Lateral boundaries have prescribed exterior brine head with no incoming gas. The top and base are closed. |

The model excludes molecular mixing, dissolution, residual saturation and capillary fringe effects. Methane moves with its own potential, mobility and mass balance. The separate saline-aquifer teaching simulator and its tracer formulation are unchanged.

## What varies

The field is 32 km by 20 km with 128 × 80 cells at 250 m spacing, each 60 m thick. Inclined folds, local relief and nine curving normal-fault traces define the common top. Fault displacements taper towards their tips. The thickness available for flow across a fault decreases with throw. One sampled transmissibility multiplier applies to all intersected faces in a realization. There is no vertical leakage along faults.

A deterministic Latin hypercube samples initial gas-cap thickness (5–35 m), which of two closures initially hold methane, fault multiplier (log scale, 0.0001–1), reference brine pressure at 1,500 m (115–175 bar), porosity (14–28%) and permeability median (log scale, 75–750 mD). Each seed also controls the orientation and continuity of a spatially correlated permeability field. Cell values are limited to 10–4,000 mD. The initial contact in each selected closure is a horizontal plane below the local crest.

## Reading the display

At each saved time, the surface counts the fraction of the displayed runs above 0.10 m of each gas in each cell. The turquoise to blue scale encodes CO₂, with contours at 10%, 50% and 90%. The lilac to purple scale encodes methane, with contours at 10% and 50%. Methane is drawn on top where both occur. Each layer can be viewed separately. These are marginal frequencies. A shared footprint can include both gases in separate layers. The CO₂ sensor at year 50 uses the original binary decisions, even when the methane layer is visible. Filtered frequencies use the number of surviving runs as denominator. Area difference is the area of the symmetric difference of two thresholded CO₂ footprints.

The displayed surface is vertically exaggerated. The frequency map uses a compressed encoding that preserves the threshold, not the full thickness away from it. The section uses independent interface heights rounded to 0.1 m along a fixed east–west transect angled through the two crests. The solver lands on 42 saved times. Spacing is 0.25 year through year 1, 0.5 through year 5, 1 through year 15, 2.5 through year 25 and 5 thereafter. Intermediate frames interpolate ensemble frequencies, or encoded heights for an individual run. Between snapshots the map readout rounds interpolated counts and prefixes them with ≈. Only a stored year-50 state is used for sensor filtering.

Playback starts at year 0 after 1.6 seconds and stops at year 100. It spends about 10 seconds on the first 25 years and another 12 on the remaining 75. Reduced motion, leaving the viewport or manual scrubbing cancels autoplay. The horizontal scale is always linear in simulation years.

## Reproduction and validation

Run `node tools/futures-precompute.js` from the repository root to regenerate `assets/futures/runs.js`. Each scenario must finish with finite column states and relative mass imbalance below 10⁻⁶ for every phase at each saved time. The denominator is injected mass for CO₂ and initial mass for brine and methane, with a 1 kg floor. Browser reruns use the same solver inside a dedicated worker. They do not enter the precomputed ensemble.

Run `node --test tests/one-well.test.js` for field geometry, spatial permeability, gas-cap placement, conservation, stored runs, counterfactuals and sensor filtering. The flat test follows the first paper benchmark with 1,000 horizontal cells across 10 km, 50 m thickness, 25 m of methane, 150 bar at the initial contact, 100 mD, 20% porosity and 2,000 kg/day injection. It compares front positions with approximate readings of Figure 2. This is a numerical and qualitative check. A quantitative comparison with the original compositional solver and the field case has not been performed.
