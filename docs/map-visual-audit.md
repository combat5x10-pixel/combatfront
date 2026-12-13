# Visual map audit, 2026-09-15

All five active map rasters were inspected in their canonical 10 × 20 grid: A1 at top-left, J20 bottom-right. Every one of 1000 cells has a manually reviewed label, visible-feature inventory, relief class, confidence and optional evidence note in `src/core/maps/visual-audit.json`. Four enlarged 5-row strips per map were reviewed, with extra detail crops for ambiguous features. No map image was replaced.

## Source images

| Map | Cells reviewed | Raster SHA-256 |
|---|---:|---|
| flat-v1 | 200 | d17a19579c04e4c3bcd175e9b47aa6acbd06f2c45f8b625d57e61ee835305e29 |
| valley-v1 | 200 | 7912d7329f445028147d91077a3d4490071e374f8e3c938fd7d218cf2159a9af |
| ravines-v1 | 200 | 5b204c7dcf39f7b286ca5df905b3212a410282d3137fd808e7848508695523bd |
| mining-v1 | 200 | 3e6573349491bb0ef4a7df6faf125d009a6c328cfbcdd9f5ce4356878f9ca076 |
| floodplain-v1 | 200 | 3bbe59f6d8126d0c947b84e56f5be5a1593f9f5978cb6779bfb98665701fc408 |

## Corrected discrepancies

- Plain: the previous uniform 200 open cells ignored woods, settlements, roads and the river valley. Visible crossings are traced; two small road crossings remain generic because bridge versus ford is not visually established.
- Valley: ruins, western rock slopes and eastern fields/channels now follow the raster. The eastern main ford is I, not J. The central river gate is an explicit grid approximation within rows 9–10, not a claim that the shoreline is straight.
- Ravines: omitted pond I9, pond portions H16–H17, branching gullies and minor shelterbelts/buildings are inventoried. Houses are not automatically ruins.
- Mining: F8 and G7 are spoil tips; adjacent slopes and lower dumps are distinct. Industrial land use alone does not imply buildings or building cover. Railway embankment does not turn an adjacent gully into a ridge.
- Floodplain: the traced river reaches C18–C20; B20 is forest, not a water cell. Clearings F9/F18 and intact forest F12 are corrected. The dry artillery flank is E, not C.

## Modeling boundaries

Relief descriptions and visible objects are image observations. Absolute elevation, moisture, soil strength, actual radio range and measured land-cover percentages cannot be recovered from these fictional rasters. Numerical heights and terrain effects are explicitly game model parameters. The inspector therefore no longer presents modeled cover fractions as measured percentages. Small features do not automatically fill or block an entire 500 × 500 m square.

Mixed-cell coefficients are conservative estimates: forest/trees, buildings, rough ground and minor roads contribute separately. Structures distinguish ordinary buildings, industrial buildings and visibly ruined structures. Visible water is separated from wetland; dark fields and riverbanks are not automatically bogs. All active maps use revision 5 so online clients cannot silently mix old and new terrain physics. Historical replay records remain loadable; their saved frames are not rewritten.

Water centerlines, crossings and local ponds are stored in `visual-water.json`; `node scripts/generate-visual-water.mjs` reproducibly compiles movement edges and blocked centers to `visual-water-geometry.json`. Phones do not trace or sample raster geometry. Centre-based passability and cardinal transition gates remain grid approximations; descriptions preserve other visible features of a mixed cell.

Dry artillery corridors: plain A/H (the lower eastern river cuts the route to J); floodplain E/J; other maps retain A/J. Both armies and both flank destinations are verified reachable.

## Validation

Regression checks cover all 1000 cell inventories, inspector/runtime agreement, tip/building separation, tip-to-slope height order, ponds, clearings, ordinary houses versus ruins, main ford location, all deployment positions, infantry routes, artillery routes and map-revision mismatch rejection. Existing collision, withdrawal, replay, AI, authentication and online validation tests remain in the full suite; fixtures that formerly assumed a featureless plain now use dry locations or a map with a dry perimeter.
