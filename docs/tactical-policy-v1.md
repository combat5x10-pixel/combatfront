# Brigade tactical policy 1

New brigade games store `config.tacticalRules: 1`. An omitted field retains the
previous controller, including its decision cadence and tactical trace. The
marker also belongs to the recording's frozen configuration. Rehydrating an old
battle must not fill it from the current defaults. Physical combat rules are
unchanged: movement, fog, damage, artillery range and command validation remain
owned by the existing engine.

Policy 1 fixes these controller errors:

- A mobile brigade gun can issue a legal escape while suppressed or redeploying.
  Candidate routes use the engine's terrain path and all four rear flank ranks.
  Risk considers observed enemy positions. A safe route already underway is not
  restarted every command cycle. Historical shell positions are a preference,
  not a permanent ban on an otherwise legal escape.
- Staff regroup orders carry a real integer assembly amount, capped at 99, and
  choose a passable collection cell outside a base. The regular battalion and
  logistics code moves those troops; assigning an order does not itself gather
  or teleport them.
- The selected staff plan's numeric settings govern both its branch and its
  operational fallback. Exact district plans use the same observed district
  selection for settings and action generation.
- Rejected staff commands retain the engine's reason and the attempted command.
  Gun-target orders label current observations versus last-known report
  coordinates and include report age. Accepted orders remain `ordered`, never
  automatically `reached`.

Separately, a battalion tactic's `exhausted` condition reads the author's actual
scenario reserve. Standard 300-reserve games keep their previous condition.
This does not change scenario reserve quantities or victory rules.

## Compatibility and validation

`tests/brigade-policy-upgrade.test.ts` exercises both sides, all six staff action
kinds through the production command validator, actual assembly after heavy
losses, mobile escape, the fourth flank rank, hidden-enemy invariance, contact
report age, settings/cadence and JSON continuation under old/new policies.

`npm run verify:runtime` keeps historical state **and full replay** hashes
against `d8e500d284bffb847a1bb4f9eedfc1631369f321` for the two old brigade workloads
and the two ordinary battalion workloads. It explicitly clears only the new
policy marker in the brigade configuration and recording when exercising the
legacy controller. It does not erase fields from completed state before hashing.

The new controller runs separately with the same seeds, engine step and
1800-tick cap or an actual terminal result. Repeated runs must have identical
hashes. Its per-tick CPU and serialization budgets use the same 35% relative
limit/noise floors; save growth is capped at 35% against the matching legacy
scenario. A new AI can change the time of victory, so these new hashes are not
substituted into the historical equivalence test.

The three-run implementation check preserved all four historical hashes and
passed both new-policy budgets. New brigade terminal ticks were 1302/1713 versus
legacy 1233/1690. This verifies compatibility, execution and bounded cost; it
does not establish a general win-rate improvement.
