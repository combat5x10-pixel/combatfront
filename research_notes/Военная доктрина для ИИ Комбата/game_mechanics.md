# KOMBAT game mechanics (battalion and brigade), from the source code

Scope: what the code at `C:/Users/nicko/Documents/combatfront` (branch `tz-three-specs`, README says public snapshot v207) actually implements. Every claim cites a file and line. All paths are relative to the repo root. "Legacy" means `terrainRules` is absent. "Experimental/field rules" means `terrainRules` 1 or 2. New matches default to `terrainRules:2, logisticsRules:1` ([src/core/match.ts:27-28](src/core/match.ts)). Network rooms created through `createLegacyMatchConfig` drop both flags ([src/core/match.ts:52-55](src/core/match.ts)), so the PvP rules can differ.

Warning: `CLAUDE.md` is outdated. It describes a 10x16 grid, a "double-tap upgrade" order and 52 px panels. The current code uses a 10x20 grid and has no upgrade order (see section 3).

---

## 1. Battlefield: grid, cells, terrain layers and their numeric effects

### Takeaway
A battalion battle is a fixed 10 x 20 grid. Each cell stands for 500 m, so the field is 5 x 10 km. Red holds the top edge and Blue the bottom. Every cell carries independent terrain layers (surface, vegetation, structures, road, water, cover, concealment, observation, communications, elevation). Cell edges can be closed by rivers, ravines or cliffs and opened by crossings. Terrain changes movement speed, direct-fire and artillery damage taken, construction time, observation range, radio range and line of sight. A height difference of 20 m or more gives a 15% fire bonus and +1 observation range.

### Cited Findings
- **Grid and scale.** The field is 10 x 20 cells of 500 m (5 km x 10 km). Red is at the top (y=0) and Blue at the bottom (y=19). — [config.ts:1-3](src/core/mechanics/mechanic1/config.ts)
- **All maps use this size.** The map loader rejects any map whose size is not COLS x ROWS. — [catalog.ts:320](src/core/maps/catalog.ts)
- **Cell layers.** Each cell (`TerrainLayers`) has:
  - surface: firm, soft, waterlogged or rough
  - vegetation: none, sparse or forest
  - structures: none, ruins, buildings or industrial
  - road: none or road
  - water: none, wetland, river or pond
  - passable: yes or no
  - cover: none, light or strong
  - concealment: none, light or strong
  - observation: restricted, normal or extended
  - communications: restricted, normal or advantaged
  - `elevationM`
  - an optional `effects` override with numeric movement, directDamage, artilleryDamage, obstructionM and construction values

  — [maps/types.ts:7-17, 29-40, 57-71](src/core/maps/types.ts)
- **Edges.** An edge between two cells can carry a barrier (river, ravine, steep-slope) and a crossing (bridge, ford, generic crossing). — [maps/types.ts:8-9, 73-79](src/core/maps/types.ts)
- **Movement multipliers by layer (legacy and pathfinding).**
  - Surface: firm 1, soft 0.82, waterlogged 0.55, rough 0.82
  - Vegetation: none 1, sparse 0.9, forest 0.75
  - Structures: ruins 0.65, buildings 0.72, industrial 0.7
  - The three are multiplied together. A road cell overrides them with 1.25. An impassable cell gives 0.

  — [terrain.ts:33-68](src/core/maps/terrain.ts)
- **Crossings and climbing.**
  - A barrier edge without a crossing is impassable.
  - Bridge: speed x0.85, exposure x1.20. Ford: speed x0.45, exposure x1.30. Generic crossing: speed x0.7, exposure x1.2.
  - Climbing applies speed x max(0.65, 1 - climb_m/100).
  - A diagonal move cannot cut across a blocked corner.

  — [terrain.ts:69-72, 126-196](src/core/maps/terrain.ts)
- **Speed caps for difficult ground (field rules).** These apply unless both cells are road:
  - Entering a waterlogged cell caps speed at 0.35.
  - Ruins, or forest share above 0.55, cap speed at 0.4.
  - A gully caps speed at 0.5.
  - Infantry groups of 7 or fewer get x1.25 on these caps. This bonus does not apply to the gun.

  — [terrain.ts:200-211](src/core/maps/terrain.ts)
- **Movement directions.** The field-rules pathfinder moves only in 4 directions, and each step costs 1/speedMultiplier. — [terrain-experiment.ts:64-85](src/core/mechanics/mechanic1/terrain-experiment.ts)
- **Construction time multiplier.** Waterlogged x1.5, soft x1.15, any structures x1.15 (multiplied together). — [terrain.ts:217-223](src/core/maps/terrain.ts)
- **Direct-fire protection.** Damage taken is x0.70 under strong cover, x0.80 under light cover and x1 with none. — [terrain.ts:229-233](src/core/maps/terrain.ts)
- **Artillery protection.** Damage taken is x0.75 with any structures, and x0.90 for forest or x0.96 for sparse vegetation (multiplied together). — [terrain.ts:239-245](src/core/maps/terrain.ts)
- **Height.** A shooter at least 20 m above its target gets attack x1.15. An observer at least 20 m above its target gets +1 observation range. The observation layer adds +1 (extended) or -1 (restricted). — [terrain.ts:73-75, 247-279](src/core/maps/terrain.ts)
- **Radio range modifier.** Each end's communications layer adds ±1, and a height advantage adds +1. — [terrain.ts:282-300](src/core/maps/terrain.ts)
- **Line of sight.** The test is a ray from an eye at elevation+18 m to a target at elevation+2 m. An intermediate cell blocks it if elevation + obstruction > ray + 3 m. Obstruction heights: forest 12 m, sparse vegetation 4 m, structures 7 m. Artillery arcs do not use LOS. — [terrain.ts:324-381](src/core/maps/terrain.ts)
- **Legacy tables.** `TERRAIN_SPEED`/`DIRECT_COVER` (forest 0.75/0.80, ruins 0.65/0.70, wetland 0.55/1) survive only for briefing compatibility. The runtime reads the layers. — [terrain.ts:18-31](src/core/maps/terrain.ts)
- **Map set.**
  - flat-v1 (Равнина), valley-v1, and highlands-v1 (retired)
  - Seven Academy maps: fields and ridges (training tier); steppe, woodland, uplands, township and marsh (holdout tier)
  - brigade-0…8, and player-made workshop maps

  — [catalog.ts:176-218](src/core/maps/catalog.ts); [maps/types.ts:4-5](src/core/maps/types.ts); Academy tiers read from `academy-map-data.json`

### Inferences
- **Time is compressed relative to space.** Columns move at 2.5 cells/s ([config.ts:8](src/core/mechanics/mechanic1/config.ts)), which is 1.25 km per game-second on 500 m cells. The game is therefore not real-time to scale. Doctrine time norms such as km/h or minutes to deploy cannot be carried over literally; only ratios between them can.
- Terrain is mainly a multiplier on damage taken and on movement. The largest single protection factor is 0.70, and 0.75 against artillery. So terrain gives a moderate edge, never immunity.

### Gaps
- I did not read the per-map cell data (JSON/codec) for specific maps, so I cannot list where key terrain lies on each map.
- `effects` overrides on Academy and workshop maps may carry values outside the default tables. I did not enumerate them.

---

## 2. Forces: bases, groups, outposts, combat, contact, artillery, victory

### Takeaway
Each side has 4 fixed bases (25 troops each), one gun (9 HP) and nothing else at the start. Troops leave a base or outpost as a column, march to a cell and dig in as an outpost.
- An outpost's "level" (1–4) is derived from its troop count. It sets the outpost's fire range and observation range.
- Direct fire is a fixed 2 damage/s per firing position, split between its targets. It does not scale with the shooter's troop count.
- A unit in contact cannot leave with 100%, and after one partial withdrawal it is locked until contact ends.
- The battle is won only by capturing (ground contact) or destroying (shells) the enemy gun. There is no time limit.

### Cited Findings

**Starting forces**
- Starting forces: 4 bases per side of 25 troops each, in a T-shape around column 5 (Blue rows 16–17, Red rows 2–3). One gun per side with 9 HP, placed on the rear row at a seed-random column. — [init.ts:15-61](src/core/mechanics/mechanic1/init.ts)

**Base regeneration**
- **Legacy rule.**
  - A base gains +1 troop every 4 s below 20 troops, every 6 s below 40, otherwise every 10 s.
  - Each base caps at 50.
  - Regeneration stops entirely while any enemy column or outpost threatens the base complex: inside rings 1–2, or ring 3 if observed.

  — [update.ts:440-462, 1117-1129](src/core/mechanics/mechanic1/update.ts); [config.ts:19](src/core/mechanics/mechanic1/config.ts)
- **Supply rule (`logisticsRules:1`, default for new matches).**
  - Same intervals, but each base's rate is multiplied by (open supply channels / total channels).
  - Channels are 4-connected paths from passable rear-edge cells (road cells preferred) to the base.
  - A channel is cut by any enemy ground unit standing on the path cell or on one of its 4 neighbours. Firing and shells do not cut it.

  — [base-supply.ts:299-457](src/core/mechanics/mechanic1/base-supply.ts)
- **Finite replacements.** With `battleLimits:1` (training and championship), each side gets at most 300 replacements for the whole battle, on top of the starting 100. Scenarios set their own reserves. — [battle-limits.ts:267, 296-305](src/core/mechanics/mechanic1/battle-limits.ts); [types.ts:39-40](src/core/types.ts); AGENTS.md:804-812

**Columns, outposts and levels**
- **Deploying.** A column is created from a base or outpost: `deployTroops` takes a percentage or an exact count.
  - The target must not be a base, and a path must exist.
  - Network moves accept only 25/50/75/100%.
  - The AI and brigade code send exact counts.

  — [update.ts:100-187, 294-322](src/core/mechanics/mechanic1/update.ts)
- **Outpost creation.**
  - On arrival a column becomes an outpost, or merges into an own outpost already on that cell.
  - A new outpost needs buildTime 3 s x the terrain construction multiplier before it is "ready".
  - Outposts created by contact are ready immediately.

  — [update.ts:1259-1311](src/core/mechanics/mechanic1/update.ts); [config.ts:16](src/core/mechanics/mechanic1/config.ts)
- **Levels.**
  - Level (tier) is 1 below 20 troops, 2 below 50, 3 below 75, otherwise 4. Range and size equal the level.
  - Levels are recomputed every tick, so reinforcing an outpost raises its level immediately.
  - There is no upgrade order. `upgradeTime: 5` in the config is unused by the update loop.

  — [unit-tier.ts](src/core/mechanics/mechanic1/unit-tier.ts); [update.ts:1313-1321](src/core/mechanics/mechanic1/update.ts); [config.ts:17](src/core/mechanics/mechanic1/config.ts)

**Contact and pinning**
- **What stops a column.** A column is stopped by the first enemy it meets along its movement segment. Swept collision is checked against columns, outposts, bases and the gun.
  - Column vs column: both are snapped into adjacent cells and become ready outposts.
  - Column vs outpost: the column stops on a staging cell next to it.
  - Column vs base: the column becomes "engaged" in ring 1.
  - Column vs gun: the gun is suppressed and the column stops adjacent to it.

  — [update.ts:601-794](src/core/mechanics/mechanic1/update.ts)
- **Contact radius.** 1.05 cells (Chebyshev). Base and gun contact is 1 cell + 0.05. — [update.ts:809-872](src/core/mechanics/mechanic1/update.ts); [config.ts:21, 31](src/core/mechanics/mechanic1/config.ts)
- **Pinning.**
  - A source in ground contact cannot deploy 100%.
  - After a partial withdrawal under contact the source becomes `withdrawalLocked` and cannot withdraw again until contact ends.
  - The departing column ignores the contacts it left until it is clear of their radius.
  - The UI rejection text reads "Подразделение связано боем: полный отход недоступен" ("The unit is pinned in combat: full withdrawal is not available").

  — [update.ts:138-159, 617-623, 1674-1680](src/core/mechanics/mechanic1/update.ts); [input.ts:121](src/core/mechanics/mechanic1/input.ts)

**Combat**
- **Direct fire between positions (`updateCombat`).**
  - Only ready outposts fire. Columns never fire at outposts or columns.
  - An outpost can hit enemy outposts and columns within Euclidean distance ≤ its level, or adjacent (Chebyshev ≤ 1.05). It needs LOS (and `canEngage` under field rules).
  - Damage per second = 2 / (number of targets) x min(1, 1/distance) x target cover x height multiplier. Moving columns also take x the crossing exposure.
  - **Damage does not depend on the shooter's troop count.**

  — [update.ts:1560-1632](src/core/mechanics/mechanic1/update.ts); [config.ts:10](src/core/mechanics/mechanic1/config.ts)
- **Same-cell fight.** Two enemy outposts on the same cell, at least one still building, trade 2/s each. A ready one does x1.5. — [update.ts:1641-1660](src/core/mechanics/mechanic1/update.ts)
- **Base fire.**
  - Bases fire on attackers in rings 1/2/3 (Chebyshev 1/2/3) with falloff 1, 0.5 and 0.2. Ring 3 requires the attacker to be observed.
  - Base power = (sum of all base troops) / 4.
  - Accuracy is 75–90% for the base and 25–40% for attackers, scaled by each side's share of the troops present.
  - Damage = 2 x accuracy x (troops / 25) x dt, multiplied by cover, exposure and height.
  - Attackers return fire only if they are a column engaged in ring 1, or a ready outpost whose range is at least the ring distance and which has LOS.

  — [update.ts:1131-1257](src/core/mechanics/mechanic1/update.ts); [base-defense.ts:135-242](src/core/mechanics/mechanic1/base-defense.ts); [config.ts:20-29](src/core/mechanics/mechanic1/config.ts)

**Artillery**
- **Fire.**
  - Reload is 8 s. A shell does 3–5 damage (3 + hash%3) and flies at 6 cells/s.
  - Range is unlimited: any cell on the grid can be targeted.
  - Coordinate fire does not need observation. The shell hits every enemy in the target cell on arrival, split equally, x the artillery protection multiplier.
  - The gun cannot fire while reloading, moving, suppressed, redeploying, or destroyed.

  — [update.ts:189-233, 1682-1780](src/core/mechanics/mechanic1/update.ts); [config.ts:11-15](src/core/mechanics/mechanic1/config.ts)
- **Counter-battery.** A shell landing on the enemy gun's cell damages the gun (9 HP). Destroying it ends the battle ("destroyed"). In capture scenarios shelling cannot take the gun below 1 HP. — [update.ts:1745-1764](src/core/mechanics/mechanic1/update.ts)
- **Gun movement.**
  - The gun can move along its rear row, or up the two flank columns to 3 rows deep (4 in brigade mobility mode). The flank columns come from the map's `artilleryFlankCols`.
  - Speed is 1.5 cells/s. The route is U-shaped through the rear row.
  - Movement stops on enemy contact, and the gun becomes suppressed.
  - When suppression ends, a 3 s redeploy delay applies.

  — [update.ts:235-290, 495-569, 1511-1515](src/core/mechanics/mechanic1/update.ts); [config.ts:9, 33-35](src/core/mechanics/mechanic1/config.ts); [artillery-mobility.ts:10-40](src/core/mechanics/mechanic1/artillery-mobility.ts)
- **Gun capture (ground raid).**
  - An enemy ground unit within 1.05 cells suppresses the gun and drains its HP.
  - Drain per second = (sum over raiders of raidDamage[tier] x weight 1, 0.5, 0.25, …) x 1/3, with raidDamage by tier = [0, 1, 1.8, 2.4, 3].
  - The gun's guard deals 0.5 x (hp/9) per second back, split across the raiders.
  - Capture time = 9 / (raidDamage[tier]/3): about 9 s for a group of 75+ troops and about 27 s for a group under 20.

  — [update.ts:1494-1558](src/core/mechanics/mechanic1/update.ts); [finale.ts:79-83](src/core/mechanics/mechanic1/finale.ts); [config.ts:29-36](src/core/mechanics/mechanic1/config.ts)

**Victory and battle length**
- **Victory.**
  - A gun at hp ≤ 0 loses: either "captured" or "destroyed".
  - Both guns down at once is a draw ("simultaneous").
  - Under finite rules, a draw ("exhausted") is declared when both sides have spent all replacements and have no ground forces left while both guns survive.
  - Scenarios may instead use `eliminate` or `timed` (the larger force total wins).

  — [update.ts:1832-1878](src/core/mechanics/mechanic1/update.ts); [battle-limits.ts:274-277](src/core/mechanics/mechanic1/battle-limits.ts); [scenario.ts:9-10, 54-56](src/core/scenario.ts)
- **Battle length.** No time limit. The owner explicitly forbids timer draws and victory by numbers. The simulation tick is 50 ms. — AGENTS.md:174-176, 804-823; [types.ts FIXED_TICK_MS=50](src/core/types.ts)

### Inferences
- **Firepower is per position, not per soldier.** A ready outpost of 5 and one of 45 both deal 2 damage/s to a single adjacent target. Size buys survivability and a longer range (level 1–4), not more fire. Example: four outposts of 10 troops each on separate cells, all adjacent to one target, deliver 8/s. One outpost of 40 delivers 2/s. Also, a shooter's 2/s is divided across its targets, so presenting several separate targets dilutes the fire each one takes. This is the opposite of doctrinal concentration and is the biggest mismatch for a doctrine mapping (derived from [update.ts:1587-1592](src/core/mechanics/mechanic1/update.ts)).
- **Base fire does scale with troops** (base power / 25). A large garrison is genuinely stronger, but only inside its 3-cell ring.
- Columns cannot fire while moving. A column caught on the march becomes a ready outpost in the contact cell, which is why meeting engagements snap into positional fights.
- With unlimited range and no observation requirement, the gun works like an always-available general-support battery. It is accurate to the cell and does 3–5 damage per 8 s, roughly 0.5 damage/s against a single occupied cell. One adjacent outpost deals 2/s, so artillery is weak against troops but decisive against the 9-HP gun: 2–3 hits destroy it.

### Gaps
- Exact numbers for `canEngage` under concealment (field rules) are in section 3. How they interact with `updateCombat` in edge cases was not tested.
- I did not measure typical battle duration. The only figures found: a scripted finale scene about 1200 s into a battle (docs/ai-finale-2026-12-14.md:20-55), and one championship match of 470 game-minutes (AGENTS.md:162-165).

---

## 3. Fog of war, observation, reconnaissance and communications

### Takeaway
Each side sees only what its own units observe within a range and with line of sight. Small groups (7 troops or fewer) on concealing ground are invisible under field rules until they fire, are attacked or physically meet the enemy. There is no dedicated recon unit. Reconnaissance means sending a small group forward. AI planners receive only contact reports, which last 16 s, not enemy entities.

### Cited Findings
- **Observation ranges (Euclidean, plus terrain and height bonus, LOS required).**

  | Observer | Range | Always sees adjacent cells |
  |---|---|---|
  | Base | 3 | — |
  | Ready outpost | level + 1 (2–5) | yes |
  | Column | 2 | yes |
  | Own gun | 2 | — |

  An enemy outpost that is firing on one of your units is visible to you even beyond your own observation range. — [update.ts:1401-1491](src/core/mechanics/mechanic1/update.ts); same geometry for field rules in [terrain-experiment.ts:93-161](src/core/mechanics/mechanic1/terrain-experiment.ts)
- **Gun visibility (legacy).** The enemy gun is visible if any of your observers sees its cell, or if a connected column is within 2 + bonus with LOS. — [update.ts:1803-1830](src/core/mechanics/mechanic1/update.ts); [config.ts:14, 30](src/core/mechanics/mechanic1/config.ts)
- **Concealment (field rules).**
  - A field group (column or outpost) of 7 or fewer is hidden if its cell has concealment or is a gully.
  - It is not hidden if friendly mass on the same cell exceeds 7, if its own gun shares the cell, if it has been revealed by an encounter, or if it carries a "firing" signature (lasts 3 s after shooting).
  - A concealed group can only be engaged at distance below 0.49, which means entering its cell.
  - A hidden group still fires on visible enemies in all 8 adjacent cells, which reveals it.

  — [terrain-experiment.ts:35-40, 115-143, 165-202](src/core/mechanics/mechanic1/terrain-experiment.ts); AGENTS.md:869-878
- **Reports for planners.**
  - Contacts are kept for 16 s (`CONTACT_LIFETIME`).
  - Planners receive `reportedTroops` and `reportedGun`: frozen coordinates and estimates, never live enemy objects.
  - Shot logs record evidence of the form "fire by coordinates; no confirmed report".

  — [terrain-experiment.ts:14, 210-262](src/core/mechanics/mechanic1/terrain-experiment.ts)
- **Postures.** A `Posture` type ('normal', 'stealth', 'observe') exists, but same-cell posture commands are "retired… harmless no-ops". — [terrain-experiment.ts:11](src/core/mechanics/mechanic1/terrain-experiment.ts); [update.ts:124-127](src/core/mechanics/mechanic1/update.ts)
- **Command network ("connected").**
  - An outpost or column is linked if it is within 3 + modifier of a base, or within max(2, level + 1) + modifier of a connected, ready outpost (relay chain).
  - The code comment says losing the link "never removes immediate battlefield vision, control of the group, or visibility of an enemy firing at it".
  - The only effect found: only connected columns detect the enemy gun at 2 cells in legacy fog.

  — [update.ts:1323-1399, 1809-1811](src/core/mechanics/mechanic1/update.ts); [game-types.ts:71-73](src/core/mechanics/mechanic1/game-types.ts)
- **Bot recon behaviours.**
  - Academy recon skills 01, 08 and 18 send a small party of 4–7 troops to a cell that observes the objective.
  - Routine advances are held until it reports.
  - The main body then follows the checked route.

  — [academy-policy.ts:134, 174-224, 252-274](src/core/mechanics/mechanic1/academy-policy.ts); [bot.ts:318-344](src/core/mechanics/mechanic1/bot.ts)
- **Search for the hidden gun.** After a breakthrough the bot sweeps unseen rear and flank gun cells, oldest-checked first. — [bot.ts:1116-1130](src/core/mechanics/mechanic1/bot.ts); brigade variant [commander-ai.ts:216-245](src/game/brigade/commander-ai.ts)

### Inferences
- **Recon matters most because the gun is the objective and its column is seed-random** ([init.ts:19, 35](src/core/mechanics/mechanic1/init.ts)). A gun on a flank column is invisible to the enemy until observers come within about 2–5 cells.
- Communications are modelled but carry almost no mechanical weight. Doctrine about signals or C2 disruption has very little to act on.

### Gaps
- I could not confirm whether `connected` affects anything else, for example in brigade logistics. I only searched update.ts and the game types.

---

## 4. Command interface: orders, rejections, rate limits

### Takeaway
At battalion level a commander has three real orders:
1. **deploy**: move N% or N troops from a base or outpost to a cell.
2. **artillery fire**: target any cell.
3. **artillery move**: a corridor cell.

There is no upgrade, posture, hold-fire or formation order for a human. AI orders are throttled to one accepted order per decision interval. No rate limiter for human players was found in the engine. At brigade level the brigadier issues area orders, reserve convoys and brigade-artillery strikes.

### Cited Findings
- **Gestures.**
  - Drag from own base or outpost to a cell → `deploy` with the selected troop percent.
  - Drag from own gun → `artillery` (fire).
  - Tap a gun corridor cell → `art_move`.
  - Tap own base or outpost → select only.

  — [input.ts:146-221](src/core/mechanics/mechanic1/input.ts)
- **Troop percent.** Default 100. Network moves are restricted to 25/50/75/100. — [init.ts:96](src/core/mechanics/mechanic1/init.ts); [update.ts:307](src/core/mechanics/mechanic1/update.ts)
- **Rejected deploys:**
  - the source has left its cell
  - the target is a base
  - the target cell is impassable
  - no route exists
  - the unit is pinned (100%, or already withdrawal-locked)
  - zero troops at the chosen share

  — [input.ts:113-124](src/core/mechanics/mechanic1/input.ts); [update.ts:113-153](src/core/mechanics/mechanic1/update.ts)
- **Rejected artillery fire:** reloading, moving, suppressed, redeploying, or destroyed. — [update.ts:200-206](src/core/mechanics/mechanic1/update.ts)
- **Rejected artillery move:** outside the corridor, in ground contact (also sets suppression), or route crosses impassable terrain. — [update.ts:251-290](src/core/mechanics/mechanic1/update.ts)
- **AI command clock.**
  - Every AI side gets one shared clock for infantry, fire, gun moves and rescue. Missed slots are not caught up.
  - The interval is `decisionMs`: basic 2500, tactical 1500, adaptive 1000, exam 700 ms, with a 100 ms minimum.
  - The presets help text states that 0.7 s is about 1.43 decisions/s.

  — [bot.ts:98, 226-259](src/core/mechanics/mechanic1/bot.ts); [enemy-presets.json:3-11, 94-158](src/core/enemy-presets.json); [enemy-ai.ts:23](src/core/enemy-ai.ts)
- **Brigade decision intervals.** Commanded brigade battalions default to 800 ms (`DEFAULT_DECISION_MS`), range 100–10000 ms. The brigade commander's interval (`commanderDecisionMs`) is 4000/2500/1500/1000 ms by level. — [shared/operations.mjs:31, 37](shared/operations.mjs); [enemy-presets.json:12-20](src/core/enemy-presets.json)
- **Brigade commands.**
  - The brigadier (seat −1) can issue:
    - `order` (defend, reserve, attack or retreat, with a line or area shape and a radius)
    - `clear`
    - `reinforce` (reserve to a sector's bases by road)
    - `rear` (move reserve along the lateral road)
    - `withdraw`/`transfer` (move troops between sectors)
    - cancel or reroute of convoys and transfers
    - `brigade-fire`
  - A battalion seat can issue `deploy`, `fire`, `artillery` and `signal` (normal, danger, critical).
  - Each side is enforced with explicit error strings, e.g. "Комбриг ставит задачи; отрядами управляет комбат" ("The brigadier sets tasks; the battalion commander controls the units").
  - An attack target beyond the red defence line is refused.

  — [model.ts:29, 66-79, 146-206](src/game/brigade/model.ts)
- **Staff radio orders.** Free-text messages map to four kinds: attack, defend, recon and autonomous. At most 128 directives are stored per match. — [server/battle-radio.mjs:3-21, 46-47](server/battle-radio.mjs)
- **Exact numeric operations.** Text such as "rows 9–10, 80%, squads of 7–15" or "every N s" is parsed deterministically into an operation template:
  - rows or cells to occupy, coverage %
  - squadMin and squadMax
  - advanceAfter: never, first-wave or deployment
  - attackPercent
  - artillery: observed, enemy-base or hold

  — [shared/operations.mjs:32-90](shared/operations.mjs)

### Inferences
- A doctrine layer cannot invent new order types. Everything must compile down to the three engine orders, or to brigade orders built on them. Concepts such as "occupy", "screen", "reserve" and "withdraw" are all `deploy` with different counts and targets.
- Tempo is set by decisions per second: at most about 1.4 orders/s for the exam-level AI. A human dragging quickly may exceed this. That is an asymmetry, unless a limiter exists outside the files I read (see Gaps).

### Gaps
- No human command-rate limit was found by searching for common limiter names in `src/` (excluding tests). The scene and UI layers were not read line by line.

---

## 5. Current battalion AI (bot.ts and helpers)

### Takeaway
`updateBot` is a fixed priority cascade that issues at most one order per decision slot. Its broad order is:
1. explicit or urgent orders
2. gun rescue
3. the finale race
4. raid interception
5. fire
6. endgame recovery
7. learned recon and assembly
8. the perimeter (flank screens and gun guard)
9. learned tactical plans and Academy skills
10. the generic attack logic `doAction`/`maneuverAction`

Twelve numeric knobs plus a decision interval tune it. It already has flank screens, a rear/gun guard, an intercept reserve, local superiority checks, route-risk scoring, cover-seeking, recon-before-advance, assembly before assault and counter-battery. It lacks fire-and-movement coordination (beyond simple skills), deliberate defence in depth, deception, a decisive-point model beyond "the gun", and any timing or phasing doctrine.

### Cited Findings

**Decision loop**
- **Clocks.** The strategy is re-evaluated on its own interval, but every order shares one action clock.
- **Strategy label.** The side is "defensive" if own troops < known enemy x 0.7 (x 1.15 under defenseRules 2), "aggressive" otherwise, and "balanced" when no enemy is seen. — [bot.ts:226-259](src/core/mechanics/mechanic1/bot.ts)
- **Priority order inside `updateBot`:**
  1. gun rescue, if orders-first
  2. `urgentOrder`
  3. directed (commander) order
  4. finale race, if `finaleRules:1`
  5. `protectArtillery` (relieve or evacuate the gun)
  6. threat interception (`perimeterDefense` with threatsOnly) under defenseRules
  7. counter-battery return fire from a tactical-plan branch
  8. support fire (`doAction` with holdPosition)
  9. `recoverEndgame`
  10. Academy recon skills
  11. Academy assembly (skill-13)
  12. the perimeter (screens and guard)
  13. the commander's priority order
  14. `tacticalDecision` (plan branches)
  15. `academyDecision`
  16. `doAction`

  — [bot.ts:197-374](src/core/mechanics/mechanic1/bot.ts)

**Main behaviours**
- **`doAction` (fallback).**
  - The objective is the observed enemy gun, otherwise a rear search.
  - Every 4 intervals it forces an advance (`maneuverAction` or `advanceAssault`).
  - It escapes a losing contact: a group of 8+ troops facing more than (own + nearby support) x (2.05 − caution/100) moves 75% back 2 rows.
  - It fires after a 1 s "aim reaction" on a target first seen at least 1 s earlier, preferring the enemy gun, then `artilleryValue`.
  - It consolidates fragments.
  - It reinforces threatened positions if coordination ≥ 20.
  - It manoeuvres if planning > 0, or flank ≥ 40, or recon ≥ 40.
  - Otherwise it advances the largest and deepest sources toward the nearest enemy or objective, with a 35% roll of offsetting 2 columns to the flank.

  — [bot.ts:706-832](src/core/mechanics/mechanic1/bot.ts)
- **`maneuverAction`.**
  - It picks an attack axis from columns {1, 3, 6, 8}, scored by enemy proximity and cover. The axis is kept for 15 s, or 25 s at skill 3.
  - For up to 8 sources (10+ troops) it enumerates cells within 4 + skill distance and up to 3 + skill rows of advance.
  - Cells are rejected when defenders x concentration% > own contingent + support x 0.5 + arriving troops.
  - The score mixes goal distance x (0.65 + aggression%), unknown-cell penalty x recon%, cover, elevation, the defender ratio and axis deviation x flank%.
  - It then evaluates routes for risk and possible enemy response (exposure) and penalises reversing recent moves.

  — [bot.ts:1133-1198](src/core/mechanics/mechanic1/bot.ts)
- **`safeAdvance` (defenseRules 2).** A forward move past row 7 is refused if any cell on the route faces observed enemy fire pressure (troops / cover) x max(1.1, concentration%) greater than (contingent + nearby support x 0.5) / cover. — [bot.ts:409-436](src/core/mechanics/mechanic1/bot.ts)
- **`tacticalCost`.** Prefers cover, faster cells, height and progress, and avoids observed pressure. — [bot.ts:1091-1104](src/core/mechanics/mechanic1/bot.ts)
- **Perimeter.** `perimeterAssignments` places three standing posts:
  - left flank (column ≤ 2) and right flank (column ≥ 7), each at depth about 4, with min(45, total x 0.2 x flankDefense%) troops
  - a gun guard at depth ≤ 2 near the gun, with min(45, total x 0.12 x rearDefense%) troops
  - cell choice prefers cover

  — [bot.ts:438-457](src/core/mechanics/mechanic1/bot.ts)
- **`perimeterDefense`.**
  - Detects a "raid" (an enemy within depth max(6, 4 + rearDefense x 0.04), or within 4 cells of a base or the gun) and remembers it 10 s (modern rules).
  - Fires on it if aimed.
  - Sends interceptors to a cell one row in front of it. Need = min(120, raid x (1 + rearDefense/200) + 10) − troops already covering.
  - Fills under-strength screen posts.
  - With aggression ≥ 65 and no raid after 12 s, screens shrink to 40%. When replacements are exhausted they shrink to 25%.

  — [bot.ts:638-704](src/core/mechanics/mechanic1/bot.ts)
- **`standingScreenKeep` (defenseRules 2).** Reserves one forward post per flank (4–16 troops) and one post near the gun (4–12) from being drafted into attacks. — [bot.ts:388-407](src/core/mechanics/mechanic1/bot.ts)
- **`protectArtillery`.**
  - Enemies within 3 cells of the gun trigger relief.
  - The nearest own groups within 6 cells (4+ troops) attack the raider: 75% from a base or a source in contact, 100% otherwise.
  - Returning `[]` blocks all other orders ("hold the rescue").

  — [bot.ts:915-974](src/core/mechanics/mechanic1/bot.ts)
- **`relocateArtillery`.**
  - Moves the gun when its cell is "compromised": it was hit or suppressed, a visible spotter has LOS on it, or an incoming shell trajectory is seen (when artilleryEarlyMove = 1).
  - Advanced levels also move it when an enemy comes within 4 cells.
  - Candidate cells must not be compromised and must offer more clearance.

  — [bot.ts:870-1019](src/core/mechanics/mechanic1/bot.ts)
- **Counter-battery inference.** Two sightings of the same shell within 0.25 s give a line to a unique cell in the enemy firing lane. The bot fires there 1–10 s later, if a plan branch asks for it and the enemy gun is not visible. — [counterbattery.ts:236-267](src/game/tactics/counterbattery.ts); [bot.ts:294-308](src/core/mechanics/mechanic1/bot.ts)
- **`consolidateFragments`.** When coordination ≥ 50, groups under 10 merge into nearby, higher-ranked friends. — [bot.ts:834-864](src/core/mechanics/mechanic1/bot.ts)
- **`recoverEndgame`.** When replacements are exhausted, after 30 s without physical progress it regroups, engages or searches with legal orders, avoiding observed superior enemies. — [bot.ts:497-555](src/core/mechanics/mechanic1/bot.ts)

**Finale race (`finaleRules:1`, new training battles only)**
- The bot estimates time to capture each gun from visible facts: march time plus capture time, slowed by visible defenders (3 + 8 x defenders/troops).
- It is active if either time is under 40 s; threats are counted within 6 cells of its own gun.
- It chooses press, intercept or hold with hysteresis: enter press at win < loss x 0.95, keep pressing up to 1.35, and keep any mode at least 6 s.
- An interceptor must have at least 0.6 x the raid's strength and must arrive in time to kill it at 3 troops/s before the capture ends.

— [finale.ts:13-153](src/core/mechanics/mechanic1/finale.ts); [bot.ts:557-636](src/core/mechanics/mechanic1/bot.ts); AGENTS.md:3-12

**Tuning knobs** (ranges from `enemy-presets.json:2-92`; values are basic / tactical / adaptive / exam from lines 94-158)

| Knob | Values by level | What it does in code |
|---|---|---|
| decisionMs | 2500 / 1500 / 1000 / 700 | Command clock ([bot.ts:98](src/core/mechanics/mechanic1/bot.ts)) |
| commanderDecisionMs | 4000 / 2500 / 1500 / 1000 | Brigadier clock |
| tacticalDepth (1–4) | 1 / 2 / 3 / 4 | Planning = depth − 1. Gates `maneuverAction`, search width (2/5/8 approaches), the contact rule (skill < 2 skips groups in contact) and axis hold time ([enemy-ai.ts:24](src/core/enemy-ai.ts); [bot.ts:1134-1189](src/core/mechanics/mechanic1/bot.ts)) |
| flankDefense | 25 / 50 / 75 / 95 | Flank screen size; standing screen keep; brigade early-screen trigger distance |
| rearDefense | 40 / 60 / 85 / 100 | Gun guard size; raid-detection depth; interception surplus; base garrison minimum ceil(rearDefense/20) |
| aggression | 45 / 55 / 65 / 75 | Goal weight in manoeuvre scoring; screen release at ≥ 65; brigade attackPercent and target depth |
| reservePercent | 20 / 25 / 30 / 30 | Share held back when a base sends troops (commitment = 100 − reservePercent); brigade reserve floor |
| concentration | 110 / 125 / 145 / 165 | Required superiority (%) for safeAdvance, manoeuvre cell admission and exposure |
| flank | 20 / 45 / 75 / 95 | Axis-deviation weight; route-risk weight; enables manoeuvre at ≥ 40 |
| recon | 20 / 40 / 65 / 85 | Penalty on unobserved target cells; enables manoeuvre at ≥ 40 |
| coordination | 25 / 50 / 75 / 95 | ≥ 20 reinforce threatened posts; ≥ 50 consolidate fragments; brigade donor transfers at ≥ 40 |
| caution | 35 / 50 / 65 / 80 | Escape threshold (2.05 − caution/100); ≥ 60 early gun relocation |
| artillery | 35 / 55 / 80 / 95 | Weight of "pinning" targets in artilleryValue |
| artilleryEarlyMove | 1 / 1 / 1 / 1 | Move the gun on a seen spotter or an incoming trajectory |

- **Conditional fields.** Six fields (aggression, caution, reservePercent, concentration, recon, artillery) can be overridden per situation by a tactical-plan branch. — [domain.ts:66-68, 121-127](src/game/tactics/domain.ts)
- **Tactical plans.**
  - Branch conditions: opening, no_contact, pressure, flank, rear, losses, stalled, advantage, gun_seen, exhausted, always.
  - Branch actions: scout, attack, flank, defend, regroup, press.
  - Each branch has an axis, depth, percent, cooldown and fallback.
  - The default plan has 11 branches (rear → defend 55%, gun_seen → attack 70%, …).

  — [domain.ts:64-89](src/game/tactics/domain.ts); executor [runtime.ts:155-226](src/game/tactics/runtime.ts)
- **Academy skills.** 53 curriculum skills, e.g. "Проверить нужный проход" ("Check the required passage"), "Использовать высоту" ("Use the height"), "Собрать ударную группу" ("Assemble a strike group"), "Выйти из невыгодного контакта частью сил" ("Leave an unfavourable contact with part of the force"), "Ввести резерв в нужный момент" ("Commit the reserve at the right moment"), "Ограничить снабжение противника" ("Restrict enemy supply"). Each is implemented as a small heuristic in `academyDecision`. Skills 30, 31 and 43–46 are no-ops there (handled elsewhere); I found no case for 54+. — [curriculum.ts:9-529](src/game/academy/curriculum.ts); [academy-policy.ts:104-287](src/core/mechanics/mechanic1/academy-policy.ts)
- **defenseRules versions.** Version 1 (13 Dec) covers the visible approach and the late-column case. Version 2 adds movement safety, standing screens, a 10 s current-report raid memory and the 1.15 strategy ratio. — [docs/audit-2026-12-13-defense-ai.md](docs/audit-2026-12-13-defense-ai.md); [bot.ts:233-236, 253, 641-690](src/core/mechanics/mechanic1/bot.ts)
- **Known failure modes (documented).**
  - Permanent screens draining the attack group at the end of a battle.
  - A hopeless gun rescue blocking every command slot.
  - Interception of stale reports.

  These were fixed only for `finaleRules:1` controllers. — [docs/ai-finale-2026-12-14.md:20-80](docs/ai-finale-2026-12-14.md)

### Inferences
- **Concepts already present:**
  - flank security (screens)
  - rear-area and gun security
  - a local reserve (the reserve kept at bases)
  - a superiority requirement before attacking (concentration)
  - avoiding strong points (flank knob, route risk)
  - recon before advance (skills, recon knob)
  - assembly before assault (skill-13)
  - counter-battery
  - survivability moves (gun relocation)
  - breaking contact (escape rule)
  - exploitation toward the gun (press, gun_seen)
  - a culmination check (stalled → change axis)
- **Concepts absent:**
  - Synchronised fire then movement. Skills 19/29 only delay a wave until one effective shot.
  - Phased operations with explicit phase lines in battalion mode.
  - Defence in depth with successive positions. The bot keeps screens plus a gun guard, not belts.
  - Economy of force traded against a main effort across the full width. There is only one axis choice.
  - Deception and feints.
  - Deliberate use of the firepower-per-position mechanic (inference in section 2). The bot actively merges fragments, which reduces total direct fire.

### Gaps
- `tactical-approach.ts`, `commander-memory.ts` (experiencedTuning) and `academy/domain.ts` (academyTuning) were not read. Learned adjustments to knob values are therefore not described.

---

## 6. Brigade mode: structure, brigadier, reserves, battalion AI, operations, debrief

### Takeaway
A brigade battle has 3, 5, 7 or 9 independent battalion districts (РО, "районы обороны"). Each is a full 10 x 20 battalion game with its own map, bases and gun. Natural base regeneration is off; all replacements come from a finite brigade reserve moved by road convoys. Losing any one district's gun loses the whole brigade battle. The brigadier issues area orders (defend line, assembly area, attack, retreat), moves reserves, and fires one brigade battery (reload 15 s, precision or cross pattern). Each district is run by a battalion AI that wraps the same `updateBot`, with orders taking priority.

### Cited Findings

**Structure**
- **Size.**
  - FRONT_SIZES is 3, 5, 7 or 9.
  - Starting sector troops are 100, 200 or 300.
  - The brigade reserve is 500, 1000 or 1500, defaulting to 50 x (count + 1), and starts entirely in the central sector's rear.
  - Each district gets its own seeded map (`brigade-0…8`) and spawn positions.
  - New battles force `defenseRules:2`, `terrainRules:2`, `logisticsRules:1`, `artilleryMobility:1`, `artilleryRules:1`.

  — [model.ts:27-32, 81, 86-121](src/game/brigade/model.ts)
- **Tick.** Every district is updated with `baseRegeneration:false`. A lost gun in any district ends the battle (both lost at once is a draw). An "exhausted" draw requires every district empty and all reserves, convoys and transfers at zero. — [model.ts:219-241](src/game/brigade/model.ts)
- **Speed.** Speed choices are 1, 0.75 and 0.5; reserve convoys move at 1, 0.9 and 0.75 relative speed. Battalion shell flight stays at real time. — [speed.ts:1-23](src/game/brigade/speed.ts); AGENTS.md:183-208

**Reserves and logistics**
- `reinforce` sends reserve to a district's bases. `rear` moves reserve along the lateral road ("рокада").
- Convoy duration = max(2, route length / 1.2) x speed scale.
- On arrival, cargo unloads in 10 s batches, scaled by the base's open supply channels. A cut supply route stops unloading.
- Battalions can also hand troops to `withdraw`/`transfer` tasks between districts.

— [model.ts:167-174](src/game/brigade/model.ts); [road-logistics.ts:21-28](src/game/brigade/road-logistics.ts); [logistics.ts:375-421, 467](src/game/brigade/logistics.ts)

**Brigade artillery**
- One battery per side; reload 15 s; unlimited range; no flight time.
- **Precision** hits 1 cell for 9–17 damage. **Cross** hits 5 cells for 1–7 damage each.
- Damage is split among targets in a cell and scaled by artillery cover. It damages troops and the enemy gun alike.
- The AI fires automatically at the best observed target, maximising expected casualties.

— [artillery.ts:10, 76-170](src/game/brigade/artillery.ts); [artillery-impact.ts:30-81](src/game/brigade/artillery-impact.ts); [model.ts:223](src/game/brigade/model.ts)

**Brigade orders**
- **defend.** A red "stroke" defines a forward limit. Troops stay behind it, and attacks beyond it are refused.
  - Defensive cells are chosen behind the line at depth 4–9 (0–9 with a line drawn), spread over lanes 0, 9, 3, 6, 4, preferring cover.
  - About 35–65% of available troops go to these cells, roughly 10 per post.
  - With rearDefense, a gun-guard cell is added.
- **reserve.** Assemble 1–99 troops in an area (radius 1–5, default 1.4). Troops in the area are protected from other tasks.
- **attack.** Line shape = "breakthrough": routes avoid observed enemies, leaving contacts to the rear-guard rule. Area shape = "assault": fight for the target. The contingent is bounded by percent and doctrine attackPercent.
- **retreat.**

— [model.ts:190-201, 207-218](src/game/brigade/model.ts); [defense.ts:316-366](src/game/brigade/defense.ts); [battalion-ai.ts:53-166](src/game/brigade/battalion-ai.ts)

**Battalion AI in brigade (`tickBattalion`)**
- It calls `updateBot` with `ordersFirst` for commanded battalions.
- Its `priorityOrder` runs in this order:
  1. return inside the defend line
  2. retreat
  3. logistics hand-off
  4. rear-security screen
  5. attack contingent
  6. reserve assembly
  7. operation artillery
  8. operation (occupy rows or cells)
  9. defence fill
- The `urgentOrder` is a rear-security or emergency screen.
- Columns whose path crosses the defend line are re-routed.
- Uncommanded (enemy) battalions derive attackPercent from aggression (75 / 50 / 25).

— [battalion-ai.ts:226-311](src/game/brigade/battalion-ai.ts)

**Operations**
- An operation fills a set of cells or rows to a coverage % with squads of squadMin–squadMax, spread across lanes before adding depth.
- advanceAfter:
  - `never`
  - `first-wave`: after contact, a 6 s lull and at least 50% of cells held
  - `deployment`: once all cells are held, it auto-creates an attack order
- Early screens commit a bounded share (≤25% of the battalion, ≤40 troops) against observed flank or rear approaches.
- Emergency screens cover the four cells around the bases and gun, with up to 30 + rearDefense/5 troops.
- `enemy-base` artillery mode shells enemy base cells in rotation when no enemy is seen.

— [operations.ts:32-199](src/game/brigade/operations.ts); [shared/operations.mjs:32-39](shared/operations.mjs)

**Brigadier AI**
- **Simple mode (planning 0).**
  - Sends 50 from the largest reserve to the neediest district (danger, then low strength).
  - Pursues toward the enemy gun.
  - Starts attacks with 75% on the least-threatened district.

  — [commander-ai.ts:37-102](src/game/brigade/commander-ai.ts)
- **Operational mode.**
  - Classifies crises (gun threatened, a critical signal, or an approaching force ≥ max(25, 30% of own)).
  - Cancels attacks in crisis districts and ships deficit reserves (max(150, known x (1 + coordination%)) − mobile x 0.65 − incoming).
  - If no reserve is left, transfers up to 60 troops from a safe donor district (skill ≥ 2, coordination ≥ 40).
  - Picks a persistent main-effort district by a value function (own strength, known enemy x concentration, progress, danger, road distance). It reconsiders every 12 s and marks the district "stalled" after 18 s without progress, with a −350 penalty for 35 s.
  - Pre-positions wing reserves (≥ 25 each) when quiet.
  - Requires concentration of 120 + 1.7 x aggression troops before attacking, and feeds offensive support above a reserve floor of startingReserve x reservePercent.

  — [commander-ai.ts:104-213](src/game/brigade/commander-ai.ts)
- **Tactical plans for the brigadier.** Branch conditions are evaluated across districts and turned into reinforce or order commands. — [brigadier.ts:276-333](src/game/tactics/brigadier.ts)
- **Staff advice.**
  - Options per district: postures hold, probe, attack and support, on axes {0, 2, 4, 5, 7, 9}, scored by travel cost, ratio, cover and danger.
  - `staffTacticPlan` enforces one main attack; the other districts cover, reconnoitre or support.

  — [staff-options.ts:29-62](src/game/enemy/staff-options.ts); [staff-tactics.mjs:9-29](shared/staff-tactics.mjs)
- **Debrief.** The after-action report reconstructs, from 2-s frames:
  - the decisive gun loss: attackers vs defenders within about 4 cells, and gun movements and arrivals before the loss
  - enemy reserve arrivals (≥ 25) with before/after balance
  - how long the reserve took to answer a "critical" signal
  - battalion actions during the crisis
  - pre-contact preparation: share of troops on covered cells, exposed posts

  — [debrief.ts:548-580, 838-906](src/game/brigade/debrief.ts)

### Inferences
- **Doctrine for the brigadier should centre on gun security in every district.** The loss rule is "any one gun lost", so the weakest district decides the battle.
- The brigade battery is close to decisive against guns: a precision hit can deal 9–17 against 9 HP. The AI targets only observed units, so locating the enemy gun is the brigade's most valuable recon task.
- Reserves are physical and slow (road travel plus 10 s unloading) and can be cut by blocking supply channels. That makes "positioning reserves forward or on the wings in advance" a real mechanic.

### Gaps
- `logistics.ts` transfer internals, `rear-security.ts` past line 40, `world.ts`/`road-logistics.ts` geometry (route lengths between districts) and `briefing.ts` (Doctrine fields) were only skimmed.

---

## 7. Levers for doctrine (mapping military concepts to game mechanics)

### Takeaway
Most core battalion concepts have a concrete hook in the engine: key terrain, cover, obstacles and crossings, observation and recon, reserves, fires, counter-battery, flank and rear security, pinning and disengagement, supply lines. Others have no equivalent: engineering and obstacles built during play, fortification beyond a 3 s "ready" delay, morale and suppression of infantry, ammunition, combined arms, night, smoke, deception. Firepower that does not scale with group size distorts concentration doctrine and must be handled explicitly.

### Cited Findings
**Concepts with a direct game lever**

- **Key terrain and heights.** Height ≥ 20 m gives x1.15 fire and +1 sight. Extended-observation cells give +1 sight. Forest and structures block LOS. — [terrain.ts:73-75, 247-279, 345-381](src/core/maps/terrain.ts)
- **Cover and covered positions.** Direct damage x0.70 or x0.80; artillery x0.75 with structures. The AI already prefers covered cells. — [terrain.ts:229-245](src/core/maps/terrain.ts); [defense.ts:350](src/game/brigade/defense.ts); [bot.ts:451](src/core/mechanics/mechanic1/bot.ts)
- **Natural obstacles and chokepoints.** River, ravine and cliff edges are impassable except at crossings. Fords (x0.45 speed, x1.30 exposure) and bridges (x0.85, x1.20) are natural killing zones. Wetland and ruins caps (0.35–0.5) channel movement. — [terrain.ts:69-72, 126-211](src/core/maps/terrain.ts)
- **Fortification and preparation.** The only lever is outpost readiness: 3 s x construction multiplier (up to x1.5 x 1.15). An unready outpost cannot fire and takes worse same-cell exchanges. Doctrine of "prepared defence" reduces to being in place and ready on covered cells before contact. The debrief measures exactly this (share of troops in cover before first contact). — [update.ts:1279-1311, 1641-1660](src/core/mechanics/mechanic1/update.ts); [debrief.ts:891-898](src/game/brigade/debrief.ts)
- **Reserves.** At battalion level: troops kept at bases (reservePercent; base fire scales with troops in rings 1–3) and the AI keep-maps. At brigade level: the finite road reserve, reserve assembly areas, wing pre-positioning, donor transfers. — [bot.ts:826, 638-704](src/core/mechanics/mechanic1/bot.ts); [commander-ai.ts:131-187](src/game/brigade/commander-ai.ts)
- **Fires.**
  - The battalion gun: unlimited range, no observation needed, 3–5 damage per 8 s, decisive against the enemy gun.
  - The brigade battery: 15 s, precision or cross.
  - Counter-battery by trajectory inference; gun relocation after exposure.
  - "Fires to fix" exists as `artilleryValue` pinning weight.

  — [update.ts:189-233](src/core/mechanics/mechanic1/update.ts); [artillery.ts:76-170](src/game/brigade/artillery.ts); [counterbattery.ts](src/game/tactics/counterbattery.ts); [bot.ts:1107-1112](src/core/mechanics/mechanic1/bot.ts)
- **Recon and observation.** Observation ranges, LOS and small concealed groups (≤7). Contact reports expire after 16 s. The gun position is hidden and seed-random. — [update.ts:1401-1491](src/core/mechanics/mechanic1/update.ts); [terrain-experiment.ts:115-143, 227](src/core/mechanics/mechanic1/terrain-experiment.ts)
- **Security (flank, rear, gun).** Standing flank screens, the gun guard, raid interception and emergency screens around the bases and gun. — [bot.ts:388-457, 638-704](src/core/mechanics/mechanic1/bot.ts); [operations.ts:66-148](src/game/brigade/operations.ts)
- **Fixing and disengagement.** Contact pins a unit: no 100% withdrawal, only one partial withdrawal per contact. Contact also stops columns and gun movement. — [update.ts:138-159, 601-794](src/core/mechanics/mechanic1/update.ts)
- **Lines of communication and supply.** Base supply channels are cut by physical occupation of route cells or their neighbours. Brigade reserve unloading depends on the same channels. — [base-supply.ts:362-457](src/core/mechanics/mechanic1/base-supply.ts); [logistics.ts:375-401](src/game/brigade/logistics.ts)
- **Depth and phase lines.** Brigade: a defend-line forward limit, operations by rows, advanceAfter conditions. Battalion: only the tactical-plan `depth` per branch. — [defense.ts:316-337](src/game/brigade/defense.ts); [shared/operations.mjs:32](shared/operations.mjs); [domain.ts:76](src/game/tactics/domain.ts)
- **Objective and decisive point.** Fixed by the rules: the enemy gun, by capture or shelling. — [update.ts:1859-1872](src/core/mechanics/mechanic1/update.ts)

**Concepts with no game equivalent (none found in the code read)**
- Field engineering during battle: mines, wire, digging in beyond readiness, bridging, demolition.
- Unit types and combined arms: tanks, AT weapons, mortars. There is one infantry type, one gun and bases.
- Morale, suppression or fatigue of infantry. Only the gun has a "suppressed" state.
- Ammunition and consumption. Infantry fire is unlimited; the only limit on the gun is its reload.
- Weather, night, smoke and obscurants.
- Deception, dummy positions, feints. The concealment of small groups is the closest thing.
- Air support, EW and drones.
- C2 disruption. The `connected` flag has almost no effect (section 3).

### Inferences
- **Concentration paradox.** Doctrine says "mass at the decisive point". In KOMBAT, mass raises durability and outpost level (sight and fire range up to 4) but not direct firepower: 2/s per position, split among targets. Base firepower and gun capture speed do scale with tier. A doctrine module should therefore phrase concentration as:
  - several mutually supporting ready positions on adjacent cells, to multiply fire
  - plus a large tier-3 or tier-4 group for the final gun capture, which takes about 9 s at tier 4 versus 27 s at tier 1
  - plus a superiority check for durability

  The current bot's habit of merging fragments into one group works against this.
- **Mutual support has a precise geometry.** Two ready outposts within each other's level-range, with LOS to the approach, both fire on any target in range. Each target an enemy group engages divides its fire.
- **Tempo** is limited by the AI decision interval (0.7–2.5 s per order), which makes "one order per slot" the scarce resource. Doctrine priorities map directly onto the order in `updateBot`'s cascade.
- **Brigade doctrine should be risk-weighted toward guaranteeing every district's gun** (because of the any-gun-loss rule) before seeking a main effort.

### Gaps
- None of these levers were tested by simulation in this research. Magnitudes come from reading the code, not from measured outcomes.
- I found no tests or measurements of which tactics actually win. Academy acceptance statistics (`src/game/academy/acceptance-statistics.ts`, `docs/academy-elo-progress.md`) may hold empirical evidence but were not read.
