# 💨 FlatuLab — Computational Flatulence Dynamics

A completely unnecessary, completely serious 3D gas-dispersion simulator.

**Live:** https://badprompts.pages.dev/flatulab/

```bash
npm install
npm run dev      # local
npx vite build --base=/flatulab/   # then copy dist/ into badprompts/flatulab/ and deploy badprompts
```

## What's actually being simulated

- **Air**: incompressible Navier–Stokes (Stam "stable fluids") on a 3D grid, 6–9.5 cm cells, with
  obstacles (seats, people, beds), fixed-velocity inlets (vents, windows, drafts) and open outlets.
- **Gas**: ~12k Lagrangian markers advected by the air with RK2 + turbulent random-walk diffusion.
  Seat foam, mattresses and duvets are porous: gas seeps through, air mostly doesn't.
- **Buoyancy**: density from composition (N₂/H₂/CO₂/CH₄/O₂) at 36.5 °C vs 22 °C room air.
  A typical fart is ~25% lighter than air and rises; CO₂-heavy ones sink.
- **Human thermal plumes**: bodies heat the air around them, which rises at ~0.2 m/s and
  carries gas up to faces.
- **Noses**: 16 cm breathing-zone sphere, concentration converted to odour units (multiples of the
  detection threshold) using H₂S / methanethiol / dimethyl sulfide levels from Suarez et al. (1998)
  and thresholds from Nagata (2003). Includes olfactory fatigue ("nose blindness") and self-odour bias.
- **Inhaled dose**: 7.5 L/min resting ventilation → µL of someone else's fart, and H₂S molecule count.
- **Airliner**: cabin pressurised to ~8,000 ft, so gas expands ~35% (HAFE is a real medical term).

## Environments

| | Toggles (all work live, mid-incident) |
|---|---|
| 🚗 Car | speed, recirculation, fan, driver window, carbon cabin filter |
| 🛏️ Bed | duvet, window, ceiling fan + **Lift the duvet** action (Dutch oven) |
| 🛗 Elevator | none. Doors open on floors 8 and 19. |
| ✈️ Airplane | gasper, 50% HEPA recirculation (HEPA doesn't stop gas), seatbelt sign (does nothing) |

Keyboard: `space` play/pause, `f` fart.

Code map: `src/fluid.js` (solver), `src/sim.js` (gas, noses, blame), `src/envs/*` (geometry + vents),
`src/chem.js` (the science), `src/audio.js` (procedural fart synth), `src/main.js` (UI + rendering).
