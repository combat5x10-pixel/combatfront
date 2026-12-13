# Campaign navigation and access

The campaign opens on its map. Mission selection does not open a modal. Briefing is explicit; Start immediately enters the simulation with its coach/HUD. Mid-operation stage orders remain. Completion selects the next unfinished mission. Chapters contains the last result and an explicitly confirmed campaign-only reset.

## Current policy

- Ten initial mission IDs and five initial map IDs are an explicit allowlist in `src/core/accessPolicy.ts`. Future IDs require Premium. Existing archived maps remain readable in replays.
- Three **distinct** completed battle reviews per authenticated account per UTC day, shared by training and online. Reopening the same review that day is free. The basic outcome is never gated.
- A valid recording is loaded before requesting a grant, so unavailable recordings do not consume the allowance. A request already in flight may complete after navigation; the resulting grant can be reused that day.
- The server determines the day and account, verifies Firebase identity and record ownership, and stores grants transactionally in Sites D1 `DB`. Campaign reset, browser storage and local clock changes cannot reset it.
- Premium is read from the verified account's current Firebase custom attributes: boolean `premium: true` or numeric `premiumUntil` in epoch milliseconds. These attributes must be managed through trusted Firebase administration, never browser profile writes. Missing, malformed and expired attributes grant no Premium. No client-supplied entitlement is accepted.

## Payment and content status

There is no payment provider, price or checkout configured. The Premium screen says so; it cannot charge a user or activate a subscription itself. Future paid operations/maps are marked as upcoming, not represented as already shipped content. A future payment integration must verify its provider webhook and update trusted entitlements; never unlock from a checkout redirect alone.

## Persistence and trust boundary

Drizzle schema lives in `db/schema.ts`; generated, immutable migrations live in `drizzle/`. The Worker build copies these to `dist/.openai/drizzle`. No runtime DDL is used. `/api/access` and `/api/reviews/access` return non-cacheable account data. No production local-counter fallback exists. Only the established `terminal.local` QA host uses a preview fixture.

The new API enforces the quota in the shipped application. Existing Firebase rules still let participants read their own underlying battle/replay records. This change does **not** claim DRM or protection against a modified client downloading those records directly. A protected archive service would require a separate Firebase rules/data migration and authenticated delivery endpoint.

## Verification

`tests/access-server.test.ts` executes the actual server module and generated SQL against SQLite, including concurrent independent connections, fourth-grant rejection, idempotency, day/account isolation, identity/ownership failures and Premium. Campaign reset is tested independently from other account/battle data. Mobile checks cover marker selection, direct starts for missions 01/02, completion return, manual result and confirmed reset.

Primary platform references: [Firebase account lookup](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/accounts/lookup), [current account attributes](https://docs.cloud.google.com/identity-platform/docs/reference/rest/v1/UserInfo), [D1 transactions via batch](https://developers.cloudflare.com/d1/worker-api/d1-database/).
