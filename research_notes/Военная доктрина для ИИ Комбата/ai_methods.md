# Computational methods for doctrine-driven AI commanders (KOMBAT: 10x20 grid, fog of war, 1 gun per side, battalion + brigade levels)

Scope note: these notes come from 16 web searches. Search-result summaries were cross-checked against the named primary sources (AAAI/AIIDE, IEEE CIG, JAIR, Nature/DeepMind, GDC, DTIC/NPS). Full PDFs were not opened, so treat numbers taken from abstracts with care. Sources marked "(known primary, not fetched this session)" are standard references cited from the author's own knowledge. Their URLs should be checked before publication.

## 1. Hierarchical command architectures (HTN, BT, utility, GOAP, commander intent, hierarchical multi-agent control)

### Takeaway
Shipped tactical games almost all split command into layers: strategic, squad and individual. Each layer can use a different decision technique. Killzone 2 used three layers, with an HTN planner at the individual level. F.E.A.R. used STRIPS-style GOAP on top of a 3-state FSM. For KOMBAT, the natural mapping is brigadier (strategic) → battalion AI (squad/tactical) → infantry group (execution). Doctrine is the data that parameterises each layer.

### Cited Findings
- Killzone 2 multiplayer bots used a layered design: Strategic AI → Squad AI → Individual AI. The Individual AI layer runs an HTN planner. Presented by Straatman, Verweij and Champandard at the Paris Game AI Conference 2009 — [Verweij, Hierarchically Layered MP Bot System (Guerrilla)](https://www.guerrilla-games.com/media/News/Files/VUA07_Verweij_Hierarchically-Layered-MP-Bot_System.pdf); [Killzone 2 multiplayer bots slides](https://www.slideshare.net/guerrillagames/killzone-2-multiplayer-bots)
- Killzone 2 has been described as the first action game to use Hierarchical Task Network planning (Sacerdoti 1975) — [Menif, Cazenave et al., CGW 2014](https://www.lamsade.dauphine.fr/~cazenave/papers/MenifCGW2014.pdf)
- Straatman said in an interview that Guerrilla used HTN for NPCs because it produces more complex plans than its previous system — [GameSpot, The Future of AI in Games](https://www.gamespot.com/articles/the-future-of-ai-in-games/1100-6283722/%253C%2525=/)
- Guerrilla later built a new HTN planner for the Decima engine (Horizon series). It is a separate system from the Killzone 2 planner — [HTN Planning in Decima](https://guerrilla-games.com/read/htn-planning-in-decima)
- An earlier Killzone paper, "Killzone's AI: dynamic procedural combat tactics" (Straatman & van der Sterren), covers runtime tactical position evaluation — [KillzoneAI PDF mirror](https://www.cp.eng.chula.ac.th/~vishnu/gameResearch/AI/KillzoneAI_Worapoj.pdf)
- F.E.A.R. (Orkin, GDC 2006): the FSM has only three states (Goto, Animate, UseSmartObject). A* plans action sequences as well as paths, and the planner most closely resembles STRIPS. Orkin's motivation was that the *combination and interaction* of behaviours becomes unmanageable when hand-authored — [Orkin, Three States and a Plan (paper)](https://pages.cs.wisc.edu/~dyer/cs540/handouts/gdc2006_orkin_jeff_fear.pdf); [GDC Vault](https://gdcvault.com/play/1013394/Three-States-and-a-Plan)
- HTN plan reuse has been studied as a way to cut replanning cost in games — [Hierarchical Task Network Plan Reuse, CIG 2016](https://dke.maastrichtuniversity.nl/m.winands/documents/CIG2016_HTN.pdf)
- Total War battle AI (Creative Assembly): the AI "controls its available set of units, issuing orders and trying to win the battle" and needs "decent strategic and tactical awareness" (Gosling interview). GDC 2016 had a talk on Warhammer siege-battle AI (Arsenault), and GDC 2018 had one on evaluating unit strength in context (Walter) — [80.lv breakdown](https://80.lv/articles/breakdown-the-ai-of-total-war); [Game Developer coverage of siege AI talk](https://gamedeveloper.com/design/video-how-i-total-war-warhammer-i-s-siege-ai-works); [GDC speaker Q&A Leif Walter](https://gdconf.com/news/speaker-qa-leif-walter-discusses-possibilities-artificial-intelligence-games)
- Creative Assembly has framed Total War AI as tuned for entertainment, not maximum strength. A Warhammer 3 campaign-AI defensiveness problem turned out to be a bug: the AI overreacted to a single hero — [Davidson & Cakmak, ACCU 2018](https://accu.org/conf-docs/PDFs_2018/Guy_Davidson__Duygu_Cakmak_-_How_AI_can_deliver_entertainment_in_Total_War.pdf); [PC Gamer](https://pcgamer.com/games/strategy/turns-out-the-reason-total-war-warhammer-3s-campaign-ai-sometimes-played-too-defensively-was-a-bug-that-made-it-overreact-to-the-presence-of-even-a-single-hero)
- The StarCraft bot survey reports that competition bots break the problem into strategy / tactics / reactive control layers with separate modules. It also lists ORTS (2006–09), AIIDE (since 2010) and CIG (since 2011) competitions as testbeds — [Ontañón et al., IEEE TCIAIG 5(4) 2013](https://www.cs.mun.ca/~dchurchill/publications/pdf/starcraft_survey.pdf)
- Behaviour trees (Halo 2) were introduced to manage complexity through hierarchical, prioritised behaviours — [Isla, GDC 2005 "Handling Complexity in the Halo 2 AI"](https://www.gamedeveloper.com/programming/gdc-2005-proceeding-handling-complexity-in-the-halo-2-ai) (known primary, not fetched this session)

### Inferences
- A three-layer KOMBAT hierarchy maps directly onto the Killzone pattern: brigadier (9 battalions), battalion commander (groups + gun), and group executor (pathing, fire). The brigadier issues *intent* (objective cell or sector, phase, priority, and a risk budget), not micro orders. Each battalion turns intent into orders under its own doctrine.
- HTN fits doctrine well because doctrine is already written as method decompositions. For example: "Attack = fix + manoeuvre + assault", and "Defend = occupy key terrain + reserve + counterattack". Each decomposition can be a player-editable method with preconditions. GOAP is less suitable because designers cannot easily dictate the *order* of steps, while HTN keeps author-specified structure.
- Utility scoring is the natural glue for choosing *between* applicable methods or targets. Doctrine weights become the utility coefficients.

### Gaps
- No primary source found on Close Combat or Combat Mission AI internals. Combat Mission's scenario AI is commonly described as designer-authored "AI plans" with orders per group and triggers, but this was not verified this session.
- No primary GDC source found that confirms Total War battle AI uses utility scoring specifically.

## 2. Spatial reasoning (influence maps, terrain analysis, threat maps, potential fields, defensive positions)

### Takeaway
Influence/threat maps and region–chokepoint decomposition are the standard, cheap spatial layer in RTS AI. On a 10x20 grid (200 cells) they can be recomputed every tick almost for free. They are the main way to make doctrine terms like "key terrain", "covered approach" and "kill zone" computable.

### Cited Findings
- Perkins's 2010 algorithm (in the BWTA library, used by most StarCraft bots) splits a map into regions and chokepoints — [Uriarte & Ontañón, Improving Terrain Analysis and Applications to RTS Game AI, AIIDE 2016](https://ojs.aaai.org/index.php/AIIDE/article/view/12889); [Perkins, Terrain Analysis in RTS Games: Choke Point Detection and Region Decomposition, AIIDE 2010](https://ojs.aaai.org/index.php/AIIDE/article/view/12405)
- BWTA2 is reported to be at least 10x faster than BWTA and to give better chokepoint detection — [AIIDE 12889](https://ojs.aaai.org/index.php/AIIDE/article/view/12889)
- Uriarte & Ontañón add one region per chokepoint, sized to the chokepoint's diameter, when building high-level abstractions for search — [AIIDE workshop 2014](https://ojs.aaai.org/index.php/AIIDE/article/download/12734/12582/16251)
- Unit maneuvering in RTS bots is usually done with potential fields or influence maps. Influence maps trace back to Zobrist's 1969 Go work and were used in Age of Empires 2 — [Critch, MUN thesis](https://research.library.mun.ca/15240/1/thesis.pdf); [Core Mechanics of Influence Mapping, GameDev.net](https://www.gamedev.net/articles/programming/artificial-intelligence/the-core-mechanics-of-influence-mapping-r2799)
- Critch & Churchill combined influence maps (enemy vision) with heuristic search to produce sneak-attack paths that automatically avoid enemy sight — [Critch & Churchill, CoG 2021](https://www.cs.mun.ca/~dchurchill/publications/pdf/cog2021sneak.pdf)
- Killzone's tactical AI scores candidate positions at runtime, for example cover against known threats and lines of fire — [Straatman & van der Sterren](https://www.cp.eng.chula.ac.th/~vishnu/gameResearch/AI/KillzoneAI_Worapoj.pdf)
- Spatial reasoning has also been applied to building placement (walling) in StarCraft — [AIIDE paper, cdn.aaai.org 12704](https://cdn.aaai.org/ojs/12704/12704-52-16221-1-2-20201228.pdf)

### Inferences
- For KOMBAT, keep several 10x20 layers: own influence, enemy *estimated* influence (from the last-seen belief, decayed over time), artillery threat (gun range × readiness), visibility/fog, and terrain cost. Doctrine principles become weighted sums of these layers. Examples: "avoid open ground under artillery" = −w·artilleryThreat; "seize key terrain" = +w·(chokepoint score + gun-approach score).
- Defensive position selection becomes argmax over cells of: cover + field of fire toward the predicted enemy axis + distance-to-own-gun penalty + chokepoint value. Because the win condition is capturing the enemy gun, the "gun approach corridor" is the key-terrain feature that matters most.
- A grid this small means you can precompute all-pairs shortest paths and chokepoints per map once and store them with the academy map packs.

### Gaps
- No source found that evaluates *automated defensive position selection* against human choices quantitatively.

## 3. Search and planning under fog of war (PGS, NaiveMCTS, script-based search, determinization, compute budgets)

### Takeaway
For small RTS combat, the strongest practical search methods do not search raw unit actions. They search over a *portfolio of scripts*: Portfolio Greedy Search and its relatives, or NaiveMCTS with combinatorial bandits. Fog of war is handled by sampling one or a few belief states (determinization). This matches "doctrine = scripts", because each doctrinal behaviour can be a portfolio member that search picks between.

### Cited Findings
- Portfolio Greedy Search (Churchill & Buro, IEEE CIG 2013) is hill-climbing over per-unit script assignments, evaluated by playouts. It outperforms Alpha-Beta and UCT in StarCraft combat of up to 50 vs 50 units under a 40 ms per-search limit. It cuts the branching from exponential to linear by choosing among scripts (the "portfolio") — [Churchill & Buro 2013](https://www.cs.mun.ca/~dchurchill/publications/pdf/combat13.pdf)
- Experiments used SparCraft, an abstract combat simulator that also hosts Alpha-Beta Considering Durations and UCT Considering Durations — [Churchill & Buro 2013](https://www.cs.mun.ca/~dchurchill/publications/pdf/combat13.pdf)
- A 2016 follow-up called PGS the top-performing heuristic-search method for RTS combat at the time. Later extensions include Portfolio Online Evolution and asymmetric action abstractions — [AAAI/AIIDE 12955](https://cdn.aaai.org/ojs/12955/12955-52-16472-1-2-20201228.pdf); [Lelis et al., Asymmetric Action Abstractions](https://arxiv.org/pdf/1711.08101.pdf); [IJCAI 2017 Stratified strategy selection](https://www.ijcai.org/Proceedings/2017/0522.pdf)
- NaiveMCTS (Ontañón) treats the joint action of many units as a combinatorial multi-armed bandit and uses "naive sampling". It matches other methods at small branching factors and does substantially better as branching grows. The JAIR 58:665–702 (2017) version gives regret analysis. Experiments ran in μRTS — [AIIDE 2013](https://ojs.aaai.org/index.php/AIIDE/article/view/12681); [JAIR / arXiv 1710.04805](https://arxiv.org/pdf/1710.04805)
- μRTS supports both fully observable and partially observable (fog of war) modes, and its competitions have a partial-observability track — [microPhantom, arXiv 2005.11019](https://arxiv.org/pdf/2005.11019); [arXiv 1710.04805](https://arxiv.org/pdf/1710.04805.pdf)
- Single belief-state generation (Uriarte & Ontañón, AIIDE 2017) samples one world state consistent with perfect memory of all past observations and runs MCTS on it. The authors note that most imperfect-information tree-search methods do not scale to RTS — [AIIDE 12960](https://ojs.aaai.org/index.php/AIIDE/article/view/12960)
- Determinization means sampling states from the information set and solving each as a perfect-information game. Weber et al. tracked unseen enemy units with particle-model state estimation — [AIIDE 12960 PDF](https://cdn.aaai.org/ojs/12960/12960-52-16477-1-2-20201228.pdf)
- Constraint-programming approaches to decision-making under uncertainty in μRTS (microPhantom) exist as an alternative to MCTS — [arXiv 1901.00942](https://arxiv.org/pdf/1901.00942); [arXiv 2005.11019](https://arxiv.org/pdf/2005.11019)

### Inferences
- KOMBAT is deterministic and grid-based, the regime μRTS was built for. At about 0.8 orders/s per side, the AI has over 1 s of compute per decision. PGS/NaiveMCTS ran in 40–100 ms per decision on much larger StarCraft combats, so a JS/TS implementation in a browser or Worker is realistic.
- Recommended pattern: the portfolio is the doctrine-defined scripts (assault, fix, flank, withdraw, hold, counter-battery, gun-raid). The forward model is an abstract KOMBAT simulator. The belief is the last-seen enemy positions plus doctrine-based priors on where unseen groups are. Sample 1–8 determinizations and keep the most robust choice.
- The order-rate cap should be built into the search itself: a script change costs one order, so the search should only consider changes within budget.

### Gaps
- No paper found that applies PGS/NaiveMCTS to a 2-level command hierarchy (brigade over 9 battalions). Coordination across battalions under search is an open design question.

## 4. Learning (self-play leagues, PBT, imitation, evolutionary tuning) and feasibility with modest compute

### Takeaway
AlphaStar-scale league RL is not feasible for a small team. Two forms of learning are feasible here: evolutionary or Bayesian tuning of doctrine weights in a fast headless simulator, and a small "league" of scripted or doctrine variants plus exploiters used as an evaluation pool. Imitation from player replays is a later option once enough replays exist.

### Cited Findings
- AlphaStar's league grows as agents periodically add frozen copies of themselves. Main exploiters train against main agents, and league exploiters train against all past players. DeepMind describes the league as an extension of fictitious self-play to a population — [DeepMind blog, Oct 2019](https://deepmind.google/discover/blog/alphastar-grandmaster-level-in-starcraft-ii-using-multi-agent-reinforcement-learning/); [Vinyals et al., Nature 575 (2019)](https://www.nature.com/articles/s41586-019-1724-z) (known primary, not fetched this session)
- Exploiters exist to find weaknesses in the main agents, which forces the main agents to fix them — [UPenn summary of AlphaStar](https://www.seas.upenn.edu/~cis520/papers/RL_for_starcraft.pdf)
- TStarBot-X is an open-source study of making league training *efficient* in the full SC2 game. It still used very large compute — [TStarBot-X, arXiv 2011.13729](https://arxiv.org/pdf/2011.13729v1)
- AlphaStar Unplugged studies large-scale *offline* RL / imitation from human replays — [arXiv 2308.03526](https://arxiv.org/pdf/2308.03526)
- Portfolio Online Evolution combines script portfolios with evolutionary search — referenced in [AAAI/AIIDE 12955](https://cdn.aaai.org/ojs/12955/12955-52-16472-1-2-20201228.pdf)
- Recent work explores natural-language-driven tactical adaptation for SC2 agents (TacticCraft). It is relevant to authoring doctrine as text — [arXiv 2507.15618](https://arxiv.org/pdf/2507.15618)

### Inferences
- Feasible ladder for a small team:
  1. Fast headless deterministic simulator. The project already has deterministic sim and academy maps.
  2. Doctrine is a parameter vector of weights and thresholds. Tune it with CMA-ES or a simple GA against a *pool* of opponents (a mini-league: past best versions plus hand-written exploiters such as "gun rush" and "turtle").
  3. Add exploiter search: run the optimizer *against* the current best doctrine to find holes, then add the winners to the pool. This is the AlphaStar idea without neural nets.
  4. Only later, behaviour cloning from human replays to estimate priors (where humans put unseen groups) for determinization.
- Deep RL from scratch on a 10x20 grid is technically feasible (μRTS-scale RL papers exist). However, it yields opaque policies, which conflicts with player-authored, inspectable doctrine.

### Gaps
- No compute figures were verified for AlphaStar or TStarBot-X in this session. Check them in the Nature paper and the arXiv PDF.
- No source found on population-based training applied specifically to doctrine-parameter tuning.

## 5. Military simulation practice (CGF/OneSAF/JSAF, doctrinal templates, validation, Lanchester, DOE, significance)

### Takeaway
Military CGF encodes doctrine as composable, data-defined behaviours (OneSAF "behavior compositions" in XML) and verifies them against doctrine with formal test designs. Military analysts validate tactics by *data farming*: many simulation runs over designed experiments. Lanchester laws work as quick sanity models but have a mixed record against historical data.

### Cited Findings
- OneSAF behaviour composition is an XML file with metadata, inputs, outputs (for composite behaviours) and control definitions that set how a behaviour runs — [DTIC ADA501150](https://apps.dtic.mil/sti/tr/pdf/ADA501150.pdf)
- OneSAF composition allows task organizations to be built "with doctrinally correct behaviors" and equipment/sensor combinations. OneSAF was built as a product line — [Wittman, MITRE, OneSAF](https://www.mitre.org/sites/default/files/pdf/wittman_one_saf.pdf); [MITRE product-line paper](https://mitre.org/news-insights/publication/onesaf-product-line-approach-simulation-development)
- In 2005, PM OneSAF tasked TRAC-Monterey to develop quantitative and qualitative tests for OneSAF behaviour model verification — [OneSAF OOS Behavior Model Verification](https://www.academia.edu/18121618/OneSAF_Objective_System_OOS_Behavior_Model_Verification); [DTIC ADA488651](https://apps.dtic.mil/sti/pdfs/ADA488651.pdf)
- Semi-automated forces (SAF) are CGF in which entities have limited autonomy and humans direct them at a higher level. OneSAF supports both CGF and SAF — [NPS thesis / DTIC](https://apps.dtic.mil/sti/pdfs/ADA488651.pdf); [DOT&E FY2012 OneSAF](https://man.fas.org/dod-101/sys/land/wsh2012/268.pdf)
- Data farming (NPS SEED Center) combines simulation modelling, HPC, experimental design and analysis. Its stated goals are to understand the model, find robust policies, and compare alternatives — [SEED Center](https://nps.edu/web/seed/); [harvest.nps.edu](https://harvest.nps.edu); [User Guide to Simulation Experiments](https://harvest.nps.edu/papers/UserGuideSimExpts.pdf)
- SEED work has been applied to Navy campaign analysis (STORM) and other defence problems. Proceedings appear in *Scythe* — [Interfaces 2017](https://pubsonline.informs.org/doi/pdf/10.1287/inte.2017.0900); [Scythe](https://nps.edu/web/seed/scythe)
- Lanchester validation results are mixed:
  - Civil War data showed limited applicability — [Operations Research 14(5)](https://pubsonline.informs.org/doi/fpi/10.1287/opre.14.5.759)
  - For the Ardennes, neither the linear nor the square law fit (RAND) — [RAND EP19980204](https://www.rand.org/pubs/external_publications/EP19980204.html)
  - For Kursk, models fit considerably better when only engaged forces are counted (NPS) — [DTIC ADA391617](https://apps.dtic.mil/sti/pdfs/ADA391617.pdf)
  - For Iwo Jima, Engel's fit was good — [DTIC AD0741412](https://apps.dtic.mil/sti/pdfs/AD0741412.pdf)
- Davis, Blumenthal & Gaver (National Academies) argued that Lanchester equations are "largely irrelevant" to modern DoD modelling and that the *simulations* should be examined instead. Validation is also hampered by unknown attrition coefficients — [NAP 5869 App. H](https://www.nationalacademies.org/read/5869/chapter/19); [ORNL/OSTI 7196009](https://www.osti.gov/servlets/purl/7196009)

### Inferences
- KOMBAT should validate doctrines the way SEED does: define factors (doctrine parameters), use a space-filling design such as Latin hypercube or nearly-orthogonal designs from the SEED guide, run many seeds per design point across the map set, then fit a metamodel (logistic regression or a tree) of win probability on the factors. This tells players *which principles matter* and how they interact.
- Statistical significance: compare two doctrines with a paired design (same maps and seeds, swapped sides) and a binomial or sign test on wins. Around 400 games per pair gives about ±5 pp at a 95% CI (standard binomial arithmetic: 1.96·sqrt(0.25/400) ≈ 0.049). Use sequential testing (SPRT, as in chess engine testing) to stop early.
- Lanchester is useful only as a sanity check that group strength scales sensibly (square law vs linear law depending on whether fire is aimed or area). Its validation record does not justify using it as the AI's combat predictor. Use the game's own deterministic simulator instead.

### Gaps
- No public detail found on JSAF doctrinal templates or on how OneSAF behaviours are authored in practice beyond the XML description.
- No primary source found on specific army procedures for statistical significance in combat experimentation. The SEED User Guide is the best lead.

## 6. Doctrine as editable data in commercial games (orders, triggers/conditions, phases; player-authored AI)

### Takeaway
Two proven UI patterns exist. The first is a prioritised condition→action list (FFXII gambits, Dragon Age tactics, Gladiabots), which is accessible and matches the "8 orders per 10 s" cadence. The second is Trigger–Condition–Action events plus scripting with per-unit inherited doctrine settings (Command: Modern Operations), which is powerful for scenario and phase logic. KOMBAT can combine both: inherited doctrine parameters (brigade → battalion → group) plus a gambit-like rule list per agent plus phase triggers.

### Cited Findings
- FFXII gambits: each gambit pairs a condition with an action, and list order sets priority. Players buy new gambits and unlock slots through progression. Commentators call it a "programming-lite" if/then system — [StrategyWiki](https://strategywiki.org/wiki/Final_Fantasy_XII/Gambits); [PC Gamer](https://www.pcgamer.com/games/final-fantasy/turn-based-rpgs-are-officially-back-in-fashion-but-i-want-more-its-time-for-modern-developers-to-take-another-pass-at-ff12s-gambit-system)
- Gladiabots: players build a robot squad's AI with a visual condition/action system that needs "no programming skills". The 2017 devlog added counting, health/shield, and distance-from-border conditions, selectors and filters — [itch.io](https://gfx47.itch.io/gladiabots); [devlog 10.3](https://gfx47.itch.io/gladiabots/devlog/11792/gladiabots-103-is-live); [wiki](https://wiki.gladiabots.com); [Game Developer, Gladiabots inception](https://gamedeveloper.com/design/gladiabots-inception)
- Command: Modern Operations: the Event Editor is a Triggers–Conditions–Actions system. The Lua API can create triggers, conditions, actions and events, and even custom combat AIs. `ScenEdit_SetDoctrine(selector, doctrine)` sets doctrine per object. New units inherit all doctrine settings by default. Doctrine/ROE includes targeting priority, and events can change operations tempo (e.g. sustained to surge) — [Command Lua API docs](https://commandlua.github.io/oldsite/index.html); [kriegsimulation blog](https://kriegsimulation.blogspot.com/2025/07/lua-scripting-in-command-modern.html); [Matrix forum](https://forums.matrixgames.com/viewtopic.php?p=4783213); [warfaresims v1.06](https://www.warfaresims.com/?p=3565)
- OneSAF uses XML behaviour compositions (see §5), which is the military analogue of editable doctrine data — [DTIC ADA501150](https://apps.dtic.mil/sti/tr/pdf/ADA501150.pdf)

### Inferences
- Proposed KOMBAT doctrine schema (data, versioned, per agent). The schema follows CMO-style inheritance (brigade → battalion → group), with overrides per level.
  - (a) Parameters: aggression, reserve %, risk tolerance vs artillery, min force ratio to attack, and gun-defence commitment.
  - (b) Prioritised rules: condition over sensed/belief state → order template (gambit style).
  - (c) Phases with entry/exit triggers (CMO TCA style), e.g. "Phase 2 begins when enemy gun located".
  - (d) HTN methods for compound tasks.
- Because rules are data, the same file drives both the in-game AI and the simulation test harness. Win-rate experiments (§5) can then report results per rule or parameter.

### Gaps
- No primary source fetched for Dragon Age: Origins tactics slots or Screeps. Both are widely known (Screeps uses JavaScript), but neither was verified this session.

## 7. Fair action-rate constraints (APM caps, reaction delay) and rating (Elo/TrueSkill)

### Takeaway
AlphaStar shows the standard approach: a monitoring layer caps actions per time window, imposes observation-to-action delays, and is tuned with professional players. Critics showed that peak/burst limits matter as much as averages. KOMBAT's target of about 8 orders/10 s should be enforced as a sliding-window budget plus a minimum reaction delay. Strength should be measured with Elo or TrueSkill over a fixed opponent pool.

### Cited Findings
- AlphaStar actions pass through a monitoring layer that limits action rate. Peak APM statistics were substantially lower than humans', and the limits were set with pro player TLO — [DeepMind blog](https://deepmind.google/discover/blog/alphastar-grandmaster-level-in-starcraft-ii-using-multi-agent-reinforcement-learning/)
- AlphaStar's limit was about 22 non-duplicate actions per 5 s window, and the agent could spend that budget unevenly within the window. The paper's figure labels show a requested delay of about 200 ms, and the agent also faces network and processing latency — [Wikipedia AlphaStar](https://en.wikipedia.org/wiki/AlphaStar_(software)); [dvhardware](https://www.dvhardware.net/article71850.html); [UPenn copy of paper](https://www.seas.upenn.edu/~cis520/papers/RL_for_starcraft.pdf)
- Critics argued that the caps did not fully level the field. Spam-clicking learned from human replays reportedly led to cap changes, and comparing AI and human APM is inherently hard because human APM includes redundant clicks — [AI Impacts](https://aiimpacts.org/?p=1980); [LessWrong](https://lesswrong.com/posts/f3iXyQurcpwJfZTE9); [LessWrong "did AlphaStar just click faster"](https://www.lesswrong.com/posts/du8qqfgQz3ovBm26A/link-did-alphastar-just-click-faster)
- AlphaStar Unplugged describes throttling so the agent cannot issue too many actions per second — [arXiv 2308.03526](https://arxiv.org/pdf/2308.03526)
- TrueSkill is a Bayesian skill rating with mean and uncertainty per player, supporting teams and multiplayer — [Herbrich, Minka, Graepel, NIPS 2006](https://www.microsoft.com/en-us/research/publication/trueskilltm-a-bayesian-skill-rating-system/) (known primary, not fetched this session)

### Inferences
- KOMBAT fairness spec:
  - Sliding window of at most 8 orders per 10 s per side. Also cap bursts, e.g. at most 3 orders per 2 s, because AlphaStar critics showed bursts are where AI advantage hides.
  - Reaction delay of 200–300 ms from an observation becoming visible to it being usable by the AI, in line with AlphaStar's ~200 ms request.
  - Only *distinct* orders count, matching the "non-duplicate" rule.
  - The AI sees only what the fog of war shows.
- At the brigade level, decide whether the 9 battalion AIs *share* the brigadier's human-equivalent budget or each have their own. Since a human brigadier also only has about 8 orders/10 s, fairness suggests one shared budget that the brigadier allocates.
- Rating: maintain a fixed benchmark pool (scripted baselines, past AI versions, exploiters) and compute Elo/TrueSkill from paired matches. Report the win rate vs each pool member with CIs, not just one number, because RTS strength is non-transitive. That non-transitivity is why AlphaStar used a league.

### Gaps
- The often-quoted AlphaStar "~110 ms" figure was not confirmed. Only ~200 ms requested delay and the ~22 actions/5 s cap were found.
- No study found on the right order-rate cap for tactical (non-micro) games, so the 8/10 s target must be validated by playtesting.

## Recommended architecture (ranked by feasibility for a small team)

1. **Hierarchical doctrine-parameterised scripts + utility selection + influence maps (most feasible).**
   - Design: the brigadier issues intents (axis, objective, phase, reserve). Each battalion picks among doctrine scripts by utility score over influence/threat/belief maps. Groups execute with A* on terrain cost plus threat. Doctrine is JSON with inherited parameters, gambit-style rules and phase triggers.
   - Pros: cheap, deterministic, transparent, directly player-authorable, and easy to tune by GA/CMA-ES in headless sim.
   - Cons: brittle against novel counters, and strength is capped by script quality. It needs an exploiter loop to find holes.
   - Basis: Killzone layering, the gambit/TCA patterns, and influence-map practice (§1, §2, §6).
2. **Option 1 + portfolio search (PGS or NaiveMCTS) over doctrine scripts with single-belief determinization.**
   - Design: each battalion runs a 50–200 ms PGS over its portfolio in an abstract forward model of the deterministic sim, using a sampled enemy state. Orders are only issued when the script assignment changes, which respects the order budget.
   - Pros: large tactical strength gain shown in SparCraft/μRTS, while still using doctrine-defined building blocks, and it adapts to the actual situation.
   - Cons: needs a fast copyable sim state in TS. Determinization can "cheat-think" by being overconfident about sampled positions. Cost is CPU per battalion × 9 at the brigade level, which may need a Worker or server.
   - Basis: §3.
3. **HTN planner for doctrine methods at battalion level, with portfolio search or utility at execution.**
   - Pros: the most faithful encoding of written doctrine ("attack = fix + flank + assault") and readable plans for after-battle reports.
   - Cons: more engineering (method editor, replanning). Plan validity under fog needs monitoring and repair.
   - Basis: Killzone, Decima, HTN plan reuse.
4. **Evolutionary / league tuning of doctrine parameters (complements 1–3, not standalone).**
   - Design: a mini-league of past bests plus hand-written exploiters plus evolved exploiters. A SEED-style DOE plus paired-seed significance testing reports which principles win.
   - Pros: modest compute (thousands of headless games on a laptop), and it answers "which doctrines are effective".
   - Cons: results can overfit the map set and the pool.
5. **Deep RL self-play / imitation (least feasible now).**
   - Pros: potentially the strongest play, and it can find non-obvious tactics.
   - Cons: opaque, hard to make doctrine-driven or editable, large compute (AlphaStar/TStarBot-X scale for full RTS, though a 10x20 grid is much smaller), and needs a replay corpus for imitation.
   - Best used later as an *exploiter* to stress-test authored doctrines rather than as the shipped commander.
