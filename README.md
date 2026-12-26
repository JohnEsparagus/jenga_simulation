# Jegga
Jenga cheater. Pull a piece on screen when someone pulls one in real life, and it shows the next best moves.

Live at https://jengasimulation.vercel.app

## How to use it
- **Green 1** is the best piece to pull. **2** and **3** are the next best.
- When anyone pulls a piece, tap the same piece on screen. It goes on top and the next moves update.
- If a piece won't move, press **It's stuck** to get another.
- Joining mid-game? Press **Match my tower** and tap away the missing pieces.
- Drag to turn, pinch or scroll to zoom. Odds, physics, settings and strategy are under **Advanced**.

## How it works
- `core.js`: closed-form balance test for every joint, strategy, and the counting game.
- `sim.js`: Monte Carlo engine. It builds 2,400 random versions of your tower (block thickness, placement, friction), solves the weight on every block as rigid bodies on one-sided contact springs, and tries every legal move on each. It runs in Web Workers across your CPU cores.
- `app.js`, `index.html`, `style.css`: the 3D view and interface.

The odds depend on estimates for hand wobble and block variation, so trust the ranking more than the exact percentages.

## Run it
It's a static site with no build step: `npx serve .` locally, or `vercel` to deploy. Run the tests with `npm test`.
