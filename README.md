# jenga_simulation
cheat in jenga...

Copy the tower on your table, and it tells you which block to pull, which way to slide it and where to put it back.

## How to use it
1. **Set up:** tap blocks in or out until it matches your tower, then press **Start playing**.
2. **Your turn:** try the suggested block with a light push. If it feels loose or stuck, say so and the prediction updates. Pull it, then press **I pulled it**.
3. **Their turn:** tap the block they took and where they put it, then press **They pulled it**.

## How it works
- `core.js`: closed-form balance test for every joint, strategy, and the counting game.
- `sim.js`: Monte Carlo engine. It builds 2,400 random versions of your tower (block thickness, placement, friction), solves the weight on every block as rigid bodies on one-sided contact springs, and tries every legal move on each. It runs in Web Workers across your CPU cores.
- `app.js`, `index.html`: the 3D view and interface.

The odds depend on estimates for hand wobble and block variation, so trust the ranking more than the exact percentages.

## Run it
It's a static site with no build step: `npx serve .` locally, or `vercel` to deploy. Run the tests with `npm test`.
