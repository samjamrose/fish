# Fish Merge 🐟

A mobile-browser fish merging, idle and fishing game. Buy fish, merge identical fish into
rarer species, watch your best fish swim laps around the racetrack earning coins, and
cast your rod into the pond to catch rare and legendary fish.

## Play

- **Easiest:** open `dist/fish-merge.html` — the whole game in one file.
- **From the repo:** serve the folder with any static server and open `index.html`
  (`npm start` runs a tiny built-in server on http://localhost:8080).
- **On your phone via GitHub Pages:** Settings → Pages → *Deploy from a branch* → pick the
  branch and `/ (root)`. Then open the Pages URL on your phone and use
  *Share → Add to Home Screen* for a full-screen app.

No build step and no runtime dependencies. Progress saves automatically in the browser.

## How to play

| | |
|---|---|
| **Buy** | Tap the orange BUY button for a new fish (the Shop sells every unlocked level). |
| **Merge** | Drag a fish onto an identical fish → one fish of the next species. |
| **Swim & earn** | Tap a fish on the table to send it swimming (it turns gray on the table); tap it again to call it back. Swimming fish earn coins every second, and higher-level fish swim faster. Tap fish in the water for bonus coins. |
| **Level** | Your level (top left) is your best fish. Every 5 levels the BUY fish improves by one level. |
| **Fish** | Tap CAST → wait for the bobber to dip → tap HOOK! → hold to reel, let go when tension is red. You catch fish up to your level, and better fish as your level rises. |
| **Sell** | Drag a fish to the red bin to free a slot. |
| **Upgrade** | 50 upgrades across Income, Rod, Bait, Merge, Aquarium and Boosts. |

Also included: 55 species in 7 rarities — real fish, deep-sea legends, prehistoric giants (Dunkleosteus, Mosasaurus, Megalodon…) and mythical creatures (Kraken, Hydra, Dragon King…), Fishdex collection, 6 unlockable places,
daily login rewards, daily missions, achievements, pearl boosts,
offline earnings, free fish hatchery, synthesized sound effects and music, settings,
and a first-time tutorial.

## Code layout

```
index.html, css/style.css     page shell and styles
js/data/        fish.js (species + base economy curves), upgrades.js, environments.js
js/systems/     game state, economy, merge, fishing, progression, save — no DOM, unit-tested
js/render/      layout.js (track geometry), scene.js (canvas), nature.js (ground, water, stones, rod), effects.js, fishArt.js (procedural fish)
js/ui/          ui.js (HUD, panels, popups), tutorial.js, icons.js, format.js
js/audio.js     Web Audio sound effects + music
js/main.js      wiring + main loop
tools/          serve.mjs, build.mjs (single-file build), sim.mjs (economy pacing bot), gallery.html (all fish art)
tests/          unit tests (node --test) and an end-to-end browser playthrough (Playwright)
```

## Development

```
npm test            # unit tests (game logic)
npm run test:e2e    # plays the game in a phone-sized Chromium (needs Playwright)
npm run sim         # economy pacing simulation
npm install && npm run build   # rebuild dist/fish-merge.html
```

All artwork (fish, scenery, UI icons) is drawn procedurally in code, and all sounds are
synthesized — there are no external asset files.
