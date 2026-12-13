# Brigade v43 — defense, coordination and full motion recording

## Behavior

- Battalion officers default to terrain-based defensive positions with base garrisons and a local reserve. The ordinary single-battalion opponent retains its prior logic. All brigade orders retain the human command clock.
- Red strokes define the permitted defensive side; they do not demand occupation of their vertices. Routes stay inside the boundary; outside forces return toward it. A conflicting yellow objective is rejected visibly.
- Yellow tasks allocate a bounded contingent once per order. Engaged groups send 25–50% according to nearby pressure and leave covering troops; the same source is not repeatedly depleted.
- All nine map spawn configurations have four base cells on ranks 3–4 from their own edge, two-cell lateral margins, and artillery behind the base with one intervening rank. Brigade artillery remains within its base's horizontal projection. Existing replay base coordinates are not rewritten.

## Coordination

- Messenger icon beside lobby online status. One brigade group and nine named virtual officer chats.
- Shared and personal reserve/attack commitments persist under the authenticated account in D1 with optimistic version checks. A device cache of confirmed settings supports offline training. Chat history is not included in room snapshots.
- Rules-based virtual officers explain actual map passability/cover and acknowledge supported instructions. This is not an external LLM service. Unrecognized free text is retained without claiming execution.
- Tactical and overview maps accept red/green/yellow strokes; one effective stroke per color. Green closed areas use their center. Plans apply to canonical districts, including central subsets for 3/5/7 fronts. Battle orders supersede prebattle plans. Unsupported mirrored terrain targets generate a visible notice instead of silently moving the target.
- Both commanders' saved settings are loaded at online battle start.

## Intelligence and geography

- Empty / quarter / half / full small / full medium / full large circles indicate absence, approach, concentration and three sizes of entry. Entry thresholds: below 100, 100–249, 250 and above. Multiple convoys in the same direction aggregate; a transfer marks the current district leg.
- These are abstract operational scouting reports, separate from exact tactical visibility. Concentrated groups retain half fill even if large; full-fill size changes denote actual entry.
- Red reserves now have a separate eastern rear and road graph. The existing district atlas and tactical surfaces are retained; the new eastern terrain strip extends the overview. The generative strip is approximate at its seam; vector routes identify the exact simulated road paths.
- Replay overview includes both rear areas, both reserves and all road convoy routes. Live views continue to show own rear with abstract opponent intelligence.

## Recording and delivery

- Dense 0.1-second checkpoints, extra command-time frames, stable numeric entity IDs, preserved routes/projectiles, and time interpolation. No automatic frame or command deletion. Old sparse recordings remain honest about their limitations.
- Full replay blocks are stored in R2. Room snapshots contain a small current tail and committed block manifest. Snapshot/time are frozen before upload; uncommitted blocks are not exposed on restoration. Coverage checks reject incomplete recordings.
- Final host publication completes before the post-battle exit; the opposing participant retrieves the complete committed tape. Post-battle local IndexedDB archive remains available.
- Additive D1 migration `0002_strong_santa_claus.sql`; existing room, identity, campaign and access behavior retained.

## Verification

586 automated tests passed, including placement and return-path invariants, engaged attack splitting, thresholds/current-leg intelligence, canonical briefing mapping, account isolation, optimistic concurrency, online start and committed replay access. TypeScript validation and production build are release gates.

A browser interaction pass was unavailable in this execution environment because its required browser-control skill was not exposed. Physical iPhone touch behavior and long-running real multiplayer sessions have not been manually verified in this release.

Deployment packaging removes the duplicate public asset tree after embedding it in the existing self-contained Worker. The production worker still serves the same HTML, service worker and content-hashed assets.
