# Defense at Battalion/Brigade Level and the Principles of War: Notes for an AI Commander

Scope: proven doctrine on defense (US FM 3-90 lineage, Soviet/Russian practice, Kursk 1943, Ukraine 2022-2026) plus consolidated principles of war. The last section maps each principle to grid rules. Game scale: 5x10 km sector, 10x20 cells, so **one cell = 500 m x 500 m**. All doctrinal numbers below are converted to cells where useful.

Source note: the most-cited manual text is **FM 3-90 *Tactics* (2001)**, read via the archive.org full-text mirror. This edition is superseded (2013 split into FM 3-90-1/-2; **May 2023 FM 3-90** reunified them), but the core defensive concepts carry forward ([search summary of FM 3-90 editions](https://irp.fas.org/doddir/army/fm3-90.pdf)). I could not open the 2023 FM 3-90, ADP 3-90, ATP 3-21.20, FM 100-2-1 (Soviet) or the TRADOC 2025 threat-defense PDFs (empty or unreachable fetches). Where a claim relies on them, it is marked.

---

## Q1. Principles of war across traditions, and a consolidated list

### Takeaway
Every tradition converges on about eight ideas: a clear aim, concentration at the decisive point, economy elsewhere, security, surprise, initiative/offensive action, cooperation/unity of command, and morale. The Soviet list adds **depth, steadfastness and preparedness**; Sun Tzu adds **deception and knowing the terrain**; Clausewitz stresses **preponderance at the decisive point plus moral factors**.

### Cited Findings
- **US (FM 3-0), 9 principles:** Objective, Offensive, Mass, Economy of Force, Maneuver, Unity of Command, Security, Surprise, Simplicity. In 2011 the joint list added Restraint, Perseverance and Legitimacy (12 in total). — [Wikipedia: Principles of war](https://en.wikipedia.org/wiki/Principles_of_war)
- The US borrowed J.F.C. Fuller's post-WWI principles. It listed "cooperation" in 1921 and replaced it with "unity of command" in 1949. — [Wikipedia](https://en.wikipedia.org/wiki/Principles_of_war)
- **UK (British Defence Doctrine, 2008/2011), 10 principles:** Selection and Maintenance of the Aim, Maintenance of Morale, Offensive Action, Security, Surprise, Concentration of Force, Economy of Effort, Flexibility, Cooperation, Sustainability. The tenth was originally "Administration". — [Wikipedia](https://en.wikipedia.org/wiki/Principles_of_war)
- **Soviet/Russian**, as summarised from *Soviet AirLand Battle Tactics* via Glantz (1991): Preparedness, Initiative, Capability, Cooperation, Concentration, Depth, Morale, Obedience, Steadfastness, Security, Logistics. — [Wikipedia](https://en.wikipedia.org/wiki/Principles_of_war)
- Soviet lists stressed combat aggressiveness, activeness, and defeating the enemy throughout his depth, all centred on high-tempo offense and seizing the initiative. — [JHU Press book summary (Pokrant/principles of war)](https://muse.jhu.edu/book/82710)
- **Meaning differs:** in the Soviet sense, "Initiative" means carrying out the plan despite difficulties. In Western usage it means acting so the enemy must react. — [Wikipedia](https://en.wikipedia.org/wiki/Principles_of_war)
- **Israel:** Maintenance of the aim, Morale, Initiative, Stratagem, Concentration of effort, Security, Optimal utilization of force, Continuity, **Depth and reserve**, Simplicity. — [Wikipedia](https://en.wikipedia.org/wiki/Principles_of_war)
- **France (FT-02):** Freedom of action, Unity of effort, Economy of means. — [Wikipedia](https://en.wikipedia.org/wiki/Principles_of_war)
- **Clausewitz (1812 essay "Principles of War"):** tactical principles include a preponderance of physical forces, moral factors, the best use of few means, calmness and firmness, and audacity. — [Wikipedia](https://en.wikipedia.org/wiki/Principles_of_war)
- **Sun Tzu:** five factors are Moral Law, Heaven (weather/season), Earth (terrain), the Commander, and Method and discipline. He offers a framework rather than a list of principles. — [Wikipedia](https://en.wikipedia.org/wiki/Principles_of_war)
- Sun Tzu treats deception as central to war. Clausewitz does not emphasise it to the same degree. — [Fitzsimmons, "Evaluating the Masters of Strategy"](https://prism.ucalgary.ca/bitstream/handle/1880/112877/innovations_vol7_3_fitzsimmons-evaluatingthemastersofstrategy.pdf?sequence=1)
- FM 3-90 (2001) calls defense "the stronger type" of combat, while offense is more decisive. Defense "normally cannot achieve a decision" alone. This echoes Clausewitz's view of defense as the stronger form. — [FM 3-90 (2001) ch. 8, para 8-1 and intro, archive.org text](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)

### Inferences
- **Consolidated list** (my synthesis of the sources above):
  1. **Aim/Objective.** US, UK, Israel and others list it; Clausewitz's strategic objectives cover the same ground.
  2. **Concentration/Mass**, i.e. preponderance at the decisive point. All traditions include it.
  3. **Economy of force/effort**, the corollary of concentration. US, UK, Israel and France ("economy of means").
  4. **Offensive action/Initiative.** Note the different Soviet meaning described above.
  5. **Security.** All traditions.
  6. **Surprise / deception / stratagem.** Sun Tzu, Israel, US and UK.
  7. **Maneuver/Flexibility.** US "maneuver", UK "flexibility", France "freedom of action".
  8. **Unity of command / Cooperation.** All traditions.
  9. **Morale / steadfastness.** UK, Soviet, Israel, Clausewitz and Sun Tzu ("moral law").
  10. **Depth and reserve.** Explicit in the Soviet and Israeli lists, implicit in US doctrine.
  11. **Sustainability/Logistics.** UK, Soviet.
  12. **Simplicity.** US, Israel.
  13. **Knowledge of terrain.** Sun Tzu's "Earth"; operationalised in US doctrine as OAKOC.
- **Where traditions disagree:**
  - The Soviet list prizes obedience and steadfastness (holding ground under orders), while Western lists prize decentralised flexibility. For a game AI, this choice decides whether positions hold until ordered off or withdraw on their own judgment.
  - Sun Tzu ranks deception above force ratio. Clausewitz ranks preponderance first.

### Gaps
- I did not access the primary Russian "principles of military art" (принципы военного искусства) from current Russian textbooks such as *Taktika*. The Soviet list above is a Western rendering via Glantz.
- I did not verify the current wording of the NATO AJP-01 principles.

---

## Q2. How battalion/brigade defense is organized

### Takeaway
Doctrine has three defensive types: area, mobile and retrograde. A standard layout runs **security area, then main battle area (MBA), then reserve and support area**. Mutually supporting battle positions surround engagement areas where obstacles and massed fires destroy the enemy, and a reserve outside enemy direct-fire range restores the line by counterattack. **Defense in depth is the preferred option**; forward defense is the exception.

### Cited Findings
**Purpose and types**
- Defense defeats an attack, buys time, economizes forces, or sets conditions for a counteroffensive. — [FM 3-90 (2001) ch. 8](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- The defender's advantages: it can occupy positions before the attack, study the ground, mass fires on likely approaches, use obstacles to canalize the enemy, and rehearse. — [FM 3-90 para 8-1](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- **Area defense** denies designated terrain for a set time using mutually supporting prepared positions (8-5). Its emphasis is on keeping terrain rather than destroying the enemy. — [FM 3-90 8-5](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt); [Wikipedia: Area defense](https://www.wikipedia.com/wiki/Area_defense)
- **Mobile defense** uses a fixing force and a striking force to destroy the enemy through a decisive counterattack (8-6). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- **Retrograde** is an organized movement away from the enemy and must be approved by the higher commander (8-8). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- Choose an area defense when, among other conditions, the commander "cannot resource a striking force" (9-1), or when friendly forces are less mobile than the enemy. — [FM 3-90 ch. 9](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- Along a linear obstacle, "An area defense is normally preferred because it accepts less risk" (8-114). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- The defender's success criterion: "It only has to destroy the enemy's ability to synchronize his combined arms team" (8-29). It does not need to destroy every enemy element. — [FM 3-90 8-29](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)

**Organization of the battlefield**
- "Each echelon normally establishes a security area forward of its MBA" (8-43). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- The MBA "extends from the FEBA to the unit's rear boundary" (8-12). It is where the commander places "the bulk of his combat power" (8-11).
- The FEBA "is not a boundary"; it conveys the commander's intent (8-13). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- Battalion and brigade security forces normally screen or guard. Division and higher may use a covering force (9-7). Flank security is needed where gaps exist (9-7). — [FM 3-90 ch. 9](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- **Soviet security zone** (полоса обеспечения): it is an operational-level decision, normally set up when a force transitions to the defense. Its purpose is to mislead the attacker about the location, configuration and actual strength of the defense. — [DTIC paper on Soviet security and defense](https://apps.dtic.mil/sti/pdfs/ADA231901.pdf)
- Soviet fortified-area layout (1974 CIA summary of foreign views): a 30-40 km security zone, then a main zone of company-size strongpoints, then a rear zone. — [CIA 1974](https://www.cia.gov/readingroom/docs/1974-03-11-A.pdf)

**Depth vs. forward defense**
- Defense in depth is "normally the commander's preferred option" (9-28). Forward defense applies when higher command directs retention of forward terrain, or when terrain favours defending near the FEBA (9-32, 9-33). — [FM 3-90 ch. 9](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)

**Battle positions, strongpoints, mutual support**
- Five battle-position types: **primary, alternate, supplementary, subsequent, strong point** (8-17).
  - Positions may sit on a crest, forward slope, reverse slope, or a combination (8-14).
  - Battle positions are "not normally held at all costs" (8-16).
  - — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- A **strong point** is a "heavily fortified battle position tied to a natural or reinforcing obstacle." Companies and battalions normally occupy them. A minimal strong point needs about **one day of work by an engineer unit the same size as the defending unit** (8-22, 8-23). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- **Mutual support** exists when positions support each other by direct or indirect fire, so the enemy cannot attack one without coming under fire from an adjacent one (2-21). Commanders site positions for maximum mutual support, which strengthens the defense and **helps prevent infiltration** (2-22). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- **Flanking positions** are sited on the flank of a hostile route of advance so fire can be placed on the enemy's flank (2-19). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- An **assailable flank** is exposed because of terrain, weak forces or gaps between units (2-18). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)

**Engagement areas / kill zones**
- Engagement-area logic:
  - choose the kill point;
  - array forces around it;
  - use obstacles and fires to canalize the enemy into it;
  - raise each weapon's kill probability (8-40, 8-41).
  The commander forces the enemy to enter his engagement areas (9-21). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- **Final protective fires** are preplanned barriers of fire. **Disengagement lines** trigger displacement (8-24 to 8-27). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- The Soviet/Russian equivalent of an engagement area is the **"fire sack"** (огневой мешок), and the Ukrainian equivalent is the obstacle-plus-fires **"kill pocket"**. Obstacles on likely approaches create kill pockets. — [ICDS Brief 10, Sept 2025](https://icds.ee/en/russias-war-in-ukraine-fortification-for-drone-warfare/)
- CEPA describes Ukrainian planning around small, bounded zones where attackers are fixed and destroyed by drones, artillery and remote fire. — [CEPA, "Trenches and razor wire"](https://cepa.org/article/trenches-and-razor-wire-ukraines-defensive-spine/) (search-snippet level)

**Forward vs. reverse slope**
- FM 3-90 covers reverse-slope defense in 8-142 to 8-154. "Controlling the crest by fire is essential for success" (8-143). Selection criteria are in 8-144 and disadvantages in 8-146. — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- **Reverse slope** pros: it hinders enemy observation, reduces the effect of enemy long-range direct fire and artillery, can deceive the enemy about where the main defense lies, and lets defenders ambush attackers cresting the ridge.
- **Reverse slope** cons: it cannot cover the ground in front of the hill, so it needs forward-slope or crest elements for observation and delay. — [Wikipedia: Reverse slope defence](https://en.wikipedia.org/wiki/Reverse_slope_defence)
- Historical examples:
  - Waterloo 1815: Wellington's troops sheltered behind a ridge.
  - Wireless Ridge 1982: the Argentine forward-slope positions were exposed, while British 2 Para on the reverse slope was protected from artillery.
  - — [Wikipedia](https://en.wikipedia.org/wiki/Reverse_slope_defence) (the article itself is flagged as needing more citations)

**Reserve and counterattack**
- The area-defense reserve can reinforce fires, add depth, block or restore positions by counterattack, and destroy enemy forces (8-5). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- The reserve is not a committed force (9-11).
  - Its size scales with uncertainty: **more uncertainty means a larger reserve** (9-13).
  - "Lack of preparation time may cause the commander to maintain a larger-than-normal reserve force" (8-30).
  - Position the reserve **beyond enemy direct-fire range** where possible (9-37).
  - — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- **Mobile defense sizing:** the striking force "may consist of one-half to two-thirds of the defender's combat power" (10-3). The fixing force gets the "minimum combat power needed" and most of the countermobility assets (10-5). Units smaller than a corps normally do not conduct a mobile defense (10-3). — [FM 3-90 ch. 10](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- **Counterattack timing:** launch the striking force when its offensive power relative to the targeted enemy element is greatest. **Piecemeal commitment** in support of local objectives jeopardizes the whole operation (10-33). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- Counterattacks also go in against overrun positions (8-36), and the defender aims at "overwhelming it with repeated, unexpected blows before it conducts its final assault". — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- **Mobility priority** goes to counterattack routes first (8-75). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)

**Priority of work**
- First priority is local security and deploying the security force. Further tasks include identifying engagement areas, planning fire control, and positioning the reserve. Many run concurrently, and METT-TC sets the order (9-47). — [FM 3-90 ch. 9](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)

**Obstacles and rivers**
- Along a linear obstacle such as a river, a minimal fixing force can hold the line while a hidden striking force waits (8-116, 8-117). Area defense remains the lower-risk default (8-114). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- Anti-tank ditches, dragon's teeth and minefields remain relevant even against small dismounted assaults (Ukraine, 2025). — [ICDS 2025](https://icds.ee/en/russias-war-in-ukraine-fortification-for-drone-warfare/)

### Inferences
- **Anti-breakthrough logic:** mutual support between positions, depth (subsequent positions and a second line), obstacles canalizing the enemy into engagement areas, and a reserve that counterattacks the shoulders of a penetration before it consolidates.
- **Anti-infiltration logic:** mutual support covering gaps (FM 3-90 2-22), flank screens wherever gaps exist (9-7), and, from Ukraine, observation saturation of the grey zone.
- **Protecting rear elements (artillery, HQ):** FM 3-90 places them in the rear part of the MBA or support area, behind the reserve. The game analogue is a gun positioned beyond enemy direct-fire range, with a reserve between it and the most likely avenue.

### Gaps
- I could not open the full text of FM 3-90's river-line defense, perimeter defense or anti-infiltration sections, nor the numbered engagement-area development steps in ATP 3-21.20.
- No source I opened gives a fixed percentage for the reserve. Doctrine scales it to uncertainty. The often-quoted "one-third in reserve" heuristic was **not found in the sources read** and should not be presented as doctrine.
- The 2023 FM 3-90 changes are unverified, as is ADP 3-90's list of defense characteristics (commonly given as disruption, flexibility, maneuver, mass and concentration, operations in depth, preparation, security). That list is from memory, not a fetched source.

---

## Q3. Terrain analysis (OAKOC/OCOKA) and how it drives defensive layout

### Takeaway
OAKOC (Observation and fields of fire, Avenues of approach, Key terrain, Obstacles, Cover and concealment) is the US standard terrain evaluation tool. The defender picks ground with good observation, fields of fire, cover and concealment. It places engagement areas on avenues of approach, and treats choke points on the enemy's only viable avenue as key terrain.

### Cited Findings
- OAKOC/OCOKA are the "five military aspects of terrain" and the standard US evaluation tool. — [armystudyguide OCOKA](https://armystudyguide.com/content/army_board_study_guide_topics/training_the_force/ocoka.shtml); [Armchair General, Tactics 101 IPB](https://armchairgeneral.com/tactics-101-021-intelligence-preparation-of-the-battlefield-in-urban-operations.htm/8)
- Observation and fields of fire differ: you may see 25 km, but rifle fields of fire are around 500 m. — [Armchair General](https://armchairgeneral.com/tactics-101-021-intelligence-preparation-of-the-battlefield-in-urban-operations.htm/8)
- **Cover** protects against direct and indirect fire. **Concealment** protects against observation. Concealment does not imply cover. — [armystudyguide](https://armystudyguide.com/content/army_board_study_guide_topics/training_the_force/ocoka.shtml)
- **Key terrain** is any locality that gives the possessor a marked advantage. Not every high point with good observation should be designated key terrain. — [armystudyguide](https://armystudyguide.com/content/army_board_study_guide_topics/training_the_force/ocoka.shtml); [Armchair General](https://armchairgeneral.com/tactics-101-021-intelligence-preparation-of-the-battlefield-in-urban-operations.htm/8)
- If only one valid avenue of approach to the objective exists, its choke points probably become key terrain. — [Armchair General](https://armchairgeneral.com/tactics-101-021-intelligence-preparation-of-the-battlefield-in-urban-operations.htm/8)
- A defense area should afford good observation, fields of fire, and adequate cover and concealment. — [Armchair General, Tactics 101: Planning the defense](https://armchairgeneral.com/tactics-101-030-planning-the-defense.htm/4)
- Ukraine (2025): positions should use tree lines for cover and have multiple concealed entry and exit points. Concealment from thermal sensors ("delta T") is decisive. — [ICDS 2025](https://icds.ee/en/russias-war-in-ukraine-fortification-for-drone-warfare/); [War on the Rocks, Maurin, 9 Sep 2026](https://warontherocks.com/the-strange-transformation-of-the-front-line-in-ukraine/)

### Inferences
- The game's terrain layers map directly onto OAKOC:
  - elevation and observation → O;
  - movement speed, roads and fords → A, and mobility corridors;
  - rivers and forests → Obstacles;
  - cover and concealment layers → C;
  - crossings, high ground and settlements → candidate key terrain.
- An AI can compute OAKOC scores per cell and derive avenues as least-cost paths from the enemy side to its own gun.

### Gaps
- I could not verify a doctrinal definition of **mobility corridor** from the sources read. The usual wording, a subdivision of an avenue of approach sized for a particular echelon (from FM 34-130 / ATP 2-01.3), is from memory and needs checking.

---

## Q4. Quantitative rules of thumb

### Takeaway
A defending battalion typically holds about **2-3 km of front** and **up to about 3 km of depth**; a company holds about **500-800 m**. The attacker's **3:1 rule** is a crude planning ratio for breaking a prepared defense at a point, and it is disputed. A minimal strongpoint takes about **one engineer-unit-day** to build.

### Cited Findings
- **Battalion frontage:** typically about 2-3 km; **company** about 500-800 m. This is a general reference, not a manual. — [Wikipedia: Front (military)](https://Www.wikipedia.org/wiki/Battlefront)
- **WWII US doctrine:**
  - In wooded, broken terrain, a company should get no more than **500 yards** of frontage. The limit can be exceeded in open ground or behind natural obstacles. — [FM 7-10 (WWII), ibiblio](https://ibiblio.org/hyperwar/USA/ref/FM/FM7-10/FM7-10-3.html)
  - North Africa: a normal battalion front was 3,500-4,000 yards, with company areas of about 700 x 300 yards. — [Lone Sentry, WWII Tactical and Technical Trends](https://lonesentry.com/articles/ttt/defense-areas-north-africa.html)
- **Current threat (Russian-style) doctrine, TRADOC 2025:** a motorized-rifle brigade's positional defense can be up to 15 km wide and 20 km deep, and battalion positions up to 3 km deep. — TRADOC APT 7-100-1 *Defense*, 4 Jun 2025, as quoted in search results. I could not open the PDF to verify.
- **Kursk example in FM 3-90:** the Soviet 29th Rifle Corps defended a sector **19 km wide and 15 km deep**. Its anti-tank positions had 4-6 AT guns each. It inflicted 10,700 casualties and destroyed about 220 tanks and 71 guns. — [FM 3-90 8-2](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- **3:1 rule (Mearsheimer, 1989):** an attacker needs about a 3:1 local advantage in *combat power* to break a defender's front at a specific point. The rule applies only to breakthrough battles. — [Mearsheimer, *International Security* 13:4](https://muse.jhu.edu/journals/international_security/v013/13.4.mearsheimer.pdf)
- **Dupuy's reply:**
  - The rule is crude but useful as a first planning step.
  - He rejected Mearsheimer's breakthrough-only restriction and his conversion to combat power.
  - His own work does not endorse the rule.
  - — [Dupuy, *International Security* 14:1](https://muse.jhu.edu/journals/international_security/v014/14.1.dupuy.pdf)
- **Dupuy Institute:** planning minima are **3:1 against a prepared or fortified defense** and **2.5:1 against a hasty defense**. However, their historical database shows exchange ratios do not match the rule's casualty predictions: only one of 243 data points came close. — [Dupuy Institute, 3-1 rule tag](https://dupuyinstitute.org/tag/3-1-rule/); [Dupuy's Verities: the power of defense](https://dupuyinstitute.org/2018/05/30/dupuys-verities-the-power-of-defense/)
- **Ukraine (2025):** the author cites about **one defender per eight attackers** at a sector where small concealed positions still held. — [War on the Rocks, 2026](https://warontherocks.com/the-strange-transformation-of-the-front-line-in-ukraine/)
- **Strongpoint preparation:** about one day of work by an engineer unit the same size as the defenders (8-23). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)
- **Kursk preparation time:** about two months, from end of April to early July 1943. — [Wikipedia: Battle of Kursk](https://en.wikipedia.org/wiki/Battle_of_Kursk)
- **Mobile-defense striking force:** one-half to two-thirds of combat power (10-3). — [FM 3-90](https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt)

### Inferences
- **At 500 m per cell:** a company battle position is about 1-2 cells wide. A battalion front is 4-6 cells and its depth up to 6 cells. A brigade front of up to 15 km exceeds the 5 km sector width, so **the whole 5x10 km sector is about one battalion-to-brigade defense**.
- **Use 3:1 as a soft threshold for "do not assault a prepared cell"** rather than a hard law, and 2.5:1 against a hasty one. Raise the threshold when the defender has preparation, cover or elevation.

### Gaps
- I found no primary current-US figure (FM 3-90 2023 / ATP 3-21.20) for battalion frontage or depth.
- I found no sourced doctrinal "percent in reserve" for area defense.

---

## Q5. Soviet/Russian defense concepts, Kursk, and Ukraine 2022-2026

### Takeaway
- **Soviet (1943 to Cold War):** deep, echeloned, engineered defense. Belts of company/battalion strongpoints with massed anti-tank weapons sat on likely axes, behind a deceptive security zone, with strategic reserves held for the counteroffensive (Kursk).
- **Ukraine (2023-2026):** drones made the front transparent. Defense shifted from 30-100-person strongpoints to dispersed, concealed **3-8 person positions**, at least 50% decoys, set in a kill zone that grew from about 5-10 km deep (2023) to perhaps 35-40 km (2025).

### Cited Findings
**Kursk, 1943**
- **Belts:** the Central and Voronezh Fronts each built **three main defensive belts** plus three fallback belts, six around Kursk in all.
- **Depth:** the main zones totalled about **40 km**, the six belts 130-150 km, and the whole system nearly 300 km including the Steppe Front.
- **Mines:** 503,993 anti-tank and 439,348 anti-personnel mines, at densities up to **2,200 AT and 2,500 AP mines per km**.
- **Anti-tank strongpoints:** typically **4-6 AT guns, 6-9 AT rifles and 5-7 machine guns**, concentrated on likely attack routes.
- **Trenches:** 4,200 km at Voronezh and 5,000 km at Central Front.
- **Reserve:** the Steppe Front was held in reserve.
- **Forces (excluding Steppe Front):** Soviets had about 1.3M men and 3,600 tanks against Germans with about 777k men and 2,451 tanks.
- **Outcome:** this was the first time a German strategic offensive was halted before breaking through into strategic depth.
- — [Wikipedia: Battle of Kursk](https://en.wikipedia.org/wiki/Battle_of_Kursk)

**Soviet doctrine (Cold War)**
- The security zone is meant to deceive the attacker about the defense's location and strength. — [DTIC ADA231901](https://apps.dtic.mil/sti/pdfs/ADA231901.pdf)
- FM 100-2-1 (*The Soviet Army: Operations and Tactics*) chapter 6 covers the prepared defense with a security echelon and a main defensive area. — [FM 100-2-1 PDF](https://irp.fas.org/doddir/army/fm100-2-1.pdf) (table of contents only; body not opened)

**Ukraine 2023-2025 (ICDS Brief 10, Sept 2025)**
- From mid-2023, the Ukrainian armed forces moved away from large Soviet-style strongholds. From summer 2023, FPV, bomber and reconnaissance-strike drones saturated the front.
- **Position size:** replace 30-100+ person strongpoints with distributed positions for **3-8 personnel**, plus individual positions and autonomous weapon emplacements.
- **Decoys:** commanders recommend that **at least 50% of emplacements be decoys**.
- **Kill-zone depth:** about **5-10 km in 2023**, "perhaps 35-40 km" in 2025. The safe rear 10-15 km from the line of contact has largely disappeared.
- **Casualties:** strike drones cause up to **80%** of personnel casualties, and reconnaissance-strike complexes a further 15%.
- **Recommended layout:** a defensive area **25-40 km deep**, with **400-600 m between lines**.
  - Main positions connect to their own alternates, not to other main positions, so one breach cannot compromise a whole strongpoint.
  - Protected routes link positions.
- **Rotation and resupply:** rotation is risky. Positions need lodging for prolonged autonomy and pre-placed, camouflaged logistics shelters. At Avdiivka, reinforcement became "hazardous and ultimately unfeasible".
- **Caveat:** these lessons may not transfer to settings with limited depth.
- — [ICDS](https://icds.ee/en/russias-war-in-ukraine-fortification-for-drone-warfare/)

**Russian assault tactics and kill-zone estimates (2025)**
- Russian forces typically attack in **groups of 5-6**, and both sides try to shrink group size to avoid drone detection. Other kill-zone estimates: Reuters about 10 km either side of the line; a Ukrainian spokesperson 20 km. — Reuters via [Yahoo/Reuters "Enter the kill zone"](https://www.yahoo.com/news/enter-kill-zone-ukraines-drone-050213324.html); see also [Kyiv Independent on new Russian assault tactics](https://kyivindependent.com/no-tanks-lone-soldiers-ukraine-details-new-russian-assault-tactics/) (search-snippet level)

**Ukraine 2025-2026 (War on the Rocks, É. Maurin, 9 Sep 2026)**
- **Grey zone:** about 1-2 km deep near Kotlyne in January 2025, later "five to eight times wider", and the front "thickened into a depth of 12 kilometers". These figures do not fully reconcile.
- **Visible vs. concealed positions:**
  - The visible HOMAR trench lost its first eight men within 24 hours and the next four in under 10 minutes.
  - The concealed CRAB position (two holes, three riflemen each, in a tree line) held for **10 days**, inflicted dozens of casualties and harassed the rear of infiltrators.
  - CRAB was supplied by drone and had two radios. It helped enable the February 2025 retaking of Kotlyne.
- **"Residual presence":** keep a small hidden foothold rather than hold fixed lines at any cost.
- **Command:** rigid hierarchical communication led to isolation. Surviving units had commanders who watched drone feeds in real time.
- — [War on the Rocks](https://warontherocks.com/the-strange-transformation-of-the-front-line-in-ukraine/)

**RUSI**
- Drones can give defenders a "decisive advantage" by making the battlefield transparent, but Russia has absorbed Ukrainian lessons. — [RUSI in the news](https://www.rusi.org/news-and-comment/in-the-news/elite-russian-unit-hunting-ukraines-drone-warriors)

### Inferences
- **Two eras, two models.** Kursk-style density (massed strongpoints, deep mined belts, big reserves) works when the defender can mass unseen. Under persistent sensors (Ukraine 2023+), massing is lethal, so the defense becomes **many small concealed nodes plus long-range fires**, with decoys.
- In this game, **fog of war and concealment layers decide which model fits**. Concealed cells favour dispersed small groups; open, observed cells punish stacking.
- **Kursk shows the "absorb, then counter-attack" pattern:** let the blitz expend itself on prepared belts, then commit fresh reserves. This matches the owner's goal of neutralising the opening blitz and entering the finale with an advantage.

### Gaps
- I did not obtain primary Russian doctrinal texts (*Taktika*, Боевой устав) or Glantz's analyses directly.
- I did not obtain CSIS or ISW defensive-structure analyses. The RUSI coverage found is commentary, not a structured study.
- Ukraine figures come from different methods and dates and are not directly comparable.

---

## Candidate game rules (principle → testable AI behaviour on a 10x20 grid, 500 m cells)

Each rule names its doctrinal source and how to test it. Thresholds are starting values to tune, not doctrine.

**R1. Aim/Objective: gun survival first.**
- The AI keeps a global objective: "own gun not capturable; enemy gun captured by the finale".
- Every order must reduce threat to the gun or increase strength for the finale.
- *Test:* at no tick is the own gun's cell reachable by an enemy group within N ticks while friendly strength on that path is below 1:1. *(Aim, all traditions)*

**R2. Terrain analysis at start (OAKOC).**
- Compute per cell: observation (elevation plus line of sight), cover, concealment, movement cost and obstacle flag.
- Compute **avenues of approach** as the k cheapest enemy paths to own gun, and **key terrain** as cells on many avenues (choke points: river crossings, forest gaps, settlements, high ground overlooking a choke).
- *Test:* the AI's first positions all lie within 1 cell of the top-k avenues or key terrain. *(OAKOC; "only one avenue means its choke points become key terrain")*

**R3. Security zone first (anti-blitz).**
- In the opening, push 1-2 small groups 2-4 cells forward of the main line onto high-observation cells on avenues. They screen: observe, report and delay.
- They withdraw along pre-planned routes once contact exceeds 2:1 against them.
- *Test:* enemy groups are detected at least 2 cells before reaching the main line in more than X% of games. *(FM 3-90 8-43, 9-7, 9-47 "local security first"; Soviet security zone for deception)*

**R4. Main battle area in depth, not a single line.**
- Main positions form at least 2 bands about 1 cell (500 m) apart; the 400-600 m spacing comes from ICDS.
- The gun sits in the rear band, beyond enemy direct-fire range from the first band.
- *Test:* no more than 60% of committed strength sits in the forward band; the gun is at least 3 cells behind the forward band. *(FM 3-90 9-28 "depth preferred"; ICDS line spacing; Kursk belts)*

**R5. Mutual support.**
- Every occupied defensive cell must be within supporting range (for example 1-2 cells, per weapon range) of at least one other occupied cell, and gaps between positions must be under observation.
- *Test:* the graph of positions linked by mutual-support range is connected; no unobserved gap of 2 or more cells lies on an avenue. *(FM 3-90 2-21/22; also anti-infiltration)*

**R6. Engagement areas (kill zones).**
- On each main avenue, choose a kill cell where the enemy is canalized (river crossing, forest edge, settlement exit).
- Assign at least 2 positions that can fire into it from different directions, with at least one flanking.
- Preplan the gun's fire onto it.
- *Test:* each top-2 avenue has a designated engagement area covered by 2 or more positions and artillery. *(FM 3-90 8-40/41, 9-21; Soviet fire sack; Ukrainian kill pocket)*

**R7. Use obstacles; defend rivers from behind.**
- Never stand in front of a river (the defender's back to the water). Hold the friendly bank on crossings with a minimal fixing element; keep the bulk hidden in depth.
- Treat forests and settlements as anchors for strongpoints.
- *Test:* the AI never places more than 1 group on the far side of a river from its gun unless attacking. *(FM 3-90 8-114/116/117; strongpoint "tied to an obstacle" 8-22)*

**R8. Preparation accumulates.**
- A cell's fortification level rises with time occupied (for example +1 level per T seconds, capped). Taking it requires a higher force ratio: 2.5:1 against a hasty position, 3:1 against a prepared one.
- The AI should **occupy positions early and stay**, which matches the owner's "build fortified positions in the opening".
- *Test:* fortification level correlates with defender survival in simulation. *(FM 3-90 8-1, 8-23 one-day strongpoint; Dupuy 2.5:1 and 3:1)*

**R9. Forward vs. reverse slope choice.**
- If the enemy has better observation or longer range, or the gun is spotted, place main positions on reverse-slope cells (higher elevation between the cell and the enemy), with an observation post on the crest.
- Otherwise use crest or forward-slope cells for fields of fire.
- *Test:* under enemy observation superiority, more than 50% of positions sit on reverse-slope cells, each with a crest OP. *(FM 3-90 8-142..154: "controlling the crest by fire is essential")*

**R10. Reserve: sized by uncertainty, placed beyond direct fire.**
- Hold 20-40% of strength uncommitted (tunable). Increase it when fewer enemy groups have been located (fog), or when preparation time was short.
- Place it centrally, behind the forward band and between the main avenue and the gun, at least 2 cells from the nearest known enemy.
- *Test:* the reserve fraction correlates negatively with the share of enemy groups located; the reserve is never within enemy direct-fire range before commitment. *(FM 3-90 9-11, 9-13, 8-30, 9-37; Israel "depth and reserve")*

**R11. Counterattack: concentrated and well timed, never piecemeal.**
- Commit the reserve as one body when an enemy penetration has stalled in an engagement area or lost momentum, and the local ratio is at least 2:1 in the AI's favour.
- Hit the penetration's flank or shoulder. Never commit the reserve in increments smaller than 2/3 of it.
- *Test:* the logs show no reserve commitments below the size threshold; counterattacks start only when the ratio condition holds. *(FM 3-90 10-33; Kursk; concentration principle)*

**R12. Economy of force.**
- Hold low-threat sectors (impassable terrain, cells far from avenues) with screens of 1 small group, observation only, so mass can go to the avenues.
- *Test:* strength per cell on top avenues is at least 2x the strength per cell on non-avenue frontage. *(US/UK economy of force)*

**R13. Flank and rear security (protect the gun).**
- Keep a dedicated close guard on or next to the gun (at least 1 group), never sent forward.
- Check every tick for assailable flanks, i.e. gaps adjacent to the sector boundary or forest. Place a screen or observation post on any such gap on a path to the gun.
- *Test:* enemy infiltration paths to the gun that pass no observed cell number zero. *(FM 3-90 2-18 assailable flank, 9-7 flank security)*

**R14. Anti-infiltration under fog.**
- Treat unobserved cells next to defended cells as suspected. Allocate observation (OPs on elevation, patrols) so that every path to the gun crosses at least one observed cell.
- On detecting a small infiltrating group, a local element destroys it; the reserve is not used.
- *Test:* the reserve is not committed against fewer than N enemy units. *(FM 3-90 2-22; Ukraine small-group 5-6 person assaults, Reuters 2025; WotR 2026)*

**R15. Dispersion and concealment (if the game models drones or observation-driven fire).**
- When the enemy has observation over a cell, cap the group size per cell.
- Prefer high-concealment cells (forest, settlement) for occupied positions; on open cells, use decoy or alternate positions, at least 50% decoys per ICDS.
- Each main position has a pre-assigned alternate cell; when hit, displace to the alternate rather than reinforce.
- *Test:* the stack size on observed open cells stays at or below the cap; each position record has an alternate cell. *(ICDS 2025: 3-8 person positions, at least 50% decoys, main-to-alternate links; WotR 2026: concealed CRAB vs exposed HOMAR)*

**R16. Battle positions are not held at all costs.**
- A position withdraws to its subsequent or alternate position when its local ratio is worse than 1:3 and its engagement area has been bypassed, unless it is a designated strongpoint (key terrain or gun guard). Strongpoints hold.
- *Test:* only strongpoint-flagged cells fight to destruction. *(FM 3-90 8-16 vs 8-22; Soviet "steadfastness" fits strongpoints only; this resolves the West/Soviet disagreement per cell)*

**R17. Surprise and deception.**
- Keep part of the strength hidden in concealed cells until the counterattack.
- Use decoys and the security zone to mislead about where the main band lies, and avoid revealing the gun's position.
- *Test:* the enemy AI's estimated position of the main band or the gun has error above X cells at the start of contact. *(Sun Tzu; Soviet security-zone deception; reverse slope)*

**R18. Phase logic: absorb, accumulate, transition (owner's goal).**
- **Opening phase:** R3 + R4 + R8 (screen, dig, fortify), with no attacks except spoiling or counterattacks under R11.
- **Middle phase:** accumulate. Rotate exhausted groups out of the forward band, and add depth.
- **Finale:** transition to offense when the measured ratio against a chosen enemy sector is at least 3:1, or after the enemy blitz has been attrited in the engagement areas. Shift the main effort onto one axis toward the enemy gun, keeping the gun guard (R13).
- *Test:* the AI's strength ratio at finale start is at least 1.2 in its favour in more than X% of games against a blitzing bot. *(FM 3-90: defense sets conditions for counteroffensive; mobile defense striking force of 1/2 to 2/3 of strength; Kursk then counteroffensive; Clausewitz)*

**R19. Simplicity and sustainability.**
- Limit the AI to at most 3 concurrent missions (screen, hold, reserve).
- Keep logistics or rotation routes to forward cells through concealed cells; when a position is cut off, it either holds (strongpoint) or withdraws.
- *Test:* the active order count stays at or below the cap; every forward position has a concealed route to the rear. *(US/Israel simplicity; UK sustainability; ICDS protected routes and logistics shelters)*
