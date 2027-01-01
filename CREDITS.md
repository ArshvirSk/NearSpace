# Credits

All visual and audio assets shipped in Nearspace are CC0 / public domain:

- **Office tileset (`apps/web/public/assets/office-tiles.png`)**, **tile index (`assets/maps/tiles.json`)**, **Tiled maps (`assets/maps/{studio,company,campus}.json`)**, **lossless WebP previews (`apps/web/public/assets/map-preview-*.webp`)**, and **14 avatar sprites (`apps/web/public/assets/avatars.png`)**: built by `pnpm assets:build` (`assets/scripts/build-all.mjs`) using [Kenney's Roguelike Indoor pack](https://opengameart.org/content/roguelike-indoor-pack) (`https://kenney.nl`, **CC0 1.0**) as the 16×16 base style (kept locally under `assets/source/kenney-indoor/` with `License.txt`), extended with original CC0 16×16 tiles on the same grid and warm palette, scaled 2× integer to 32×32.
- **Sound effects & demo bot audio (`apps/web/src/media/soundEffects.ts`, `apps/web/src/media/demoBotAudio.ts`)**: synthesized in real time in the browser via the Web Audio API (no external audio files).

## Open-source libraries

- [Next.js](https://nextjs.org/) (MIT)
- [React](https://react.dev/) (MIT)
- [Tailwind CSS](https://tailwindcss.com/) (MIT)
- [Phaser](https://phaser.io/) (MIT)
- [Colyseus](https://colyseus.io/) (MIT)
- [LiveKit](https://livekit.io/) (Apache-2.0)
- [Supabase JS / SSR](https://supabase.com/) (MIT)
- [Zod](https://zod.dev/) (MIT)
- [Vitest](https://vitest.dev/) (MIT) & [Playwright](https://playwright.dev/) (Apache-2.0)
