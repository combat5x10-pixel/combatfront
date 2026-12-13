# Brigade v42 — detailed fields, navigation, reports and human command pace

## Implemented

- Nine native generated detail surfaces (~844×1864 pixels each, approximately 4.65 times the source crop pixel count), loaded on demand. The v41 overview atlas is retained. Generation references and prompts are in `src/assets/brigade/tactical-v42/provenance.json`; the requested higher resolution was not returned by image generation, and assets were not artificially enlarged. Broad geographic anchors were visually retained; generated surface details are not pixel-identical terrain geometry. Terrain rules/road graph still use the existing common atlas.
- Fixed terrain-cache invalidation after the detailed image/atlas is ready. Raised tactical terrain raster and brigade canvas DPR caps to3; ordinary battalion glyph sizing is unchanged. At most three detailed images are retained decoded at once.
- District chevrons live in the existing side gutters. A primary-pointer tap must begin and finish inside the same control, travel at most7px, and last at most650ms. Map-origin drags do not navigate. Endpoints disable the unavailable direction. Human battalion seats do not gain access to other seats.
- Brigade match recorder captures all districts, orders, force positions, road convoys, signals, arrivals and artillery outcomes. Debrief links to the actual district/time; suggestions distinguish evidence from hypothetical better outcomes. Short critical-warning windows remain visible without assuming reserve arrival was possible.
- Reports/replays open immediately after battle and from **Бои → Фронты**. Archive is IndexedDB on the same browser/device, partitioned by signed-in UID, with visible write errors. No automatic history deletion. This is not a cross-device cloud replay archive.
- Brigade playback uses observed checkpoints, initially2 seconds apart, adaptively thinned under430KB; a15-minute stress recording retained114 frames at8-second intervals. It displays the actual frame time and does not invent interpolated movements. Key-event and tactical command totals are recorded; routine log rows can be thinned with an explicit notice.
- Campaign completion persists the result before replay cleanup, opens a non-dismissible report with real progression/reward facts, and returns to the next unlocked mission only after **Принять!**. A pending report survives reload. Failed attempts have retry/alternate-variant actions. Repeated completions do not duplicate rewards. Campaign replay uses the existing authenticated `TRAIN-CAMP-*` archive flow and returns to the report.
- Battalion AI cadence: basic/tactical3s, adaptive/exam2.5s. Commander cadence:4/3.5/3/3s. One accepted order per actor decision across movement, logistics and artillery. Both sides retain early initiative. Removed the previous artificial480-second ceasefire/hidden defense order. Saved clocks survive reconnect without catch-up bursts.

## Verification

- Full test suite:575 passing,0 failed. Production TypeScript/build gates run before publication.
- Browser390×844: district06→07 deliberate tap works; drag away from arrow and map→arrow drag keep07. Field uses new detailed texture with standard glyphs.
- Real browser match ended in142s, opened defeat report, saved to IndexedDB, reopened from **Бои → Фронты**.
- Separate actual simulated nine-RO match (seed729342,89.8s) verified report→episode→district replay, recorded frame stepping,4× playback and selector. Screenshot `front-report-control-match.jpg` is this controlled match, not user history.
- `campaign-report-ui-fixture.jpg` explicitly previews a successful mission03 promotion using fixture result data, not an earned player result. Actual failed mission→report→reload restoration→acknowledge navigation checked separately. Local QA's synthetic ordinary replay is not evidence of authenticated campaign replay persistence.

## Boundaries

- Full bounded brigade recording currently accompanies authoritative online snapshots, preserving reconnection history but adding bandwidth. Delta synchronization is a separate future protocol change.
- More initiative can finish a match well before the earlier10–15-minute target. No hidden inactivity was added to force duration. Longer difficulty balancing requires separate gameplay tuning.
- Existing mechanics floor force display per base/field and may discard a sub-unit remainder on a100% departure without adding it to combat casualties. The debrief uses canonical strength/casualty counts; it does not manufacture casualty values to hide that prior accounting behavior.
