# Brigade correction: Combat parity and mining districts

- Tactical districts call the existing Combat renderer at 540×1080, using the canonical viewport fit: 540×1188 plus 58 px bottom controls. Overview markers use the same tier geometry and scale; 500 has no special enlargement.
- Battalion gestures reuse Combat handleTap/handleDrag. Only presentation selection is copied locally; an authorized brigade command applies the action.
- Battlefield and overview display a stable 25/50/75/100 bar. Transfers use the selected group's current troops and canonical floor rounding. The two-digit wheel remains for exact green assembly orders.
- The front shows groups physically collected inside green areas and continuation controls for previously ordered transit cohorts. Ordinary deployment creates no reserve icon. Transfer validation requires a collected source that is ready and not engaged.
- Brigade updates disable baseRegeneration. Normal combat retains its existing regeneration. Forces remain 100 per district unless losses or brigade reinforcements change them.
- Eight new 887×1774 textures and the central mining restyle share one visual style. Every district thumbnail renders the same battlefield texture with matching coordinates. The 1,600 new cells are authored and audited against the final images. Central mining terrain rules remain unchanged.
- Verification: 503 tests and the production build pass. Browser checks at 390×844 and 375×667 confirm unit and HUD sizing, an absolute 35-unit reserve order, and a 25% transfer of 500 → 125 without a transfer wheel.

## Rebuild terrain

Run `node scripts/generate-brigade-terrain.mjs`, then `npm test`. The authoring source is `scripts/brigade-terrain-source.ts`; runtime loads precomputed JSON. Image prompts are retained in `src/assets/brigade/terrain-provenance-v2.json`.

## Remaining visual limitation

The districts share their style and terrain types, but some road endpoints at adjacent boundaries remain offset. Exact seamless world art is not yet achieved. `terrain-audit.md` records the actual features and known limitations.
