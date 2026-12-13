# Brigade mining front: terrain audit

Final data: `terrain-authored.json` (eight definitions, IDs `brigade-0`, `brigade-1`, `brigade-2`, `brigade-3`, `brigade-5`, `brigade-6`, `brigade-7`, `brigade-8`). Central district 05 continues to use `mining-v1` and its existing map mechanics. `brigade-terrain-source.ts` is the source for `scripts/`; its type import is already relative to that destination.

All eight final raster images were inspected. The original authored feature plans were updated to match the final images before generating the 1,600 cell records. This includes unplanned water added by image generation in district 02, the larger reservoirs in 01/03/08, shifted ponds in 04/09, actual bridge positions in 02/06, shifted factories, spoil heaps, forests, and road routes. Terrain is not guessed from pixel colour.

The game grid abstracts continuous geography into 500 m squares. Feature footprints use authored polygons, ellipses, and corridors. Each cell samples those footprints at 12×12 points, then stores the resulting layers and effects in static JSON. No geometry sampling is needed on phones. `visual.confidence` remains `medium`: these are manual geographic abstractions of artwork, not survey measurements. Roads through mixed cells provide movement advantage; narrow tree belts remain fractional. Water bodies block occupied cell centres, and rivers/cliffs/ravines add explicit edge barriers. Visible bridges and passes define crossings.

## Verification

`verify-terrain.mjs` completed successfully after the final image audit and water-label correction. For each map it checks 200 cells, full cardinal connectivity of every passable cell, all eight starting base cells, all twenty possible artillery positions along the first and last rows, four side-entry gate cells, effective road acceleration, defensive cover, substantial elevation variation, varied terrain families, and valid passable endpoints at crossings.

| District | Character | Water cells blocked | Barrier edges | Crossing edges | Height range |
|---|---|---:|---:|---:|---:|
| 01 | Reservoir, limestone quarry, pump station, pine heights | 13 | 2 | 0 | 64 m |
| 02 | Brickworks, paired spoil heaps, ruins, river floodplain | 8 | 21 | 5 | 73 m |
| 03 | Flooded quarry, limestone benches, crusher, orchards | 10 | 7 | 2 | 59 m |
| 04 | Freight sidings, washery ruins, long spoil bank, workers' quarter | 1 | 4 | 2 | 46 m |
| 06 | Wooded river ravine, two bridges, farm ruins, small mine | 0 | 15 | 6 | 62 m |
| 07 | Dry chalk quarry, escarpments, steppe, wooded eastern valley | 0 | 15 | 9 | 73 m |
| 08 | Mining lake, ruined settlement, two spoil heaps | 6 | 3 | 0 | 66 m |
| 09 | Open steppe, branching gullies, rail terminus, small mine | 2 | 9 | 4 | 64 m |

Crossing edges count grid connections, not physical structures. Districts 02 and 06 each have two physical bridge locations; one bridge can span multiple neighbouring graph edges. District 06's narrow river does not cover a whole cell centre, but its edge barriers prevent unbridged traversal.

## Visual seam limitation

The final images share landscape type, lighting, mining features, and road-network character. Each tactical image can be used unchanged as its own overview miniature, so those two views correspond exactly. **The image generator did not preserve the requested exact road endpoints at every adjacent map edge. The resulting nine-image assembly is not pixel-seamless.** Gameplay data matches the final individual images, and adjacent entry gates are reachable, but that should not be presented as perfect cartographic continuity.

Actual road edge positions are preserved in the authoring source's `edgeRoads`. Tactical coordinates run from x 0–10 and y 0–20; district N's right edge joins district N+1's left edge in the rotated front overview. The largest mismatches involve the central anchor and its immediate neighbours; exact visual seam repair requires modifying the images and then revisiting the affected terrain cells. Do not conceal mismatches by changing gameplay terrain alone.

## Integration

Register each JSON definition with the corresponding imported `sector-XX.webp` background URL. Do not register an authored `brigade-4`; district 05 intentionally remains `mining-v1`. Keep the JSON available under `src/game/brigade` and the source under `scripts/`. The authoring module exports `DISTRICT_LAYOUTS` and `createAuthoredDistrict(layout, backgroundUrl)`.

To regenerate in the repository, bundle `scripts/brigade-terrain-source.ts` with esbuild into a temporary module, then map `DISTRICT_LAYOUTS` through `createAuthoredDistrict(layout, '')` and JSON-stringify the result. The supplied verification harness imports the temporary bundled module and writes the JSON and compact audit report.
