# Campaign operations, revision 4

## Player contract

Campaign 01 retains its interactive onboarding. Operations 02–10 now have 4–6 persistent stages, current orders, named terrain areas, live objective checklists and a battle debrief. Stage success requires current objectives, consolidation and resolution of the current finite enemy action. Killing an enemy gun or evacuating a group alone never completes an entire operation.

| Mission | Stages | Command problem | Complication and conclusion |
|---|---:|---|---|
|02 — Слепая низина|4|Establish separate observation at bridge and ford|Hold the southern approaches; choose one northern exit; restore patrols and rear reserve under flank pressure|
|03 — Цена выхода|4|Open an occupied evacuation corridor|Cover the reception area; evacuate the tracked original group and its rear guard; stop pursuit|
|04 — Между двумя залпами|4|Separate exposed observation from protected infantry positions|A second axis changes the firing priority; take the eastern building; rebuild observation and reserve|
|05 — Батарея меняет адрес|4|Secure a route before relocating the gun|Infantry holds while the gun cannot fire; protect its disclosed new position; return the guard force|
|06 — Пустая позиция|4|Probe static garrisons and choose a defended sector|An enemy reserve responds; the gun displaces twice if possible; cover the returning raiding group after neutralizing it|
|07 — Три дороги|5|Three independently observed crossings, one reserve|Pressure changes axis; conduct a limited counterattack; reconstitute the defensive line|
|08 — Успех, который надо удержать|5|Select one advantageous forest sector|The support crossing comes under attack; consolidate against counterattacks; restore the second echelon|
|09 — Право отступить|5|Receive two original forward groups|Open the corridor while withdrawal has already begun; relocate the gun; recover the last covering troops; hold the new line|
|10 — Ваше решение|6|Build an intelligence picture and retain freedom to act|Defend, select a corps, scout the reverse slope, neutralize the moving gun, then defeat the counterattack and recover a reserve|

## Terrain and engine grounding

These are fictional operations on the five existing maps. No new drone, minefield, logistics, weather or medical subsystem is advertised. Scenario conditions use existing pathfinding, terrain cover, elevation/line of sight, observation, infantry split/merge/contact, artillery fire, gun relocation and capture.

- Valley: independent bridge and ford observation. A distant ridge cannot replace all three observation posts.
- Mining: higher spoil heaps improve observation but offer little cover. Industrial buildings protect infantry. One spoil heap obscures the reverse slope from another, requiring new observation.
- Floodplain: wooded transit is slower; movement and reception use reachable positions on the same bank.
- Ravines: the occupied yard is a protected evacuation corridor, not a mandatory exact grid cell.
- Plain: wooded objectives and real crossing locations matter to a sustained advance.

Control uses a tolerant 1.45-cell radius, with real enemy proximity preventing uncontested control. A single group can satisfy overlapping objectives. Evacuation tracks the original cohort proportionally through normal transfers and losses; reinforcement cannot replace the original people in the evacuation count.

Static garrisons hold. Reserves react to observed threats. Assault groups follow a finite plan, can disengage and physically return to their entry edge. Seed variants alter entry angles, force size and selected axes. This is deterministic scenario AI with observation constraints, not a live language-model service or a claim of unlimited unique stories.

## Characters and career

Five distinct briefers, two missions each: Danilov 01–02, Iryna Berehova 03–04, Lev Hrin 05–06, Marta Sokol 07–08, Andrey Kovalenko 09–10. They have separate portraits and responsibilities. Veres is introduced as the forward commander and returns in the final operation. Chapters represent separated periods of a fictional career, not automatic real-world promotion after each battle. Existing rank/award records are preserved; this revision does not claim to reproduce legal military promotion or decoration procedures.

## Research basis

The following published analysis informed **leadership dilemmas**, not replicas of current operational plans or real units. Sources describe different periods of the ongoing war; they are not represented as a liveSeptember 2026 battlefield feed.

- [RUSI — Preliminary Lessons in Conventional Warfighting, February–July 2022](https://www.rusi.org/explore-our-research/publications/special-resources/preliminary-lessons-conventional-warfighting-russias-invasion-ukraine-february-july-2022): incomplete information, survivability and adaptation.
- [RUSI — Stormbreak, 2023](https://www.rusi.org/explore-our-research/publications/special-resources/stormbreak-fighting-through-russian-defences-ukraines-2023-offensive): differences between opening a route, taking a position and sustaining the result.
- [RUSI — Meatgrinder, 2023](https://www.rusi.org/explore-our-research/publications/special-resources/meatgrinder-russian-tactics-second-year-its-invasion-ukraine): differentiated enemy roles and responses.
- [Modern War Institute — The Kherson Ruse, 2022](https://mwi.westpoint.edu/the-kherson-ruse-ukraine-and-the-art-of-military-deception/): uncertainty about where pressure becomes the main effort.
- [RUSI — Tactical Developments During the Third Year, 2025](https://www.rusi.org/explore-our-research/publications/special-resources/tactical-developments-during-third-year-russo-ukrainian-war): observation, dispersion, adaptation and the cost of exposed movement.

## Recovery and verification

The battle pause menu provides same-variant restart, a different variant, abandon attempt, and save/exit. Restart gets a fresh attempt identity so an abandoned snapshot cannot reappear. Completed chapters and awards survive. A revision 3 unfinished attempt is replaced with a visible migration notice; its obsolete battlefield cannot be resumed against revision 4 rules.

No-infantry defeat no longer depends on own artillery also being destroyed. Impossible minimum-force conditions are conservative and account for overlapping areas. Stage hold time cannot be banked to claim an objective after losing it.

Automated acceptance uses independent players issuing legal commands at intervals of at least 2.5 simulated seconds. They use public current goals, their own forces, actual observed enemies and known terrain. The 9 operations are exercised with 3 seeds each, with snapshot validation during combat. This establishes completion paths and save integrity; it does not replace human difficulty and pacing feedback.
