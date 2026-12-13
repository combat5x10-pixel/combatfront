# v48 — One-shot reserve assembly

Reserve collection is fulfilled when its selected cohort actually starts its first local movement toward brigade rear or another district, or launches directly from a road gate. The green assembly order is removed and its requested/actual progress resets, preventing the battalion AI from drafting another batch.

Queued, blocked, rejected, and paused-before-departure transfers retain the order. Serializable assembly identity ties completion to the original order: later replacement orders and assemblies in transit districts are preserved. Existing movement, survivor tracking, partial transfers, and convoy routing remain authoritative.

Regression coverage includes both sides, withdrawal and neighboring transfers, direct gate launch, blocked/paused preparation, save/restore, replacement orders, transit districts, and the 35-unit no-refill scenario.
