# Offense and Fires at Battalion and Brigade Level: Doctrine Notes for the KOMBAT AI Commander

Scope: forms of manoeuvre, offensive tasks, fire support integration, concentration and force ratios, raids and deep strikes, and lessons from Ukraine 2022-2026. The final section maps each principle to testable AI rules on the 10x20 grid.

Source caveat: the full PDFs of FM 3-90 (2023), ADP 3-90, FM 100-2-1 and the RUSI Oct 2025 paper did not parse in this session's fetch tool. Where a doctrinal point rests on search excerpts or summaries rather than the primary text, that is noted. Material from general doctrinal knowledge that could not be re-verified here is listed under Gaps or Inferences and is not presented as a cited finding.

## 1. Forms of manoeuvre: when each is preferred, risks, force required

### Takeaway
US doctrine lists five or six forms of manoeuvre: envelopment (including the flank attack in older editions), turning movement, infiltration, penetration and frontal attack. All of them are oriented on the enemy force, not on terrain. Doctrine prefers attacking a flank. Penetration and frontal attack are used when there is no assailable flank, when the defence is overextended, or when time does not allow anything else.

### Cited Findings
- **Which forms are listed:** The May 2023 FM 3-90 supersedes FM 3-90-1 and 3-90-2 (2013). Its Chapter 2 is titled "Movement and Forms of Maneuver" and has a section "Five Forms of Maneuver". The 2001 FM 3-90 covered envelopment, double envelopment, turning movement, infiltration and penetration. The 2013 FM 3-90-1 lists envelopment, frontal attack, infiltration, penetration and turning movement. — [FM 3-90 (2023), irp.fas.org](https://irp.fas.org/doddir/army/fm3-90.pdf); [FM 3-90 (2001), archive.org](https://archive.org/download/MManuals/Fm3-90Tactics.pdf) (table of contents seen via search excerpts only)
- **Forms are enemy-oriented:** Doctrine says the forms "orient on the enemy force, not terrain", and the commander chooses the form that best achieves the purpose with regard to the enemy. — [FM 71-100-2 ch.3, GlobalSecurity](https://www.globalsecurity.org/military/library/policy/army/fm/71-100-2/Ch3.htm) (older division manual)
- **Turning movement:** Classic definition: an enveloping manoeuvre that "passes around the enemy's main forces, striking at some vital point deep in the hostile rear". — [FM 100-5 (WWII-era), ibiblio](https://ibiblio.org/hyperwar/USA/ref/FM/FM100-5/FM-100-5-9.html)
- **Penetration:**
  - Defined as rupturing enemy defences on a narrow front to disrupt the defensive system.
  - Its stages are break-in, "dog fight" and break-out. They overlap, and the assault and break-out stages are given to separate forces.
  - It is used when there is no assailable flank, when the defence is overextended or has weak spots, or when time pressure rules out an envelopment.
  - "Flank attack and other forms of maneuver are preferred to the penetration or frontal attack."
  - [Wikipedia, Penetration (warfare), citing ATP 3-21.8](https://en.wikipedia.org/wiki/Penetration_(warfare))
- **Infiltration (modern evidence):** Russian forces in 2025 used groups of 1-3 soldiers moving between positions through tall grass. Some teams walk several miles from the front, and many are killed by drones or artillery. — [Kyiv Post](https://www.kyivpost.com/post/82495); [AOL/Business Insider](https://www.aol.com/news/ukrainian-forces-small-russian-infiltration-131256078.html)
- **Infiltration needs reinforcement to matter:** In the Dobropillia penetration (Aug 2025), Russian reconnaissance-sabotage groups got deep but command "could not reinforce the breakthrough". The groups hid in basements and tree lines, and drones were the only means of resupply. — [NV.ua reporting ISW](https://english.nv.ua/russian-war/russian-troops-near-dobropillia-may-face-supply-limits-50536742.html)
- **Flank attack as the learned answer in Ukraine:** Ukrainian forces judged direct assaults too costly after the opening of the 2023 offensive and shifted to flanking and slower dismounted advances. — [RUSI in the news: "Disastrous Armored Assaults Taught The Ukrainian Army To Flank"](https://rusi.org/news-and-comment/in-the-news/disastrous-armored-assaults-taught-ukrainian-army-flank-russian-defenses-instead)

### Inferences
- A simple preference order for the AI follows from doctrine:
  1. Turning movement or envelopment, if there is an assailable flank and time.
  2. Infiltration, if there are concealed gaps and the goal is a rear target.
  3. Penetration, if the front is continuous but a weak sector is known.
  4. Frontal attack, only to fix the enemy or when it is clearly overmatched.
- On a 10-column-wide sector, "flanks" mostly mean the map edges and the gaps between enemy groups. A flank is assailable when an approach exists that the enemy does not observe or cover with fire, and that approach is reachable before the enemy can react.
- Turning movement maps directly onto the win condition. The "vital point deep in the hostile rear" is the enemy gun on its rear row.

### Gaps
- The exact 2023 FM 3-90 wording could not be extracted, so it is unconfirmed whether "flank attack" is still a separate form or now a variant of envelopment. From general knowledge, flank attack is treated as a variant of envelopment. That point is not verified here.
- No primary text was retrieved giving doctrinal force requirements per form (for example, the size of an enveloping force relative to the fixing force).

## 2. Offensive tasks and their sequence; shaping, decisive and sustaining operations; main and supporting effort; fix-and-flank; breach logic (SOSRA)

### Takeaway
The offensive tasks run from movement to contact, to attack, to exploitation and pursuit. In each, a fixing or supporting effort holds the enemy in place while a weighted main effort strikes where the enemy is weak. The best-documented recent case is the 2023 Ukrainian offensive. Its breach failures trace to violated breaching fundamentals: no support force, no smoke, poor intelligence on obstacle depth, and too little mass of breaching assets.

### Cited Findings
- **Offensive tasks in doctrine:** The 2013 FM 3-90-1 is titled "Offense and Defense" and covers the offensive tasks. The 2023 FM 3-90 consolidates them. — [FM 3-90-1 (archive.org)](https://archive.org/download/FugitiveDistro_FM_3_90_1_Offense_And_Defense_Anonymous/FM%203%2090%201%20Offense%20And%20Defense_READ_EN_286.pdf); [ADP 3-90](https://irp.fas.org/doddir/army/adp3_90.pdf) (task definitions not extracted; see Gaps)
- **Surfaces and gaps, recon pull, Schwerpunkt (manoeuvre school):**
  - Lind holds that the reconnaissance screen exists to find enemy strength ("surfaces") and weakness ("gaps").
  - Under "recon pull", the axis of advance shifts as gaps are found. He contrasts this with "command push", where the axis is fixed in advance.
  - For Lind the Schwerpunkt (focus of effort) is a unit, not a place or direction.
  - [MCA Gazette: Tactics in Maneuver Warfare / Maneuver Warfare Handbook review](https://www.mca-marines.org/?p=86395); [Handbook review](https://mca-marines.org/?p=86864)
- **Critique of Lind:** A 1986 reviewer called the handbook a polemic "abounding with tunnel vision". — [MCA Gazette review](https://mca-marines.org/?p=86864)
- **Breach failure at Novodarivka (2023):**
  - The 47th Mechanised Brigade's breach force had no support force. Indirect fire was the only suppression, and two Russian tanks engaged from 800 m.
  - The lane was too narrow, and wheeled vehicles bogged in behind the clearing vehicles.
  - On a second attempt, units did not proof the lane or stay in it, and every vehicle was immobilised.
  - [Army.mil, "Blocked and Bloodied"](https://www.army.mil/article/286857)
- **Cost of the 2023 offensive:** From June to November 2023, Ukrainian brigades advanced about 20 km against the Surovikin line and lost 518 vehicles, including 91 tanks and 24 engineering vehicles. — [Army.mil](https://www.army.mil/article/286857)
- **Obstacle depth:**
  - Russian doctrine called for anti-armour minefields 60-120 m deep, but fields were extended to 500 m, with stacked mines aimed at mine-clearing equipment.
  - Breach intelligence must cover the whole reduction area, with a near-real-time update before crossing the line of departure.
  - One MICLIC line charge clears about 100 m of lane, so a 500 m field needs about six.
  - [Army.mil](https://www.army.mil/article/286857)
- **Obscuration:** Only 3% of Ukrainian fire missions included smoke. — [Army.mil](https://www.army.mil/article/286857)
- **Successful breach at Rivnopil (31st Mechanised Brigade):**
  - The attack combined artillery suppression, a tank attack-by-fire position, and smoke concealing a decoy infantry force while a third platoon breached covertly to the west.
  - The defending company withdrew.
  - Earlier shaping fires against Russian supply lines had eroded the defenders' morale.
  - [Army.mil](https://www.army.mil/article/286857)
- **Army.mil conclusion and recommendations:**
  - Ukrainian failures trace to violating a breaching fundamental.
  - Its recommended fixes are deeper reconnaissance, correct force weighting, shaping operations, synchronisation of all warfighting functions, and more breaching assets.
  - Breaching units must quickly switch from the assault role to the support role to keep pressure on.
  - [Army.mil](https://www.army.mil/article/286857)
- **Main effort diluted (2023):**
  - The 2023 plan was 12 armoured and mechanised brigades breaking through on 30 km of frontage, isolating Tokmak within 7 days, against an expected 6 Russian regiments.
  - In execution, forces were split across multiple axes, which diluted ammunition and enablers from the main effort.
  - Experienced troops held the line and conducted fixing operations, while newly raised units led the assault.
  - [RUSI, Preliminary Lessons from Ukraine's Offensive Operations 2022-23](https://rusi.org/explore-our-research/publications/special-resources/preliminary-lessons-ukraines-offensive-operations-2022-23)

### Inferences
- **Sequence for the AI:** probe (movement to contact / recon pull), then fix with a supporting group, then mass the main effort on a gap, then break in, then commit a separate break-out/exploitation group. Separating assault and exploitation forces is consistent with the penetration stages above.
- **SOSRA as a five-step gate:**
  1. Suppress: artillery plus direct fire on cells that can fire on the breach cell.
  2. Obscure: use concealment terrain or smoke.
  3. Secure: occupy the far side.
  4. Reduce: cross the river or obstacle.
  5. Assault.
  The Army.mil cases show that skipping suppression or obscuration is what failed. (The SOSRA acronym is standard US breaching doctrine. The Army.mil article frames the lessons around breaching fundamentals, but SOSRA's exact current definition was not retrieved here.)
- River crossings in the game are natural breach points. RUSI's point that gap crossings made sustainment "insurmountable" argues for treating crossings as a high-cost, high-priority suppression target.

### Gaps
- Exact doctrinal definitions of movement to contact, exploitation and pursuit, and of shaping, decisive and sustaining operations, were not extracted from FM 3-90 or ADP 3-0 in this session.
- ATP 3-21.20 (infantry battalion) was not retrieved.

## 3. Fire support integration: preparation, suppression timing, counter-battery, isolation; the Soviet "artillery offensive"

### Takeaway
Soviet doctrine treated artillery as the backbone of the attack. Its "artillery offensive" has phases: preparation, support of the assault, accompaniment into depth, and in some versions isolation of the rear. It required very high densities in narrow breakthrough sectors. Modern practice in Ukraine confirms that assaults are built around fires: suppression throughout the breach depth, smoke, and strikes on positions just before infiltration. It also shows that the attacker's own fires and assembly are targeted by the defender's observation-strike loop.

### Cited Findings
- **Phases of the artillery offensive:** A Soviet military-journal article (CIA translation) divides it into artillery preparation, artillery support of the attack, and support of the advance of ground elements into the depth of the defence. It calls the artillery offensive the deciding factor in Soviet offensive operations in the Great Patriotic War. The OCR is poor. Another CIA document adds a phase for cutting off enemy forces in the rear. — [CIA FOIA, print/1936644](https://www.cia.gov/readingroom/print/1936644); [CIA 1961-11-28](https://www.cia.gov/readingroom/docs/1961-11-28-A.pdf)
- **Artillery densities:**
  - In the most important 1944-45 offensives, breakthrough-sector density reached 250-300 guns and mortars per km of front. — [CIA FOIA](https://www.cia.gov/readingroom/print/1936644)
  - A Soviet General Staff lesson planned 107-108 guns per km of breakthrough sector. — [CIA 1981-07-31](https://www.cia.gov/readingroom/docs/1981-07-31.pdf); [CIA node 1923538](https://www.cia.gov/readingroom/node/1923538)
  - Konev's Sandomierz preparation achieved 1.7 battalions, 42 guns and 23 tanks per km. — [DTIC ADA149642](https://apps.dtic.mil/sti/pdfs/ADA149642.pdf)
- **Planning content:** A Soviet General Staff lesson covers "preparation times, destruction by fire of the enemy in the period of the artillery preparation and support of the attack". — [CIA 1981-07-31](https://www.cia.gov/readingroom/docs/1981-07-31.pdf)
- **Suppression depth and non-kinetic fires:** Direct and indirect fire must suppress the defenders throughout the depth of the breach area. Commanders often neglect non-kinetic fires, such as disrupting enemy C2. — [Army.mil](https://www.army.mil/article/286857)
- **Russian assault preparation (Ukraine, 2025):**
  - Russian forces strike targets with fires that integrate artillery, MLRS, powered bombs (Molniya), fibre-optic FPV drones and glide bombs.
  - They try to infiltrate personnel close to Ukrainian positions.
  - [RUSI, Emergent Approaches to Combined Arms Manoeuvre in Ukraine (Oct 2025)](https://www.rusi.org/explore-our-research/publications/insights-papers/emergent-approaches-combined-arms-manoeuvre-ukraine), via search excerpt
- **Russian fires mix, 2023:** Russian fires shifted from 152 mm howitzers toward 120 mm mortars. Aviation was limited to stand-off FAB-500 glide bombs released from up to about 70 km. — [RUSI, Meatgrinder (2023)](https://rusi.org/explore-our-research/publications/special-resources/meatgrinder-russian-tactics-second-year-its-invasion-ukraine)
- **Observation plus long-range fires (2023):** Persistent enemy observation combined with long-range fires made ground lines of communication predictable and targetable, which collapsed tempo. Axes not screened from enemy ISR suffered "sustained exposure to precision fires". — [RUSI Preliminary Lessons](https://rusi.org/explore-our-research/publications/special-resources/preliminary-lessons-ukraines-offensive-operations-2022-23)
- **Drones spotting for artillery:** Russian drones spotted for artillery and disabled mine-clearing tanks. — [Inside Unmanned Systems](https://insideunmannedsystems.com/?p=36880)
- **Drones against assault elements:** By late 2023, "At first, our problem was mines. Now, it's FPV drones." — [Army.mil](https://www.army.mil/article/286857)

### Inferences
- **Why fires and manoeuvre must be synchronised:** suppression only helps while it lasts. Novodarivka shows that indirect fire alone, without a direct-fire support force, did not stop defenders from firing on the breach. In the game, suppression must be active on the target cell at the moment the assault group enters adjacent cells, not several ticks earlier.
- The one-gun-per-side design matches the Soviet artillery-offensive phases well:
  - preparation: fire on the breakthrough cells before the assault;
  - support: fire on cells adjacent to the assault axis during the assault;
  - accompaniment: shift fire deeper as the group advances;
  - isolation: fire on the roads and crossings that reserves would use.
- **Counter-battery:** because capturing the gun wins, the enemy gun is both the counter-battery target and the decisive objective. Firing reveals position under any observation model; that follows from the observation-strike loop described by RUSI, not from a specific cited norm.

### Gaps
- Soviet norms for preparation duration (minutes) and the lift and shift timing of fire relative to the assault line were not retrieved from primary text.
- Specific US doctrinal suppression-timing norms (for example, minimum safe distance for lifting fires) were not retrieved.

## 4. Concentration, economy of force, force ratios, culmination, tempo, operational pause

### Takeaway
The "3:1 at the point of attack" rule is widely used and supported in a narrow sense, but it is contested. Soviet practice achieved much higher local superiority by stripping secondary sectors: about 1:3 infantry and 1:7 artillery in a Bagration corps sector (secondary source), and doctrinal artillery superiority up to 10:1 on the main axis. Ukraine 2023 shows the cost of dilution: splitting the main effort across axes. It also shows the new constraint: concentration under persistent observation draws precision fire.

### Cited Findings
- **The 3:1 rule:** Mearsheimer: an attacker needs at least 3:1 local combat power to break through at a point. The rule applies to breakthrough battles, not whole campaigns. — [Mearsheimer, International Security 13:4 (1989)](https://muse.jhu.edu/journals/international_security/v013/13.4.mearsheimer.pdf)
- **Epstein's challenge:** Epstein argued that historical evidence disconfirms the rule. — [summary via Wikipedia, Force concentration](https://en.wikipedia.com/wiki/Overwhelming_power); [Mearsheimer reply](https://muse.jhu.edu/journals/international_security/v013/13.4.mearsheimer.pdf)
- **Dupuy's position:**
  - Dupuy argued that the ratio should be in combat power, not headcount, and that a simple numerical 3:1 has limited use as a planning rule.
  - His database showed that attackers with a 3:1 or greater manpower advantage succeeded 74% of the time.
  - [Dupuy, International Security 14:1](https://muse.jhu.edu/journals/international_security/v014/14.1.dupuy.pdf); [Dupuy Institute, 3-1 Rule](https://dupuyinstitute.org/tag/3-1-rule/)
- **Theatre versus local ratio:** RAND (Davis) found that a theatre-wide 1.5:1 advantage can produce local 3:1 ratios in chosen sectors. — [Dupuy Institute summary](https://dupuyinstitute.org/tag/3-1-rule/); [DTIC ADA302819](https://apps.dtic.mil/sti/pdfs/ADA302819.pdf)
- **Soviet artillery ratio:** A Soviet doctrine text calls for artillery superiority of up to 10:1 along the main attack direction. — [CIA FOIA print/1542661](https://www.cia.gov/readingroom/print/1542661)
- **Bagration corps sector:** infantry 1:3 and artillery 1:7. This comes from a forum post and is unverified. — [Battlefront forum](https://community.battlefront.com/topic/135694-soviet-op-bagration-and-later-corps-structure/)
- **FM 100-2-1 coverage:** The manual has sections on "Force Ratios", "First and Second Echelons", "Norms" and "Firing Norms". The exact figures were not extracted. — [FM 100-2-1 (1984)](https://irp.fas.org/doddir/army/fm100-2-1.pdf)
- **Kharkiv, September 2022 (concentration and surprise succeeded):**
  - Ukraine attacked on 6 September while attention was on Kherson.
  - Russian forces there were understrength and unprepared.
  - Ukraine concentrated "everything we could" north of Balakliia (Pryshyb).
  - Balakliia fell on 8 September, and forces came within 15 km of the Kupiansk logistics hub.
  - Estimates of the area retaken range from 6,000 to 12,000 km² in about a week.
  - [Wikipedia, 2022 Kharkiv counteroffensive](https://en.wikipedia.org/wiki/2022_Kharkiv_counteroffensive); [Euromaidan Press](https://euromaidanpress.com/2022/09/11/ukraines-counteroffensive-near-kharkiv-what-made-the-blitzkrieg-possible/); [Jamestown](https://jamestown.org/ukrainian-balakliya-kupyansk-offensive-sequence-of-events-mechanics-and-consequences/)
- **2023 (concentration failed):**
  - Operational security was inadequate, so Russia knew "where and approximately when" the attack would come.
  - Planners assumed shock would make Russian troops break, as at Kharkiv in 2022, which RUSI calls "an overly optimistic planning assumption".
  - Tempo was lost, and Russia fought with its full 105,000 troops in the sector.
  - [RUSI Preliminary Lessons](https://rusi.org/explore-our-research/publications/special-resources/preliminary-lessons-ukraines-offensive-operations-2022-23)
- **Concentration under non-line-of-sight weapons:** Because such weapons are everywhere, concentrating forces in one sector is dangerous, and engineering equipment risks destruction before it reaches the line of contact. — [RUSI, Emergent Approaches (2025)](https://www.rusi.org/explore-our-research/publications/insights-papers/emergent-approaches-combined-arms-manoeuvre-ukraine), via search excerpt
- **Manoeuvre versus attrition debate:**
  - A 2023 USNI essay calls the attrition-versus-manoeuvre framing a distraction. Critics argue that better surveillance makes offensive manoeuvre easier to detect and reduces surprise.
  - A companion argument holds that attrition is necessary but not sufficient, and that purely attritional victories are historically rare.
  - [USNI Proceedings, Nov 2023, "Maneuver Warfare Is Not Dead"](https://usni.org/magazines/proceedings/2023/november/maneuver-warfare-not-dead-it-must-evolve)

### Inferences
- **Concentration rule:** mass locally only at the decisive moment, and disperse otherwise. Kharkiv 2022 (concealed concentration against a thinned sector) versus 2023 (concentration seen in advance, enemy reinforced) suggests that concealment of the build-up matters as much as the ratio.
- **Culmination:** an attack culminates when its combat power at the front falls below what is needed to continue, through losses and lengthening supply. The 2023 collapse of tempo under fires on lines of communication, and Dobropillia's inability to reinforce, are examples. (The doctrinal definition of culmination was not extracted from FM 3-90; this is a paraphrase from general knowledge.)

### Gaps
- No primary text confirmed the frequently quoted Soviet norm of "3:1 overall, 6-8:1 in the breakthrough sector". FM 100-2-1 is the right source but did not parse. Treat the 6:1 figure as an unverified convention.
- No primary definitions of culminating point or operational pause were retrieved.

## 5. Raids and deep strikes against artillery and headquarters (deep battle, OMG, desant)

### Takeaway
Soviet theory, from 1930s deep battle through the 1950s-80s OMG, aims to fracture the defence early: break in with infantry and artillery, then insert a separate mobile group to strike high-value rear objectives. Success depends on a prior break-in, speed, and the ability to sustain or link up. Infiltration without reinforcement (Dobropillia 2025) shows the failure mode.

### Cited Findings
- **Purpose of the OMG:** to fracture the stability of the enemy defence at the earliest possible moment through deep operational manoeuvre into the enemy rear. — [GlobalSecurity, OMG](https://www.globalsecurity.org/military/world/russia/omg.htm); [CIA 1983-02-01](https://cia.gov/readingroom/docs/1983-02-01.pdf)
- **Rear objectives:** the OMG would penetrate ahead of the main forces to destroy or seize high-value objectives deep in the enemy rear, making the main body's advance safer and faster. — [DIA FOIA00273-2016](https://documents2.theblackvault.com/documents/dia/FOIA00273-2016.pdf)
- **Commitment and composition:**
  - Motor-rifle units with artillery, helicopters and close air support first break the front. The OMG (elements of, or whole, tank armies) is then inserted to exploit.
  - A Front OMG could be 2 tank divisions plus 3-5 motor-rifle divisions.
  - The concept replaced the WWII cavalry-mechanised groups. The Wikipedia article is a stub citing Simpkin's *Race to the Swift*.
  - [Wikipedia, Operational manoeuvre group](https://en.wikipedia.org/wiki/Operational_manoeuvre_group)
- **Infiltration without follow-on forces (Dobropillia, Aug 2025):** Russian sabotage and reconnaissance groups penetrated, but command could not reinforce the breakthrough, and the groups depended on drone resupply. ISW described it as months in preparation. — [NV.ua/ISW](https://english.nv.ua/russian-war/russian-troops-near-dobropillia-may-face-supply-limits-50536742.html)
- **Drones against the rear:** Russian drone innovations let it strike Ukrainian rear units and disrupt logistics. From early spring 2025 Russia used drones to interdict Ukrainian ground lines of communication. — [NV.ua/ISW](https://english.nv.ua/russian-war/russian-troops-near-dobropillia-may-face-supply-limits-50536742.html); [RBC-Ukraine/ISW](https://newsukraine.rbc.ua/news/russia-s-new-tactics-accelerate-its-2025-1767256518.html)

### Inferences
Raid success conditions for the game, derived from the above:
1. A gap or break-in already exists.
2. The raid group is separate from the break-in force, as in the OMG model.
3. The path to the target is concealed, through forest or other low-observation cells.
4. The target (the gun) is reachable before the enemy can redeploy defenders. Compare path length in ticks with the enemy's reaction distance.
5. A follow-on or supporting force can reach the gap, or the raid is a one-shot gamble.

### Gaps
- Glantz's and Simpkin's primary texts (forward detachments, desant linkage timing) were not retrieved.
- No source quantified OMG success criteria.

## 6. Ukraine 2022-2026: lessons by period

### Takeaway
- **2022:** surprise plus concentration against a thinned sector produced a rapid breakthrough and exploitation (Kharkiv).
- **2023:** a deliberate mechanised breach of a prepared, observed defence failed. The causes were lost operational security, dilution across axes, obstacles deeper than expected, no smoke, and drones.
- **2024-2025:** offence became small dismounted groups plus mass fires and drones. Russia advanced slowly through infiltration and aerial interdiction, without operational breakthrough.

### Cited Findings
- **2022 (Kharkiv):** see Section 4.
- **2023, the Ukrainian offensive:** see Sections 2 and 4. After the mechanised breaches failed, Ukraine shifted from July to November 2023 to small dismounted sapper teams clearing at twilight. This did not generate enough tempo to break through. — [Army.mil](https://www.army.mil/article/286857)
- **2023, Russian tactics:**
  - Russian infantry were split by function into line, assault, specialised and disposable troops.
  - Disposable infantry skirmished continuously, either to reveal Ukrainian firing positions for specialised infantry to target or to find weak points to prioritise for assault.
  - [RUSI Meatgrinder](https://rusi.org/explore-our-research/publications/special-resources/meatgrinder-russian-tactics-second-year-its-invasion-ukraine)
- **2025, Russian operational model (ISW):**
  - The model combined a sustained aerial blockade of the battlefield, tactical blocking, infiltration and mass attacks by small groups.
  - Around June 2025, Russia shifted away from exhausting infantry-led assaults toward infiltration. It advanced faster but still took heavy losses for small gains.
  - Russian gains in 2025 were about 4,831 km².
  - [RBC-Ukraine summarising ISW](https://newsukraine.rbc.ua/news/russia-s-new-tactics-accelerate-its-2025-1767256518.html)
- **Disagreement on the role of drones:** a BBC analyst (Aksenov) argues drones are "not a silver bullet", only one factor. — [Moscow Times](https://www.themoscowtimes.com/2025/12/30/how-did-russias-war-effort-change-in-2025-a91570)
- **Glide bombs:** press coverage of RUSI analysis says glide bombs produced small, steady, costly gains rather than decisive breakthroughs. — [RUSI in the news](https://rusi.org/news-and-comment/in-the-news/terrifying-glide-bombs-russia-are-using-demolish-ukrainian-defences-and-why-theyre-almost-impossible)

### Inferences
- **Disagreement between traditions:** manoeuvre-school sources (Lind; the 2023 Ukrainian concept that RUSI calls "sound") seek shock and collapse. The Ukraine 2023-2025 record looks attritional: fires-first, small groups, slow gains. RUSI's own judgement is that the 2023 concept was sound but never implemented, which partly rescues the manoeuvre view. The conditions it needed (operational security, mass, tempo) were not met.
- For the game, the "finale" the owner wants (transition to attack, breakthroughs and raids) fits the historical pattern. Attrition and observation phases set conditions, then a concealed concentration exploits a weakened sector. Kharkiv 2022 is the model; 2023 is the cautionary tale.

### Gaps
- The full RUSI Oct 2025 paper (assault group sizes, kill-zone depth) could not be parsed. Its PDF was downloaded, but no PDF text extractor was available.
- I found no rigorous 2026 analysis in this session.

## Candidate game rules

Grid assumptions: 10 columns by 20 rows. "Local ratio" is own strength versus estimated enemy strength within a radius of R = 2 cells of the target cell, computed from known and last-seen enemy groups under fog of war.

| # | Principle (source section) | AI behaviour / trigger | Testable metric |
|---|---|---|---|
| R1 | Forms of manoeuvre preference (§1) | Each planning tick, score candidate plans in order: turning movement to the enemy gun (no observed enemy on a path through concealed cells), then envelopment/flank (an enemy flank group with an open side), then infiltration (a gap of 2 or more cells unobserved), then penetration (weakest sector), then frontal attack (only as fixing, or if local ratio ≥ 4:1). Pick the best feasible plan. | Log the chosen form. Frontal attack is used only when no flank or gap exists. |
| R2 | Fix-and-flank / main versus supporting effort (§2) | Every attack has at least one fixing group (≥ 25% of committed strength) engaging the enemy's front cells, and one main-effort group (≥ 50%) on a different axis. The fixing group attacks first or at the same time. | Count attacks where the main effort engages before any fixing contact; the target is 0. |
| R3 | Recon pull, surfaces and gaps (§2) | Before committing the main effort, send small probes (≤ 10% strength) along 2-3 axes. Re-aim the main effort at the axis where the probe met the least resistance or observation. | The main-effort axis matches the best probe axis at least 80% of the time. |
| R4 | Local force ratio (§4) | Launch an assault on a cell only if local ratio ≥ 3:1 (with the attacker's own gun suppressing the target, ≥ 2:1 counts as 3:1). Breakthrough of a fortified, settlement or river-crossing cell requires ≥ 5:1 (the 6:1 norm is unverified, so make it tunable). | Success rate versus ratio. Calibrate so 3:1 succeeds about 70-75% of the time, matching Dupuy's 74%. |
| R5 | Economy of force (§4) | To reach R4, strip secondary sectors down to a screen of one small group per 3 columns. Do not exceed a maximum of 2 parallel axes; RUSI found 2023 dilution across axes was a cause of failure. | Number of simultaneous attack axes ≤ 2. |
| R6 | Concealed concentration (Kharkiv versus 2023, §4, §6) | Assemble the main effort in concealed cells (forest or settlement) at least 3 cells from the line of contact. Merge groups only in the final 1-2 ticks before the assault. If an enemy observer has seen the assembly, delay or shift the axis. | Fraction of assaults whose assembly was observed beforehand; minimise. Shifting the axis after detection should improve the success rate. |
| R7 | Artillery offensive phasing (§3) | Preparation: the gun fires on the breakthrough cell N ticks before H-hour (N tunable, for example 2-3 salvos). Support: during the assault, fire on cells adjacent to the axis that can fire on the assault group. Accompaniment: shift fire 1-2 rows deeper as the group advances. Isolation: fire on the crossings and roads enemy reserves use. | The gun's target changes in sequence: target, then flanks, then depth, then crossings. Check whether the assault entered while the target was still suppressed. |
| R8 | Suppression timing (§3, Novodarivka) | Allow the assault to enter the target cell only if the suppression state on that cell is active (cooldown ≤ 1 tick since the last shell), plus a direct-fire support group adjacent. If suppression lapses, the assault holds in cover. | Assault losses with versus without active suppression at entry. |
| R9 | Obscuration (§2, 3% smoke) | Prefer assault paths whose last 2 cells before the objective have concealment above a threshold, or apply smoke if the game adds it. Avoid open approaches observed by the enemy. | Average observed exposure (cell-ticks visible) of the assault group per attack. |
| R10 | SOSRA at rivers and crossings (§2) | To cross a river, the gun must suppress the far-bank cells (S). Use a concealed approach (O). Push a small group across first to hold the far bank (Sec). Then the main group crosses (R/A). Never send the main group across first. | Order of crossings. Losses at crossings. |
| R11 | Separate break-in and exploitation forces (§1 penetration stages, §5 OMG) | Keep an uncommitted exploitation group (≥ 20% of strength) behind the main effort. Commit it only when a gap appears: no enemy within 2 cells of the breached cell, with an open path deeper. | The exploitation group's first contact happens after the breach, not during the break-in. |
| R12 | Raid on the gun / turning movement (§1, §5) | Trigger a raid when four conditions hold: (a) a path to the enemy gun of length L through mostly concealed cells; (b) the estimated enemy reaction time to reach the gun's cell is greater than L / raid speed; (c) the raid group has ≥ 3:1 over the gun's known guard; (d) a follow-on group can reach the gap. Otherwise the raid is a deliberate gamble allowed only when behind on attrition. | Raid success rate. Fraction of raids cut off (the Dobropillia failure mode). |
| R13 | Counter-battery and target priority (§3) | When the enemy gun fires and is spotted, raise its priority above all other gun targets unless the own assault is in the support phase (R7). Move the own gun after firing if it was observed. | Time from enemy gun reveal to counter-fire. Own-gun survival after firing. |
| R14 | Culmination (§4) | Halt and consolidate (operational pause) when the local ratio at the front falls below 1.5:1, when the assault group has lost more than 40% since H-hour, or when the supply/reinforcement path is longer than K cells or is observed and under fire. Switch the main effort or wait for regroup rather than keep feeding units in. | Count of "feeding" attacks below the threshold; the target is 0. |
| R15 | Tempo (§4, 2023 tempo collapse) | Once a breach succeeds, push the exploitation group within ≤ 2 ticks. Delays let the defender re-seal, as Russia did with its full 105,000 troops in 2023. | Ticks between breach and exploitation commit. Re-seal rate versus delay. |
| R16 | Modern small-group infiltration (§6, 2024-25) | Under high enemy observation density (many enemy-observed cells), split into small groups (1 unit) moving through concealment toward gaps. Merge only at the objective. Big groups are allowed in observed cells only during active gun suppression. | Losses per tick in observed cells, large versus small groups. |
| R17 | Finale switch (owner's view; Kharkiv model) | Switch from attrition/defence to the "finale" offensive when: estimated enemy strength in a sector is less than 50% of its initial strength, or the enemy has shifted reserves to another sector (Kharkiv: attention on Kherson), or own total strength exceeds enemy strength by 1.5:1 (the RAND theatre-to-local ratio). Then run R6, then R7/R8, then R11, then R12. | The finale fires only under these conditions. Win rate of finale attacks versus early attacks. |

Tuning note: numeric thresholds above (25%, 50%, 40%, 2 ticks, R = 2) are design proposals derived from the cited principles, not doctrinal norms, except the 3:1 local ratio (Mearsheimer; Dupuy's 74%) and the 10:1 artillery-superiority and 100-300 guns/km Soviet densities, which justify letting the gun's fire count heavily in the ratio.
