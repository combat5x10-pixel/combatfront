# Campaign career and future command scopes

## Shipped first campaign

The player starts as Captain. Every successful first completion grants exactly one reward: a promotion or one unique decoration. Failure grants neither; replay never duplicates rewards or lowers the player's current rank.

| Mission | Reward |
| --- | --- |
| 01 | Медаль «Золотий тризуб» |
| 02 | Почесний нагрудний знак «Срібний хрест» |
| 03 | Майор |
| 04 | Медаль «Захиснику України» |
| 05 | Медаль «Залізний хрест» |
| 06 | Подполковник |
| 07 | Почесний нагрудний знак «Сталевий хрест» |
| 08 | Медаль «Воєнний хрест» |
| 09 | Почесний нагрудний знак «Хрест заслуги» |
| 10 | Полковник |

Rank and decorations remain derived from the existing completed mission IDs. Old saves with all ten missions therefore display Colonel and seven decorations without a destructive migration or another playthrough. A completed mission is not revoked. Campaign and online rank remain separate.

Names and physical designs are real Ukrainian Ministry of Defence/Commander-in-Chief decorations. In-game mission citations and the order of award are game adaptations, not an assertion of official award precedence. The selected decorations are suitable for commissioned officers, without a years-of-service prerequisite in the Ministry's explanatory pages. «Хрест заслуги» follows already-awarded «Срібний хрест» and «Сталевий хрест», respecting its preceding-decoration condition.

## Planned subscription chapters

Stable chapter IDs and `status: planned` descriptors are defined in `src/game/campaign/chapters.ts`. Only the first campaign is available. The four following entries can be inspected in Chapters; none starts an unimplemented mission or accepts payment.

| ID | Title | Design intent |
| --- | --- | --- |
| company-memories | Путь ротного | Flashbacks: platoon and company command. A future separate progression track must not demote the present-day commander. |
| colonel-career | Карьера полковника | Difficult sustained operations to hold a defence sector. |
| generals-cross | Крест Генерала | Front-level tradeoffs: accepting losses in one sector to support another. |
| commander-policy | Политика Главкома | Simultaneous decisions across fronts and maps. |

## Architecture reservation only

- Existing matches remain one sector, with their current simulation, network protocol, persistence and permissions.
- Future hierarchy: theater → up to 10 fronts → up to 10 defence sectors per front. This is an intended maximum of 100 sectors, not a claim of current runtime capacity.
- Intended player hierarchy: commander-in-chief → brigadier generals → battalion commanders. Recruiting armies within the application is a future design topic.
- General and Commander-in-Chief modes are subscription features planned for campaign and later online play. They are not registered as current game modes.
- Future implementation must scope membership, subordinate authority, mission progression and entitlements by stable IDs, rather than infer permissions from decorative military rank. No such authorization system is implemented in this change.
- Before implementation, jointly define simulation synchronization, information sharing, delegation versus direct control, loss ownership, disconnected commanders, allocation of resources, recruitment and subscription boundaries. No balance or command mechanics are preselected here.

## Artwork attribution

© Ministry of Defence of Ukraine. Source pages: [Ministry decorations](https://mod.gov.ua/explanation/zaohochuvalni-vidznaki-ministerstva-oboroni), [Commander-in-Chief badges](https://mod.gov.ua/explanation/pochesni-nagrudni-znaki-golovnokomanduvacha-zbrojnih-sil-ukrayini). The website states [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) unless otherwise indicated. Originals are stored unmodified; the UI crops its viewport to show each medal clearly. The award gallery also displays attribution.

| Local asset | Original source |
| --- | --- |
| trident.webp | https://mod.gov.ua/assets/03-09-medal-zolotyi-tryzub-847e65e08a.webp |
| silver.webp | https://mod.gov.ua/assets/04-04-pochesnyi-nahrudnyi-znak-sribnyi-khrest-1c5e8debe8.webp |
| defender.webp | https://mod.gov.ua/assets/03-12-medal-zakhysnyku-ukrainy-04b4cd363b.webp |
| iron.webp | https://mod.gov.ua/assets/03-03-medal-zaliznyi-khrest-5f77f30036.webp |
| steel.webp | https://mod.gov.ua/assets/04-03-pochesnyi-nahrudnyi-znak-stalevyi-khrest-04d2f82c10.webp |
| war.webp | https://mod.gov.ua/assets/03-05-medal-voiennyi-khrest-a0209bace1.webp |
| merit.webp | https://mod.gov.ua/assets/04-01-pochesnyi-nahrudnyi-znak-khrest-zasluhy-426e5df916.webp |
