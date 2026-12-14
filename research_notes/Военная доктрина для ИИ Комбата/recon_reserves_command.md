# Reconnaissance & Security, Reserves, Tempo, Deception and Echelonment of Command: doctrine notes for battalion and brigade AI commanders

Scope: doctrinal principles that can be turned into rules for AI commanders in a real-time tactical game (10x20 cell grid = 5x10 km, fog of war, terrain observation/concealment, infantry groups, one artillery gun per side, and capturing the enemy gun wins). It has two command levels: a brigadier distributing reserves across 9 battalion sectors, and the battalion commanders.

Source-access caveat: the primary PDFs of FM 3-98, FM 3-90 (2001 globalsecurity mirror, HTTP 403) and FM 100-2-1 (irp.fas.org) did not render through the fetch tool. Doctrinal wording therefore comes from secondary summaries in search results and from fetched articles. Where I list a doctrinal item I could not verify in fetched text, it is flagged in Gaps.

---

## 1. Reconnaissance fundamentals, recon-pull vs command-push, counter-recon and screening, how much force to commit to recon

### Takeaway
US doctrine treats reconnaissance as continuous. It is oriented on a stated objective, reports fast, gains contact and then keeps it, and develops the situation by a fixed drill: deploy and report, evaluate, choose a course of action, execute. "Recon-pull" (recon finds the weak spots and gaps, and the main body follows them) is preferred when the enemy picture is uncertain. "Push" is used to confirm a plan that already exists. In Ukraine 2025 the reconnaissance fight starts as a battle against the enemy's reconnaissance (counter-ISR) before any manoeuvre.

### Cited Findings
- The FM 3-90 (2001) reconnaissance chapter lists the fundamentals as including: report information rapidly, retain freedom of maneuver, gain and maintain enemy contact, and develop the situation rapidly. When the objective is to find an enemy force, terrain reconnaissance should be limited to what is needed to find the enemy and develop the situation ("orient on the objective"). — [FM 3-90 ch.13, GlobalSecurity mirror (via search summary)](https://www.globalsecurity.org/military/library/policy/army/fm/3-90/ch13.htm)
- "Contact" ranges from an initial sighting during surveillance up to close combat. Gaining it reduces the threat's ability to achieve surprise. Once gained, contact should be kept unless the commander authorizes breaking it. — [DTIC FM 3-98 study guide (search summary)](https://apps.dtic.mil/sti/tr/pdf/AD1024484.pdf); [FM 3-98 (2015), irp.fas.org](https://irp.fas.org/doddir/army/fm3-98.pdf)
- "Develop the situation rapidly" is executed as actions on contact: deploy and report, evaluate and develop the situation, choose a course of action, execute. These battle drills keep tempo up and deny the threat the initiative. — [DTIC AD1024484 (search summary)](https://apps.dtic.mil/sti/tr/pdf/AD1024484.pdf)
- FM 3-90 (May 2023) has a subsection "Reconnaissance-Pull Versus Reconnaissance-Push". Reconnaissance pull is described as reconnaissance that determines which routes are suitable for maneuver, where the enemy is strong and weak, and where gaps exist. It draws the main body along the path of least resistance. — [Tactical Notebook, "Reconnaissance Pull"](https://tacticalnotebook.substack.com/p/reconnaissance-pull)
- FM 3-98 (as quoted by RealClearDefense): pull builds understanding of enemy weaknesses in order to position the main body. Push is used when commanders already understand the environment and need to confirm or deny planning assumptions. — [RealClearDefense, "Reconnaissance Pull in the Offense"](https://www.realcleardefense.com/land-warfare/articles/reconnaissance-pull-in-the-offense-a-mexican-american-war-case-study-2019-11-27)
- The term "recon pull" is used inconsistently in the literature. Some sources describe it simply as information from recon guiding friendly force activities. — [Tactical Notebook](https://tacticalnotebook.substack.com/p/reconnaissance-pull)
- Ukraine (Aug 2025 observations): ISR UAVs are the most transformative element. Real-time feeds support fires and manoeuvre planning. ISR UAVs are lost in "moderate numbers" to interception, and weather and wind reduce endurance, which opens short-lived gaps in enemy ISR coverage. — [Watling, RUSI, "Emergent Approaches to Combined Arms Manoeuvre in Ukraine", 23 Oct 2025](https://www.rusi.org/explore-our-research/publications/insights-papers/emergent-approaches-combined-arms-manoeuvre-ukraine)
- Ukraine 2025: the "survey" phase of a sector attack must begin with a battle against enemy reconnaissance, because enemy air defence shoots down survey UAVs and kills operators. ELINT is the most reliable passive way to track enemy positions and UAVs. — [RUSI, Watling 2025](https://www.rusi.org/explore-our-research/publications/insights-papers/emergent-approaches-combined-arms-manoeuvre-ukraine)
- Ukraine 2025: Russian forces (as of Aug 2025) use UAVs to find EW positions, radars, command posts, UAV pilots and artillery, and then strike them. Reconnaissance is directed first at the enemy's sensors and fires. — [RUSI, Watling 2025](https://www.rusi.org/explore-our-research/publications/insights-papers/emergent-approaches-combined-arms-manoeuvre-ukraine)
- By late 2023 the front was reported as so "transparent" that almost any troop concentration larger than a platoon was swiftly spotted and shelled. This is a secondary summary of a RUSI study. — [Forces News summary of RUSI study](https://www.forcesnews.com/ukraine/ukraines-battlefield-evolving-and-new-report-outlines-learnings-uk)

### Inferences
- Recon in the game should be an always-on task with a declared objective (find enemy gun / find enemy main group / clear route). It is not an idle "explore fog" routine.
- Recon-pull suits the game well. The fog-of-war map with a strong/weak/gap overlay should drive where the battalion's main effort goes. Push applies when the AI already has a plan (for example, a known gun location) and only needs to confirm it.
- The Ukraine lesson implies that killing enemy scouts or observers (counter-recon) should come before or alongside the main effort. Blinding the enemy is a phase, not a side effect.
- A "platoon-sized concentration gets shelled" rule translates directly into an artillery targeting threshold. Concentrations above N infantry groups in an observed cell are priority targets for the single gun.

### Gaps
- I could not retrieve verbatim FM 3-98 text. The full doctrinal list of seven recon fundamentals is: ensure continuous reconnaissance; do not keep reconnaissance assets in reserve; orient on the reconnaissance objective; report information rapidly and accurately; retain freedom of maneuver; gain and maintain enemy contact; develop the situation rapidly. Only the last four plus "orient on objective" were confirmed via search summaries. "Continuous recon" and "do not keep recon assets in reserve" come from training knowledge and are unverified in fetched text.
- Security fundamentals and the screen/guard/cover distinctions (FM 3-98) were not retrieved. Treat them as unverified: a screen gives early warning with minimal combat, a guard fights to gain time, and a cover is a self-contained force.
- No doctrinal numeric "share of force for recon" was found. A battalion typically has one scout platoon, but that is not sourced here.

---

## 2. Reserves: purpose, size, positioning, commitment, reconstitution, Soviet second echelon vs Western reserve

### Takeaway
A reserve is the part of the force withheld at the start so it is available for a decisive movement. Its size scales with uncertainty: more uncertainty means a bigger reserve, roughly 1/4 to 1/3 of the force for a movement to contact. At brigade level it is typically one company to a battalion-minus. Commitment is the commander's decision, made in advance against tracked triggers. The two purposes are exploiting success or blocking a penetration. A committed unit is no longer a reserve. Soviet practice separated a pre-planned second echelon (to sustain momentum) from a smaller contingency reserve.

### Cited Findings
- Definition: a reserve is "that portion of a body of troops that is withheld from action at the beginning of an engagement, to be available for a decisive movement." — [ADP 3-90 (via search summary)](https://irp.fas.org/doddir/army/adp3_90.pdf)
- Size is relative to the commander's uncertainty about enemy capabilities and intentions. "The more uncertainty that exists, the larger the reserve." — [FM 3-90 (2001) ch.8 Area Defense, GlobalSecurity (search summary)](https://www.globalsecurity.org/military/library/policy/army/fm/3-90/ch8.htm)
- Rule of thumb: for a movement to contact the reserve can be "between a 1/4 to a 1/3 of your force". A deliberate attack needs a smaller reserve than a hasty attack because more is known. In the defense, more knowledge of the enemy and fewer enemy options mean a smaller reserve. The overriding rule is that it "must be lethal enough" for its likely tasks. — [Armchair General, "Tactics 101: The Reserve"](https://armchairgeneral.com/tactics-101-the-reserve.htm/2)
- Brigade level: FM 3-96 assumes a BCT reserve is "usually a company or battalion-minus sized element". At NTC Rotation 24-02 the brigade reserve was one tank company plus its fire-support and maintenance teams. — [1LT Leo Li, "BCT Armor Reserve", ARMOR Fall 2024 / army.mil 12 Feb 2025](https://www.army.mil/article/283006/bct_armor_reserve_an_approach_to_large_scale_combat_operations)
- Commitment authority and triggers: the commander decides when and where to commit. Triggers are part of the commander's critical information requirements and are tracked and reported. The decision must be made early enough for the reserve to arrive in time. — [Armchair General](https://armchairgeneral.com/tactics-101-the-reserve.htm/2)
- Commit-the-reserve situations: against an enemy who is culminating (finish him) or succeeding (halt momentum); to reinforce a fading unit at a critical location; to add power after local success; to answer a flank threat from a collapsing neighbor. — [Armchair General](https://armchairgeneral.com/tactics-101-the-reserve.htm/2)
- In the defense the reserve may be committed to "restore the integrity of the defense by blocking an enemy penetration or reinforcing fires into an engagement area". — [FM 3-90 (2001) ch.8 (search summary)](https://www.globalsecurity.org/military/library/policy/army/fm/3-90/ch8.htm)
- A committed unit cannot double as the reserve. It has probably lost combat power and may be decisively engaged, so it will be incapable of acting at the decisive point. — [Armchair General](https://armchairgeneral.com/tactics-101-the-reserve.htm/2)
- Reserve security: the enemy should not learn the reserve's location, timing or destination. If he knows two or more of these, he can stop the commitment with air and indirect fire. — [Armchair General](https://armchairgeneral.com/tactics-101-the-reserve.htm/2)
- Positioning (NTC 2024): pre-plan displacement locations per phase, like artillery position areas, so higher and adjacent units know where the reserve is. Camouflage it. The reserve must be ready to support "any battalion objective, or even a new objective created by circumstance". When activated, its fire support jumps to the top of priority of fires, ranked below only the unit making the brigade's decisive operation. — [Li, army.mil 2025](https://www.army.mil/article/283006/bct_armor_reserve_an_approach_to_large_scale_combat_operations)
- Activation authority sits with the BCT commander. The reserve company commander monitors brigade channels when activation is likely. — [Li, army.mil 2025](https://www.army.mil/article/283006/bct_armor_reserve_an_approach_to_large_scale_combat_operations)
- Soviet echelonment: attack formations were usually built as a first echelon, a second echelon and a reserve. The stated purpose of multiple echelons was "to maintain the momentum of the advance". The "classical" model was adapted to the situation. — [Reagan Library, "Soviet Army Echelonment" (USAF concept paper)](https://www.reaganlibrary.gov/public/digitallibrary/smof/nsc-politicalandmilitaryaffairs/fortierd/R20/Soviet-Army-Echelonment-USAF.pdf)
- A DTIC document (poor OCR, low confidence) suggests the second echelon differs from the reserve mainly in having pre-assigned missions and time to prepare and coordinate before commitment. The reserve is for unforeseen contingencies. — [DTIC ADA112637](https://apps.dtic.mil/sti/pdfs/ADA112637.pdf)
- Ukraine 2025: recruitment shortfalls plus a defensive posture leave most units fixed on the line, with little ability to rotate. Reinforcing under-strength units consumes the personnel that could otherwise form reserves. In the attack, fresh infantry relieve assault troops during consolidation. — [RUSI, Watling 2025](https://www.rusi.org/explore-our-research/publications/insights-papers/emergent-approaches-combined-arms-manoeuvre-ukraine)
- Ukraine 2025: drones and loitering munitions strike reserves while they move, which demands camouflage and counter-UAS for the reserve. — [Li, army.mil 2025](https://www.army.mil/article/283006/bct_armor_reserve_an_approach_to_large_scale_combat_operations)

### Inferences
- Reserve fraction can be a function of uncertainty, for example the share of the enemy force not currently observed. Range: about 15% when the picture is clear and the defense is deliberate, up to about 33% in a movement to contact or under a blind fog.
- The "dribbling reserves" failure (Ukraine: plugging holes consumes the reserve) is a good negative behaviour to avoid. The brigadier should refuse routine reinforcement requests that are not tied to a trigger.
- Soviet vs Western: second echelon = planned commitment against the point of success, with a known axis. Reserve = flexible and unplanned. A game AI can have both: a "planned follow-on" group with an assigned axis plus a "contingency" group.
- Reconstitution: once the reserve is committed, the doctrinal logic (a committed unit is not a reserve) implies a new reserve must be designated, either pulled from a quiet sector or formed from the relieved unit.

### Gaps
- No sourced "never commit the last reserve" maxim was found. The Armchair General page did not cover it in the fetched excerpt. Treat it as folklore unless sourced. A common counter-view (also unsourced here) is that an uncommitted reserve at defeat is wasted.
- "One company per battalion" is not confirmed as doctrine. Only the brigade figure (company to battalion-minus, FM 3-96 via Li) is sourced.
- Reconstitution doctrine (designating a new reserve) was not found in fetched text.
- FM 100-2-1 text on regimental/battalion second echelons and the relative sizes of echelons against strong vs weak defenses could not be read (PDF did not render).

---

## 3. Tempo and decision cycles: OODA, mission command, commander's intent, fewer-but-better decisions, synchronization

### Takeaway
Boyd's OODA idea is often reduced to "the faster loop wins". Boyd himself and later scholarship stress orientation (a correct picture), timing relative to the enemy, and ambiguity imposed on the enemy. Mission command (ADP 6-0, 2019) has seven principles, including commander's intent and disciplined initiative. These let subordinates act fast inside limits without waiting for orders. This is the doctrinal basis for "fewer, better decisions from above, many local decisions below".

### Cited Findings
- Boyd's "Patterns of Conflict" (first presented 1976) argued the key to success was disrupting the enemy's observe-orient-decide-act cycle. — [Wikipedia, Patterns of Conflict](https://en.wikipedia.com/wiki/Patterns_of_Conflict); full briefing text: [Boyd, A Discourse on Winning and Losing, Air University Press](https://www.airuniversity.af.edu/Portals/10/AUPress/Books/B_0151_Boyd_Discourse_Winning_Losing.pdf)
- Boyd emphasized maintaining orientation under menace and uncertainty, and using deception and ambiguity to affect the adversary's orientation. Getting "inside the cycle" means superior orientation, not just a faster cycle. — [SAGE Encyclopedia of Military Science, "OODA"](https://sk.sagepub.com/ency/edvol/embed/encyclopedia-of-military-science/chpt/ooda-observe-orient-decide-act)
- Interrupting the opponent's loop involves acting at the right time as much as acting faster. Tempo has two parts: rate of activity (speed) and rhythm relative to the enemy (timing). — [Canada DND, "The OODA Loop and the Half-Beat", Nov 2023](https://www.canada.ca/en/department-national-defence/maple-leaf/defence/2023/11/ooda-loop-halfbeat.html)
- Uncertainty and doubt reduce the speed and quality of decision-making by slowing orientation, so orientation is the main target of disruption. — [Price, MCU Journal of Advanced Military Studies 14-1, 2023](https://www.usmcu.edu/Outreach/Marine-Corps-University-Press/MCU-Journal/JAMS-vol-14-no-1/Colonel-John-Boyds-Thoughts-on-Disruption/)
- Boyd's work is often over-simplified to "the shorter OODA loop always wins". — [INFORMS Analytics, 2010](https://pubsonline.informs.org/do/10.1287/LYTX.2010.06.05/full/)
- ADP 6-0 (2019) lists seven mission-command principles: competence, trust, shared understanding, mission orders, commander's intent, disciplined initiative, and risk acceptance. — [army.mil, "Combined Arms Center launches new mission command doctrine"](https://www.army.mil/article/225414/combined_arms_center_launches_new_mission_command_doctrine); [ADP 6-0 (irp.fas.org)](https://irp.fas.org/doddir/army/adp6_0.pdf)
- The 2012 ADP 6-0 defined mission command as the commander's use of mission orders to enable disciplined initiative within the commander's intent. — [ADP 6-0 (2012), UNT web archive](https://webarchive.library.unt.edu/web/20130213211329/http:/armypubs.army.mil/doctrine/DR_pubs/dr_a/pdf/adp6_0_new.pdf)
- Commanders must give clear intent with well-defined left and right limits so subordinates can decide and exercise disciplined initiative. — [army.mil, "Understanding mission command"](https://www.army.mil/article/106872/Understanding_mission_command); [DTIC, "Mission Command: The Need for Disciplined Initiative"](https://apps.dtic.mil/sti/html/trecms/AD1158686/index.html)
- Synchronization (Ukraine 2025): EW must be deconflicted with friendly communications down to platoon level, or fratricide can make operations fail. Ukrainian sector attacks run as informal phases: survey, isolate, degrade, fix, suppress, close and destroy, consolidate. The first three phases take 24-48 h each, and the whole attack 5-10 days. — [RUSI, Watling 2025](https://www.rusi.org/explore-our-research/publications/insights-papers/emergent-approaches-combined-arms-manoeuvre-ukraine)

### Inferences
- For the game AI, "tempo" should be modelled as decision quality × timing, not raw APM. A commander that re-plans every tick thrashes. A commander that re-plans on events (new contact, trigger hit, culmination) inside a stable intent is closer to doctrine.
- Mission command maps onto a two-level architecture. The brigadier issues intent (main effort sector, task, limits, reserve priority). Battalion AIs act autonomously inside those limits and report. They escalate only when a limit would be breached.
- Attacking enemy orientation corresponds in the game to denying observation (killing scouts, using concealment) and creating ambiguity (feints). This links to Q1 and Q4.

### Gaps
- No quantitative evidence was found that fewer decisions outperform more decisions. The argument rests on Boyd's orientation emphasis and mission-command doctrine, not measured data.
- I did not retrieve Auftragstaktik historical sources (Moltke, Prussian/German practice). The concept is covered here only through US mission command.

---

## 4. Deception and maskirovka: feints, demonstrations, ruses, concealment of the main effort, effect on enemy reserves

### Takeaway
Soviet maskirovka was a broad concept covering camouflage, concealment, misinformation, OPSEC and active deception at every level. Its aim was to delay enemy decisions and misdirect the commitment of enemy forces. The tactical level (battalion to division) concentrated on concealment. Ukraine 2022 shows the modern payoff: signalling an offensive on one axis (Kherson) drew Russian forces there and hollowed out the real axis (Kharkiv). Whether the Kherson effort was a deliberate feint is disputed.

### Cited Findings
- Glantz summarizes Soviet doctrine as involving both active and passive deception and surprise, with deception permeating all levels of war. — [Wikipedia, Russian military deception (citing Glantz)](https://en.wikipedia.org/wiki/Russian_military_deception)
- Maskirovka in the full sense covers camouflage, concealment, cover, misinformation and operations security, as well as deception. — [DTIC ADA165980](https://apps.dtic.mil/sti/pdfs/ADA165980.pdf)
- Levels: at the tactical level, battalion through division conducted deception mostly through concealment. Armies and fronts made operational maskirovka plans. The Stavka/General Staff handled strategic deception. — [DTIC 1985 study (search summary)](https://apps.dtic.mil/sti/pdfs/ADA165980.pdf)
- The 1924 Soviet directive's principles for operational deception (per Glantz) were activity, naturalness, diversity and continuity, including secrecy and imitation. — [Wikipedia, Russian military deception](https://en.wikipedia.org/wiki/Russian_military_deception)
- Purpose: to disorient enemy estimates and conceal true intentions, delaying enemy decisions and misdirecting his attention and commitment of forces. — [DTIC (Army study, search summary)](https://apps.dtic.mil/sti/pdfs/ADA211726.pdf)
- Surprise was achieved at Stalingrad, Kursk and Bagration despite very large force concentrations. — [Wikipedia, Russian military deception](https://en.wikipedia.org/wiki/Russian_military_deception)
- Ukraine, Jul-Aug 2022: Ukraine publicly signalled a Kherson counteroffensive, Russia moved units south, and the Kharkiv attack (from 6 Sep 2022) caught Russia unprepared. — [Al Jazeera, 10 Sep 2022](https://www.aljazeera.com/news/2022/9/10/analysis-russia-caught-out-by-ukraines-double-offensive); [RFE/RL](https://rferl.org/a/ukraine-counteroffensive-russian-soldiers-deceived-/32037693.html)
- Shifting personnel and equipment south weakened Russian defences around Kharkiv. — [Australian Army Cove, "Ukrainian Kharkiv counter-offensive and information operations"](https://cove.army.gov.au/article/ukrainian-kharkiv-counter-offensive-and-information-operations)
- Ukraine led the Kharkiv attack with few tanks to suggest it was itself a feint. Deception was layered on both axes. — [MWI West Point, "The Kherson Ruse"](https://mwi.westpoint.edu/the-kherson-ruse-ukraine-and-the-art-of-military-deception/)
- The plan drove deep from an unexpected direction, cutting Russian forces off from reserves across the border. — [Stars and Stripes (WaPo), 29 Dec 2022](https://www.stripes.com/theaters/europe/2022-12-29/inside-ukrainian-counteroffensive-war-8577177.html)
- Contested: ISW/Kyiv Post assessed at the time that there was "no basis" to call the Kherson offensive merely a feint. — [Kyiv Post / ISW key takeaways](https://kyivpost.com/post/1320)
- A modern limit on deception: pervasive sensors make surprise difficult (2025). — [RUSI, Watling 2025](https://www.rusi.org/explore-our-research/publications/insights-papers/emergent-approaches-combined-arms-manoeuvre-ukraine)

### Inferences
- Kherson/Kharkiv shows that the most effective "feint" is a real, credible effort that the enemy must answer. In the game, a feint needs enough mass and real fire to trigger the enemy AI's reserve-commitment logic, or it will be ignored.
- Enemy reserve commitment is the target. Deception succeeds if it gets the enemy brigadier to commit reserves (or move the gun) to the wrong sector before the main effort is revealed.
- Under transparency, concealment of the main effort works best through terrain/forest cells, dispersion below the "shelled" threshold, and late massing.
- Defensive counter-rule: an AI that is the target of deception should hold reserves until a second confirming indicator appears. Armchair General's point about the enemy knowing 2 of 3 reserve facts applies symmetrically.

### Gaps
- No source quantifying how much force a feint should use was found.
- Doctrinal US definitions of feint vs demonstration (a feint makes contact, a demonstration does not) were not retrieved in fetched text. They come from training knowledge only.

---

## 5. Echelonment of command: brigade vs battalion decisions, boundaries and seams, adjacent coordination

### Takeaway
Doctrine places reserve activation, priority of fires and the decisive-operation designation at brigade. Battalions execute within intent and own local manoeuvre and contact drills. In Ukraine C2 responsibility has shifted down one echelon, and brigades now coordinate a wider set of arms. Attackers deliberately move along unit seams, and seams fail through poor reporting between neighbours. Lateral reporting is therefore a core brigade coordination duty.

### Cited Findings
- The BCT commander activates the brigade reserve. The reserve must be able to support any battalion objective. On activation its fires outrank all units except the one conducting the brigade's decisive operation. — [Li, army.mil 2025](https://www.army.mil/article/283006/bct_armor_reserve_an_approach_to_large_scale_combat_operations)
- Reserve commitment triggers include a flank threat from a collapsing neighbour, which is an adjacent-unit coordination trigger. — [Armchair General](https://armchairgeneral.com/tactics-101-the-reserve.htm/2)
- Ukraine 2025: brigade HQs exercise C2 over a wider set of arms, and that responsibility has moved down one echelon. A company-level operation may need a whole battalion's support assets. — [RUSI, Watling 2025](https://www.rusi.org/explore-our-research/publications/insights-papers/emergent-approaches-combined-arms-manoeuvre-ukraine)
- Ukraine 2025: Russian infiltration groups typically number 2-5 personnel. Russian advance groups use buggies, bikes and sometimes armour along unit seams. — [RUSI, Watling 2025](https://www.rusi.org/explore-our-research/publications/insights-papers/emergent-approaches-combined-arms-manoeuvre-ukraine)
- Ukraine 2025: from June 2025 Russian forces shifted from attritional infantry assaults to infiltration tactics, along with false flag-raising claims. This enabled faster advance at high casualty rates for small gains. — [ISW / Critical Threats, Dec 2025 assessment](https://www.criticalthreats.org/analysis/ukraine-invasion-updates-december-2025)
- Ukraine 2025: infantry moved forward in groups of 2-3, or alone, to seep between Ukrainian positions. During the Aug 2025 Dobropillia breakthrough, the situation was often not reported truthfully by commanders, either up the chain or to neighbouring units. — [Kyiv Independent, Dobropillia analysis](https://kyivindependent.com/analysis-clean-up-of-dobropillia-breakthrough-nears-final-phase-but-larger-concerns-remain)
- Ukrainian adaptation: anti-infantry barriers and detection/elimination protocols for small units. — [Yahoo/BI on Ukrainian counter-infiltration](https://www.yahoo.com/news/articles/ukrainian-forces-small-russian-infiltration-131256065.html)
- Ukraine 2026: both sides were reported to be sending assault groups deep behind enemy lines, blurring the front line. — [Meduza, 20 Aug 2026](https://meduza.io/en/feature/2026/08/20/russia-and-ukraine-are-sending-assault-groups-deep-behind-enemy-lines-blurring-the-front-line)
- Ukraine 2025: artillery pieces operate individually and fire no more than about 10 rounds before risking detection. Ukraine has built an attrition belt of about 30 km. Most FPV kills occur within 3 km either side of the forward line. — [RUSI, Watling 2025](https://www.rusi.org/explore-our-research/publications/insights-papers/emergent-approaches-combined-arms-manoeuvre-ukraine)

### Inferences
- Brigade-level decisions: main effort sector, reserve size/position/commitment, priority of the single gun's fires (if brigade-controlled), boundary assignment and ownership of seams.
- Battalion-level decisions: local recon, contact drills, dispersion, positioning inside the sector, local counterattack with its own small reserve, and reporting.
- A seam (cells on the boundary between two battalion sectors) needs explicit ownership. One battalion must be responsible, or the brigade must cover it with observation. Otherwise both sides assume the other covers it.
- The "10 rounds then displace" rule maps directly onto the single gun: fire a burst, then move, or be counter-located. Gun survivability is the win condition, so this matters a lot.

### Gaps
- Formal doctrinal definitions of boundaries and seams, and the US rule that the unit on the left/right is responsible for coordinating, were not found in fetched sources.
- No source gave a clean decision-rights matrix (brigade vs battalion). The split above is inferred from the reserve and fires examples.

---

## Candidate game rules

Mapping each principle to concrete, testable AI behaviour. Thresholds are design starting points (tunable), not doctrinal numbers unless cited above.

### Battalion commander (one sector, roughly 1/9 of the map)
1. **Continuous recon (Q1).** At least one infantry group (or observer) is always assigned to the recon task with an explicit objective: `find_enemy_gun` / `find_enemy_main` / `check_route`. Test: over any 60 s window, recon assignment ≥ 1 unless the sector has no units left.
2. **Orient on the objective.** Recon movement scores cells by information value toward the current objective, not by plain fog coverage. Test: recon path length to the objective is shorter than a random-explore baseline.
3. **Report fast.** A new contact is pushed to brigade within 1 decision tick. Contacts near a seam (within 1 cell of the boundary) are also pushed to the adjacent battalion. Test: lateral-report latency ≤ 1 tick; a neighbour reacts to a seam infiltration.
4. **Gain and maintain contact.** Once a contact is made, the observer does not voluntarily break line-of-sight unless brigade authorizes it or it would be destroyed. Test: contact persistence time vs a baseline.
5. **Develop the situation drill.** On contact: (a) deploy to cover/concealment, (b) report, (c) evaluate the enemy size vs own, (d) pick one of {fix, bypass, attack, withdraw}, (e) execute. Test: the state machine always passes through `report` before `commit`.
6. **Recon-pull.** When the enemy picture is uncertain (< X% of estimated enemy observed), the main effort axis is chosen as the lowest-observed-enemy-strength route found by recon. When the picture is clear, switch to "push": a fixed plan with recon confirming. Test: axis choice correlates with recon-reported gaps.
7. **Counter-recon first.** Enemy observers/scouts seen in the sector get top targeting priority for local fire before the main assault begins. Test: enemy scouts killed before main-effort launch is above baseline.
8. **Dispersion threshold.** Never stack more than N groups in one observed cell (Ukraine: about platoon+ concentrations get shelled). Mass only in concealed cells, or in the final approach. Test: average stack size in enemy-observed cells ≤ N.
9. **Local reserve.** Keep roughly 1 group out of every 3-4 uncommitted. Its size scales up with uncertainty. Commit it only on a listed trigger: enemy penetration, local success to exploit, or neighbour flank collapse. Test: the local reserve is not used for routine line-filling.
10. **Act within intent.** The battalion does not wait for orders to react. It acts autonomously within the brigade's limits (sector boundary, task, no-go cells) and escalates only on a limit breach. Test: reaction time to contact is independent of brigade tick rate.
11. **Gun discipline (if battalion has fire control).** Fire a burst of ≤ K rounds, then relocate the gun, because counter-battery follows observation. Test: gun survival time vs a "park-and-fire" baseline.
12. **Decision cadence.** Re-plan on events (contact, trigger, culmination, intent change), not every tick. Add a minimum dwell time before reversing an order. Test: order reversals per minute stay below a threshold, with no oscillation.

### Brigadier (9 battalion sectors, reserve distribution)
1. **Intent, not micromanagement (Q3).** The brigadier issues a per-battalion task (attack / fix / defend / screen), sector limits, the main effort designation and reserve priority. It does not issue per-unit moves. Test: brigade orders per minute stay low, while battalion actions per minute stay high.
2. **One main effort.** Exactly one sector (or two adjacent) is the main effort at a time. It gets priority of fires and the first claim on the reserve. Test: the main effort is never split across non-adjacent sectors.
3. **Reserve sizing by uncertainty (Q2).** Brigade reserve = clamp(base 15% + 20% × fraction_of_enemy_unlocated, 15%, 35%) of the brigade's infantry. Doctrine: more uncertainty means a bigger reserve; 1/4-1/3 in a movement to contact; company to battalion-minus at brigade. Test: reserve fraction rises when enemy observation drops.
4. **Central, concealed reserve positioning.** Place the reserve in concealed cells from which it can reach any of ≥ 6/9 sectors within T seconds. Pre-plan alternate positions per phase. Test: the reserve stays out of enemy observation more than X% of the time, and its reach covers the main effort plus its neighbours.
5. **Trigger-based commitment.** Commit only on: (a) enemy penetration of depth ≥ D in any sector, (b) main-effort success that is ready to exploit, (c) a sector collapse that threatens a neighbour's flank, or (d) the enemy gun located within reach. Test: no reserve commitment without a logged trigger.
6. **Commit to exploit rather than reinforce failure.** This follows the Soviet second-echelon logic: commit toward the point of success. When both a success and a penetration trigger fire, prefer exploitation unless the penetration threatens your own gun. Test: commitment direction when two triggers fire together.
7. **Reconstitute.** Immediately after committing the reserve, designate a new one, at ≥ 50% of the old size where possible, from the quietest sector or from relieved troops. Test: time-with-zero-reserve is bounded.
8. **Don't dribble.** Refuse reinforcement requests below a threshold size (no single-group drip-feeding). Ukraine shows that plugging holes consumes the reserve. Test: reserve commitments come in ≥ M-group packets.
9. **Seam ownership (Q5).** Each boundary has a designated owner battalion. The brigade watches seam cells and treats a contact in a seam as a priority report. Test: a seam infiltration triggers a response from the owner within T seconds. Compare against an ablation with no owner.
10. **Synchronization.** Supporting attacks or fixes in adjacent sectors start at least Δt before the main effort, so they draw enemy reserves first. The gun's fires are deconflicted so they do not land on friendly cells. Test: enemy reserve movement toward supporting sectors before the main-effort launch.
11. **Deception (Q4).** At least one supporting sector runs a credible feint: real fire and enough mass to trip the enemy's commitment threshold. The main effort masses late in concealed cells. Success metric: enemy reserve committed to the wrong sector before the main effort is revealed.
12. **Counter-deception.** Do not commit the reserve on a single indicator. Require two independent confirmations (two observers, or contact plus a strength estimate) unless your own gun is threatened. Test: the AI resists a lone feint in A/B tests.
13. **Counter-recon at brigade level.** Assign the gun's early fire priority to enemy observers and scouts that see the reserve or the main effort. This protects the reserve's location, timing and destination, since enemy knowledge of two of the three lets him defeat the commitment. Test: enemy observation of the reserve is reduced.
14. **Decision cadence.** The brigadier re-evaluates on a slow clock (for example every 15-30 game-seconds) or on a trigger, never every tick. Fewer, better decisions; battalions handle the fast loop. Test: performance vs a brigadier that re-plans every tick.
