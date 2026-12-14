# Библиотека доктрины «Комбата» — 14 декабря 2026

Ревизия библиотеки: 1. Сгенерировано `scripts/build-doctrine-library.mjs` из `src/game/doctrine/source/`; правки вносить в источник, затем перезапустить скрипт.

Принципов: 14. Частных правил: 41 (детекторов разбора: 24). Исторических примеров: 44, из них проверено: 43.

Примеры с пометкой «НЕ ПОДТВЕРЖДЁН» в разборы и подсказки модели не попадают. Факты примеров сверены 14.12.2026 по указанным страницам. Владельцу — вычитать до публикации.

## Источники

- `fm3-90` — Headquarters, Department of the Army (USA), *FM 3-90 Tactics*, 2001. https://archive.org/stream/MManuals/Fm3-90Tactics_djvu.txt
- `fm3-0` — Department of the Army (USA), *FM 3-0 Operations — principles of war (overview)*, 2017. https://en.wikipedia.org/wiki/Principles_of_war
- `mcdp1-3` — U.S. Marine Corps, *MCDP 1-3 Tactics*, 1997. https://www.globalsecurity.org/military/library/policy/usmc/mcdp/1-3/mcdp1-3_chp7.pdf
- `adp6-0` — Department of the Army (USA), *ADP 6-0 Mission Command*, 2019. https://www.army.mil/article/225414/combined_arms_center_launches_new_mission_command_doctrine
- `jp5-0` — Joint Chiefs of Staff (USA), *JP 5-0 Joint Planning (culminating point)*, 2020. https://jfsc.ndu.edu/Portals/72/Documents/JC2IOS/DOPC/JP%205_0%20Joint%20Planning.pdf
- `clausewitz` — Carl von Clausewitz, *On War (Vom Kriege), book 7, ch. 22 «The culminating point of victory»*, 1832. https://www.gutenberg.org/ebooks/1946
- `suntzu` — Sun Tzu, *The Art of War, ch. 1 «Laying plans»*, ок. V в. до н. э.. https://www.gutenberg.org/ebooks/132
- `mearsheimer` — John J. Mearsheimer, *Assessing the Conventional Balance: The 3:1 Rule and Its Critics (International Security 13:4)*, 1989. https://muse.jhu.edu/journals/international_security/v013/13.4.mearsheimer.pdf
- `tc25-20` — Department of the Army (USA), *TC 25-20 A Leader’s Guide to After-Action Reviews*, 1993. http://www.victoryprinciples.com/wp-content/uploads/2009/07/tc-25-20-ldrs-guide-aars.pdf
- `rusi-2025` — Jack Watling (RUSI), *Emergent Approaches to Combined Arms Manoeuvre in Ukraine*, 2025. https://www.rusi.org/explore-our-research/publications/insights-papers/emergent-approaches-combined-arms-manoeuvre-ukraine
- `icds-2025` — Sahaidachnyi Security Center / ICDS, *Russia’s War in Ukraine: Fortification for Drone Warfare (ICDS Brief 10)*, 2025. https://icds.ee/en/russias-war-in-ukraine-fortification-for-drone-warfare/

## П1. Цель боя / Мета бою / Objective of the battle

- RU: Своё орудие должно оставаться вне досягаемости противника, чужое — стать целью к финалу; каждый приказ либо приближает захват чужого орудия, либо отдаляет потерю своего.
- UK: Своя гармата має лишатися поза досяжністю противника, чужа — стати ціллю до фіналу; кожен наказ або наближає захоплення чужої гармати, або віддаляє втрату своєї.
- EN: Your own gun must stay out of the enemy’s reach and the enemy gun must become the target for the finale; every order either brings the capture of the enemy gun closer or puts off the loss of your own.
- Источник: `fm3-0`
- Примеры: midway1942, uranus1942, kherson2022

### P1.1 Бить по известному орудию / Бити по відомій гарматі / Strike a located gun

Фаза: finale; механика: all; детектор: нет; источник: `fm3-0` (Objective).

**Формулировка**

- RU: Финальный бросок направляется к орудию, положение которого установлено, а не к предполагаемому.
- UK: Фінальний кидок спрямовують до гармати, положення якої встановлене, а не до гаданої.
- EN: The final thrust goes to a gun whose position is known, not to a presumed one.

**Соблюдение**

- RU: К началу финала орудие противника было видно или засечено по выстрелам.
- UK: На початок фіналу гармату противника було видно або засічено за пострілами.
- EN: By the start of the finale the enemy gun had been seen or located by its fire.

**Нарушение**

- RU: Ударная группа шла в тыл наугад и теряла время на поиск орудия.
- UK: Ударна група йшла в тил навмання й втрачала час на пошук гармати.
- EN: The strike group went into the rear blindly and lost time searching for the gun.

**Как переиграть противника**

- RU: Скрывайте своё орудие и меняйте его позицию: противник, не знающий, где оно, тратит финальный бросок на поиск.
- UK: Приховуйте свою гармату й змінюйте її позицію: противник, який не знає, де вона, витрачає фінальний кидок на пошук.
- EN: Hide your gun and move it: an enemy who does not know where it is wastes his final thrust searching.

**Задание**

- RU: Перед финальным броском поставьте наблюдателя так, чтобы видеть хотя бы одну фланговую колонну тыла противника.
- UK: Перед фінальним кидком поставте спостерігача так, щоб бачити хоча б одну флангову колону тилу противника.
- EN: Before the final thrust, place an observer that can see at least one flank column of the enemy rear.

**Исторические примеры**

- **midway1942** (классика, 1942)
  - RU: Мидуэй, июнь 1942 г.: американцы первыми обнаружили японское авианосное соединение и нанесли удар раньше, чем японцы нашли американские авианосцы; все четыре японских ударных авианосца были потоплены ценой «Йорктауна».
  - UK: Мідвей, червень 1942 р.: американці першими виявили японське авіаносне з’єднання й ударили раніше, ніж японці знайшли американські авіаносці; усі чотири японські ударні авіаносці було потоплено ціною «Йорктауна».
  - EN: Midway, June 1942: US forces located the Japanese carrier force first and struck before the Japanese had found the US carriers; all four Japanese fleet carriers were sunk for the loss of USS Yorktown.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Midway
- **kherson2022** (2022–2026, 2022)
  - RU: Херсон, 2022 г.: удары HIMARS по Антоновскому и Дарьевскому мостам, переправе у Каховской ГЭС, складам боеприпасов и пунктам управления к осени почти отрезали российские войска на правом берегу Днепра от снабжения; 9 ноября Россия объявила об отходе, 11 ноября ВСУ вошли в город.
  - UK: Херсон, 2022 р.: удари HIMARS по Антонівському й Дар’ївському мостах, переправі біля Каховської ГЕС, складах боєприпасів і пунктах управління до осені майже відрізали російські війська на правому березі Дніпра від постачання; 9 листопада Росія оголосила про відхід, 11 листопада ЗСУ увійшли в місто.
  - EN: Kherson, 2022: HIMARS strikes on the Antonivskyi and Daryivka bridges, the Kakhovka dam crossing, ammunition depots and command posts had by autumn largely cut Russian forces on the right bank of the Dnipro off from supply; Russia announced its withdrawal on 9 November and Ukrainian troops entered the city on 11 November.
  - Источники: https://en.wikipedia.org/wiki/2022_Kherson_counteroffensive

**Удачное отступление от правила**

- **kharkiv2022** (2022–2026, 2022)
  - RU: Харьковское контрнаступление, сентябрь 2022 г.: неделями открыто говорилось о готовящемся наступлении на юге, и Россия перебросила тысячи военных на Херсонщину; 6 сентября ВСУ ударили по ослабленному участку, взяли Балаклею, Купянск, Изюм и вышли к Осколу.
  - UK: Харківський контрнаступ, вересень 2022 р.: тижнями відкрито говорилося про підготовку наступу на півдні, і Росія перекинула тисячі військових на Херсонщину; 6 вересня ЗСУ вдарили по ослабленій ділянці, взяли Балаклію, Куп’янськ, Ізюм і вийшли до Осколу.
  - EN: Kharkiv counteroffensive, September 2022: for weeks a coming southern offensive was openly talked up and Russia moved thousands of troops to Kherson Oblast; on 6 September Ukraine struck the thinned sector, took Balakliia, Kupiansk and Izium and reached the Oskil.
  - Источники: https://en.wikipedia.org/wiki/2022_Kharkiv_counteroffensive
  - Почему сработало, RU: Под Харьковом ВСУ развивали успех вглубь, не имея заранее известной конечной цели, потому что оборона противника рушилась быстрее, чем он успевал её восстановить.
  - Почему сработало, UK: Під Харковом ЗСУ розвивали успіх углиб, не маючи заздалегідь відомої кінцевої цілі, бо оборона противника руйнувалася швидше, ніж він встигав її відновити.
  - Почему сработало, EN: Near Kharkiv Ukraine exploited deep without a fixed final objective because the enemy defence was collapsing faster than it could be restored.

### P1.2 Не покупать атаку своим орудием / Не купувати атаку своєю гарматою / Do not pay for the attack with your gun

Фаза: finale; механика: all; детектор: нет; источник: `fm3-0` (Objective; security).

**Формулировка**

- RU: Время, за которое противник может взять ваше орудие, должно быть больше времени вашего захвата чужого.
- UK: Час, за який противник може взяти вашу гармату, має бути більшим за час вашого захоплення чужої.
- EN: The time the enemy needs to take your gun must exceed the time you need to take his.

**Соблюдение**

- RU: При выходе в финал у своего орудия оставалось прикрытие, а угрожающих групп противника рядом не было.
- UK: Під час виходу у фінал біля своєї гармати лишалося прикриття, а загрозливих груп противника поруч не було.
- EN: When the finale began your gun still had cover and no threatening enemy group was close.

**Нарушение**

- RU: Все силы ушли вперёд, и встречный рейд дошёл до вашего орудия раньше.
- UK: Усі сили пішли вперед, і зустрічний рейд дійшов до вашої гармати раніше.
- EN: Everything went forward and the enemy’s counter-raid reached your gun first.

**Как переиграть противника**

- RU: Если противник выводит в атаку всё, ударьте небольшой скрытой группой по его оголённому орудию.
- UK: Якщо противник виводить в атаку все, вдарте невеликою прихованою групою по його оголеній гарматі.
- EN: If the enemy throws everything into the attack, send a small hidden group at his uncovered gun.

**Задание**

- RU: Перед финальным броском оставьте у своего орудия хотя бы один пост на подступе.
- UK: Перед фінальним кидком залиште біля своєї гармати хоча б один пост на підступі.
- EN: Before the final thrust leave at least one post on the approach to your gun.

**Исторические примеры**

- **marketGarden1944** (классика, 1944)
  - RU: «Маркет Гарден», сентябрь 1944 г.: британская 1-я воздушно-десантная дивизия высадилась до 13 км от Арнемского моста, и к мосту прорвалась лишь небольшая часть; 30-й корпус, наступавший по единственной узкой дороге, не успел, и дивизия потеряла около трёх четвертей состава.
  - UK: «Маркет Гарден», вересень 1944 р.: британська 1-ша повітряно-десантна дивізія висадилася до 13 км від Арнемського мосту, і до мосту прорвалася лише невелика частина; 30-й корпус, що наступав єдиною вузькою дорогою, не встиг, і дивізія втратила близько трьох чвертей складу.
  - EN: Market Garden, September 1944: the British 1st Airborne Division landed up to 13 km from the Arnhem bridge and only a small force reached it; XXX Corps, advancing along a single narrow road, could not arrive in time and the division lost about three-quarters of its strength.
  - Источники: https://en.wikipedia.org/wiki/Operation_Market_Garden ; https://en.wikipedia.org/wiki/Battle_of_Arnhem
- **hostomel2022** (2022–2026, 2022)
  - RU: Гостомель, 24 февраля 2022 г.: российский вертолётный десант захватил аэродром, но вечерняя украинская контратака отбросила его, и транспортные Ил-76 с подкреплением сесть не смогли; аэродром перешёл под российский контроль лишь 25 февраля, с подходом наземных сил, и был оставлен при отходе из-под Киева.
  - UK: Гостомель, 24 лютого 2022 р.: російський вертолітний десант захопив аеродром, але вечірня українська контратака відкинула його, і транспортні Іл-76 із підкріпленням сісти не змогли; аеродром перейшов під російський контроль лише 25 лютого, з підходом наземних сил, і був залишений під час відходу з-під Києва.
  - EN: Hostomel, 24 February 2022: a Russian helicopter-borne assault took the airfield, but a Ukrainian counterattack that evening pushed it back and the Il-76 transports with reinforcements could not land; Russian control came only on 25 February with ground forces, and the airfield was abandoned in the withdrawal from Kyiv.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Antonov_Airport

**Удачное отступление от правила**

- **austerlitz1805** (классика, 1805)
  - RU: Аустерлиц, 2 декабря 1805 г.: Наполеон намеренно ослабил правый фланг и оставил союзникам Праценские высоты, чтобы втянуть их в атаку на свой правый фланг; затем корпус Сульта ударом в центр взял высоты и рассёк союзную армию.
  - UK: Аустерліц, 2 грудня 1805 р.: Наполеон навмисно послабив правий фланг і залишив союзникам Праценські висоти, щоб втягнути їх в атаку на свій правий фланг; потім корпус Сульта ударом у центр узяв висоти й розсік союзну армію.
  - EN: Austerlitz, 2 December 1805: Napoleon deliberately weakened his right flank and left the Pratzen Heights to the Allies to draw them into attacking it; Soult’s corps then struck the centre, took the heights and split the Allied army.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Austerlitz
  - Почему сработало, RU: Под Аустерлицем Наполеон сознательно подставил свой правый фланг, рассчитав, что успеет ударить в центр раньше, чем союзники используют успех.
  - Почему сработало, UK: Під Аустерліцом Наполеон свідомо підставив свій правий фланг, розрахувавши, що встигне вдарити в центр раніше, ніж союзники скористаються успіхом.
  - Почему сработало, EN: At Austerlitz Napoleon knowingly exposed his right flank, calculating that he would strike the centre before the Allies could exploit it.

### P1.3 Решающая точка — орудие / Вирішальна точка — гармата / The decisive point is the gun

Фаза: turning; механика: all; детектор: нет; источник: `fm3-0` (Objective).

**Формулировка**

- RU: Силы и приказы тратятся на то, что приближает захват чужого орудия или отдаляет потерю своего.
- UK: Сили й накази витрачають на те, що наближає захоплення чужої гармати або віддаляє втрату своєї.
- EN: Troops and orders are spent on what brings the capture of the enemy gun closer or delays the loss of your own.

**Соблюдение**

- RU: Бои за промежуточные клетки вели ради выхода к орудию или защиты своего.
- UK: Бої за проміжні клітинки вели заради виходу до гармати або захисту своєї.
- EN: Fights for intermediate cells served the approach to the gun or the defence of your own.

**Нарушение**

- RU: Силы надолго увязли в размене за клетки, не ведущие ни к одному орудию.
- UK: Сили надовго загрузли в розміні за клітинки, що не ведуть до жодної гармати.
- EN: Forces were tied up for long in exchanges over cells that led to neither gun.

**Как переиграть противника**

- RU: Втяните противника в размен на второстепенном участке и ведите главный удар к орудию.
- UK: Втягніть противника в розмін на другорядній ділянці й ведіть головний удар до гармати.
- EN: Draw the enemy into an exchange on a secondary sector and lead your main blow to the gun.

**Задание**

- RU: Назовите до боя направление к орудию противника и проверяйте каждый приказ: служит ли он этому направлению.
- UK: Назвіть до бою напрямок до гармати противника й перевіряйте кожен наказ: чи служить він цьому напрямку.
- EN: Before the battle name the axis to the enemy gun and check each order against it.

**Исторические примеры**

- **uranus1942** (классика, 1942)
  - RU: Операция «Уран», ноябрь 1942 г.: 19–20 ноября советские войска ударили по более слабым румынским 3-й и 4-й армиям, прикрывавшим фланги 6-й армии, и 22–23 ноября замкнули кольцо у Калача и Советского.
  - UK: Операція «Уран», листопад 1942 р.: 19–20 листопада радянські війська вдарили по слабших румунських 3-й і 4-й арміях, що прикривали фланги 6-ї армії, і 22–23 листопада замкнули кільце біля Калача й Радянського.
  - EN: Operation Uranus, November 1942: on 19–20 November Soviet forces struck the weaker Romanian Third and Fourth Armies guarding the flanks of the German Sixth Army and closed the ring near Kalach and Sovetsky on 22–23 November.
  - Источники: https://en.wikipedia.org/wiki/Operation_Uranus
- **kharkiv2022** (2022–2026, 2022)
  - RU: Харьковское контрнаступление, сентябрь 2022 г.: неделями открыто говорилось о готовящемся наступлении на юге, и Россия перебросила тысячи военных на Херсонщину; 6 сентября ВСУ ударили по ослабленному участку, взяли Балаклею, Купянск, Изюм и вышли к Осколу.
  - UK: Харківський контрнаступ, вересень 2022 р.: тижнями відкрито говорилося про підготовку наступу на півдні, і Росія перекинула тисячі військових на Херсонщину; 6 вересня ЗСУ вдарили по ослабленій ділянці, взяли Балаклію, Куп’янськ, Ізюм і вийшли до Осколу.
  - EN: Kharkiv counteroffensive, September 2022: for weeks a coming southern offensive was openly talked up and Russia moved thousands of troops to Kherson Oblast; on 6 September Ukraine struck the thinned sector, took Balakliia, Kupiansk and Izium and reached the Oskil.
  - Источники: https://en.wikipedia.org/wiki/2022_Kharkiv_counteroffensive

**Удачное отступление от правила**

- **brusilov1916** (классика, 1916)
  - RU: Брусиловский прорыв, июнь 1916 г.: Юго-Западный фронт атаковал всеми четырьмя армиями на фронте около 300 км, с короткой точной артподготовкой и маскировкой; австро-венгерское командование не смогло собрать резервы против одного удара, и оборона была прорвана в нескольких местах.
  - UK: Брусиловський прорив, червень 1916 р.: Південно-Західний фронт атакував усіма чотирма арміями на фронті близько 300 км, з короткою точною артпідготовкою й маскуванням; австро-угорське командування не змогло зібрати резерви проти одного удару, і оборону було прорвано в кількох місцях.
  - EN: Brusilov offensive, June 1916: the Southwestern Front attacked with all four armies on a front of about 300 km, with short, precise bombardments and deception; the Austro-Hungarian command could not mass reserves against a single blow and its line broke in several places.
  - Источники: https://en.wikipedia.org/wiki/Brusilov_offensive ; https://www.historyofwar.org/articles/battles_kovel_stanislav.html
  - Почему сработало, RU: Брусилов отказался от одной решающей точки и атаковал на всём фронте, лишив противника возможности угадать главный удар.
  - Почему сработало, UK: Брусилов відмовився від однієї вирішальної точки й атакував на всьому фронті, позбавивши противника змоги вгадати головний удар.
  - Почему сработало, EN: Brusilov gave up a single decisive point and attacked along the whole front, so the enemy could not guess the main blow.

## П2. Местность / Місцевість / Terrain

- RU: Позиции выбираются по наблюдению, укрытию, подступам и ключевым клеткам; переправы и открытые клетки — места наибольшей уязвимости.
- UK: Позиції обирають за спостереженням, укриттям, підступами й ключовими клітинками; переправи й відкриті клітинки — місця найбільшої вразливості.
- EN: Positions are chosen for observation, cover, avenues of approach and key cells; crossings and open cells are where forces are most vulnerable.
- Источник: `fm3-90`
- Примеры: waterloo1815, bastogne1944, bilohorivka2022

### P2.1 Посты к контакту — в укрытии / Пости до контакту — в укритті / Posts in cover at contact

Фаза: start; механика: all; детектор: да; источник: `fm3-90` (OAKOC: cover and concealment).

**Формулировка**

- RU: К первому контакту посты стоят на клетках, снижающих прямой урон (лес, постройки).
- UK: На перший контакт пости стоять на клітинках, що зменшують прямий урон (ліс, будівлі).
- EN: At first contact posts stand on cells that reduce direct damage (woods, buildings).

**Соблюдение**

- RU: Не меньше половины бойцов в постах к контакту стояли в укрытии.
- UK: Не менше половини бійців у постах на момент контакту стояли в укритті.
- EN: At least half of the troops in posts were in cover at contact.

**Нарушение**

- RU: Меньше четверти бойцов в постах стояли в укрытии, хотя укрывающие клетки были рядом.
- UK: Менше чверті бійців у постах стояли в укритті, хоча клітинки з укриттям були поруч.
- EN: Fewer than a quarter of the troops in posts were in cover although covering cells were near.

**Как переиграть противника**

- RU: Бейте по постам противника на открытых клетках: там его потери выше.
- UK: Бийте по постах противника на відкритих клітинках: там його втрати вищі.
- EN: Strike enemy posts on open cells: that is where his losses are higher.

**Задание**

- RU: До контакта переставьте посты на клетки с укрытием на том же подступе.
- UK: До контакту переставте пости на клітинки з укриттям на тому ж підступі.
- EN: Before contact move your posts onto covering cells on the same approach.

**Исторические примеры**

- **waterloo1815** (классика, 1815)
  - RU: Ватерлоо, 18 июня 1815 г.: Веллингтон поставил пехоту за гребнем хребта (обратный скат), укрыв её от французской артиллерии; укреплённые фермы Угумон и Ла-Э-Сент впереди линии разбивали и поглощали французские атаки — у Угумона было связано около 14 тыс. французов.
  - UK: Ватерлоо, 18 червня 1815 р.: Веллінгтон поставив піхоту за гребенем хребта (зворотний схил), укривши її від французької артилерії; укріплені ферми Угумон і Ла-Е-Сент попереду лінії розбивали й поглинали французькі атаки — біля Угумона було скуто близько 14 тис. французів.
  - EN: Waterloo, 18 June 1815: Wellington placed his infantry behind the crest of the ridge (a reverse slope), sheltering it from French artillery; the fortified farms of Hougoumont and La Haye Sainte in front of his line broke up and absorbed French attacks — Hougoumont alone drew in about 14,000 French troops.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Waterloo
- **icds2025** (2022–2026, 2025)
  - RU: Укрепления эпохи дронов, 2025 г. (Центр безопасности им. Сагайдачного, издание ICDS): вместо опорных пунктов на 30–100 человек предлагается сеть малых скрытых позиций по 3–8 бойцов и рубежи в 400–600 м один от другого.
  - UK: Укріплення доби дронів, 2025 р. (Центр безпеки ім. Сагайдачного, видання ICDS): замість опорних пунктів на 30–100 осіб пропонується мережа малих прихованих позицій по 3–8 бійців і рубежі за 400–600 м один від одного.
  - EN: Fortification for drone warfare, 2025 (Sahaidachnyi Security Center, published by ICDS): instead of strongpoints for 30–100 people, a network of small concealed positions for three to eight soldiers, with defensive lines 400–600 m apart.
  - Источники: https://icds.ee/en/russias-war-in-ukraine-fortification-for-drone-warfare/

**Удачное отступление от правила**

- **bastogne1944** (классика, 1944)
  - RU: Бастонь, декабрь 1944 г.: 101-ю воздушно-десантную дивизию с частями 10-й танковой спешно бросили в Бастонь, где сходились семь главных дорог; в окружении с 20–21 декабря они держались до деблокады 26 декабря, лишив немецкое наступление дорожного узла.
  - UK: Бастонь, грудень 1944 р.: 101-шу повітряно-десантну дивізію з частинами 10-ї танкової спішно кинули в Бастонь, де сходилися сім головних доріг; в оточенні з 20–21 грудня вони трималися до деблокади 26 грудня, позбавивши німецький наступ дорожнього вузла.
  - EN: Bastogne, December 1944: the 101st Airborne Division with elements of the 10th Armored Division was rushed into Bastogne, where seven main roads met; encircled from 20–21 December, they held until relieved on 26 December, denying the German offensive the road junction.
  - Источники: https://en.wikipedia.org/wiki/Siege_of_Bastogne
  - Почему сработало, RU: В Бастони держали не лучшее укрытие, а узел семи дорог: ценность клетки перевесила её защиту.
  - Почему сработало, UK: У Бастоні тримали не найкраще укриття, а вузол семи доріг: цінність клітинки переважила її захист.
  - Почему сработало, EN: At Bastogne the defenders held not the best cover but a junction of seven roads: the value of the place outweighed its protection.

### P2.2 Переправы — быстро и не скапливаться / Переправи — швидко й не скупчуватися / Cross fast, do not bunch at crossings

Фаза: opening; механика: all; детектор: нет; источник: `fm3-90` (Obstacles, crossings).

**Формулировка**

- RU: Броды и мосты повышают уязвимость (×1,30 и ×1,20 к урону) и замедляют движение; их проходят быстро и под прикрытием.
- UK: Броди й мости підвищують вразливість (×1,30 і ×1,20 до урону) та сповільнюють рух; їх проходять швидко й під прикриттям.
- EN: Fords and bridges raise vulnerability (×1.30 and ×1.20 damage) and slow movement; they are crossed quickly and under cover.

**Соблюдение**

- RU: Группы проходили переправу без остановок, огонь вёлся с ближнего берега.
- UK: Групи проходили переправу без зупинок, вогонь вели з ближнього берега.
- EN: Groups crossed without stopping while fire was delivered from the near bank.

**Нарушение**

- RU: Группы стояли на переправе под огнём или подходили к ней по одной.
- UK: Групи стояли на переправі під вогнем або підходили до неї по одній.
- EN: Groups stood on a crossing under fire or arrived one by one.

**Как переиграть противника**

- RU: Держите переправу под огнём поста с дальнего берега и стреляйте по ней из орудия.
- UK: Тримайте переправу під вогнем поста з дальнього берега й стріляйте по ній з гармати.
- EN: Keep the crossing under a post’s fire from the far bank and shell it.

**Задание**

- RU: На карте с реками заранее выберите переправу и поставьте пост на ближнем берегу, прежде чем вести через неё группы.
- UK: На мапі з річками заздалегідь оберіть переправу й поставте пост на ближньому березі, перш ніж вести через неї групи.
- EN: On a river map pick the crossing in advance and post a group on the near bank before moving others across.

**Исторические примеры**

- **bilohorivka2022** (2022–2026, 2022)
  - RU: Северский Донец у Белогоровки, май 2022 г.: попытки 74-й мотострелковой бригады переправиться по понтонам 5–13 мая обнаружили дроны, и артиллерия с авиацией разбили переправы; по оценкам ISW и NYT — около 485 убитых и раненых и более 80 единиц техники.
  - UK: Сіверський Донець біля Білогорівки, травень 2022 р.: спроби 74-ї мотострілецької бригади переправитися понтонами 5–13 травня виявили дрони, і артилерія з авіацією розбили переправи; за оцінками ISW і NYT — близько 485 убитих і поранених та понад 80 одиниць техніки.
  - EN: Siverskyi Donets near Bilohorivka, May 2022: drones spotted the 74th Motor Rifle Brigade’s pontoon crossings of 5–13 May and artillery and aircraft destroyed them; ISW and the NYT estimated about 485 killed or wounded and over 80 vehicles lost.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_the_Siverskyi_Donets
- **marketGarden1944** (классика, 1944)
  - RU: «Маркет Гарден», сентябрь 1944 г.: британская 1-я воздушно-десантная дивизия высадилась до 13 км от Арнемского моста, и к мосту прорвалась лишь небольшая часть; 30-й корпус, наступавший по единственной узкой дороге, не успел, и дивизия потеряла около трёх четвертей состава.
  - UK: «Маркет Гарден», вересень 1944 р.: британська 1-ша повітряно-десантна дивізія висадилася до 13 км від Арнемського мосту, і до мосту прорвалася лише невелика частина; 30-й корпус, що наступав єдиною вузькою дорогою, не встиг, і дивізія втратила близько трьох чвертей складу.
  - EN: Market Garden, September 1944: the British 1st Airborne Division landed up to 13 km from the Arnhem bridge and only a small force reached it; XXX Corps, advancing along a single narrow road, could not arrive in time and the division lost about three-quarters of its strength.
  - Источники: https://en.wikipedia.org/wiki/Operation_Market_Garden ; https://en.wikipedia.org/wiki/Battle_of_Arnhem

**Удачное отступление от правила**

- **sedan1940** (классика, 1940)
  - RU: Седан, май 1940 г.: главный удар немцы нанесли через Арденны на Седан, а наступление группы армий «Б» в Бельгии стало отвлекающим и увлекло союзные подвижные силы на линию Диля; 13 мая XIX танковый корпус Гудериана форсировал Маас у Седана после многочасового массированного удара авиации.
  - UK: Седан, травень 1940 р.: головний удар німці завдали через Арденни на Седан, а наступ групи армій «Б» у Бельгії став відволікальним і втягнув союзні рухливі сили на лінію Діля; 13 травня XIX танковий корпус Гудеріана форсував Маас біля Седана після багатогодинного масованого удару авіації.
  - EN: Sedan, May 1940: the Germans made their main effort through the Ardennes towards Sedan while Army Group B’s attack into Belgium acted as a diversion and drew the Allied mobile forces to the Dyle line; on 13 May Guderian’s XIX Panzer Corps forced the Meuse at Sedan after hours of massed air attack.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Sedan_(1940)
  - Почему сработало, RU: У Седана Гудериан форсировал Маас в лоб, потому что многочасовой удар авиации подавил оборону на переправе.
  - Почему сработало, UK: Біля Седана Гудеріан форсував Маас у лоб, бо багатогодинний удар авіації придушив оборону на переправі.
  - Почему сработало, EN: At Sedan Guderian forced the Meuse head-on because hours of air attack had suppressed the defence of the crossing.

### P2.3 Держать ключевые клетки / Тримати ключові клітинки / Hold key cells

Фаза: start; механика: all; детектор: нет; источник: `fm3-90` (Key terrain).

**Формулировка**

- RU: Узлы дорог, высоты (+1 к обзору, ×1,15 к огню) и клетки, через которые идут многие пути к орудию, занимаются первыми.
- UK: Вузли доріг, висоти (+1 до огляду, ×1,15 до вогню) і клітинки, крізь які йдуть багато шляхів до гармати, займають першими.
- EN: Road junctions, heights (+1 sight, ×1.15 fire) and cells crossed by many routes to the gun are occupied first.

**Соблюдение**

- RU: На узлах подступов к орудию стояли свои посты до подхода противника.
- UK: На вузлах підступів до гармати стояли свої пости до підходу противника.
- EN: Own posts held the nodes on the approaches to the gun before the enemy arrived.

**Нарушение**

- RU: Противник первым занял высоту или узел и вёл с них огонь и наблюдение.
- UK: Противник першим зайняв висоту чи вузол і вів з них вогонь і спостереження.
- EN: The enemy took a height or node first and observed and fired from it.

**Как переиграть противника**

- RU: Выбивайте противника с высоты огнём нескольких постов с разных сторон.
- UK: Вибивайте противника з висоти вогнем кількох постів з різних боків.
- EN: Drive the enemy off a height with fire from several posts on different sides.

**Задание**

- RU: Перед боем отметьте на карте две ключевые клетки на подступах к своему орудию и займите их первыми приказами.
- UK: Перед боєм позначте на мапі дві ключові клітинки на підступах до своєї гармати й займіть їх першими наказами.
- EN: Before the battle mark two key cells on the approaches to your gun and take them with your first orders.

**Исторические примеры**

- **bastogne1944** (классика, 1944)
  - RU: Бастонь, декабрь 1944 г.: 101-ю воздушно-десантную дивизию с частями 10-й танковой спешно бросили в Бастонь, где сходились семь главных дорог; в окружении с 20–21 декабря они держались до деблокады 26 декабря, лишив немецкое наступление дорожного узла.
  - UK: Бастонь, грудень 1944 р.: 101-шу повітряно-десантну дивізію з частинами 10-ї танкової спішно кинули в Бастонь, де сходилися сім головних доріг; в оточенні з 20–21 грудня вони трималися до деблокади 26 грудня, позбавивши німецький наступ дорожнього вузла.
  - EN: Bastogne, December 1944: the 101st Airborne Division with elements of the 10th Armored Division was rushed into Bastogne, where seven main roads met; encircled from 20–21 December, they held until relieved on 26 December, denying the German offensive the road junction.
  - Источники: https://en.wikipedia.org/wiki/Siege_of_Bastogne
- **bulge1944** (классика, 1944)
  - RU: Арденны, декабрь 1944 г.: немецкое наступление выдохлось, не дойдя до Мааса, — острие остановили 24 декабря у Фуа-Нотр-Дам; сказались нехватка горючего и боеприпасов и упорная оборона дорожных узлов Сен-Вит (16–21 декабря вместо одного дня по плану) и Бастонь.
  - UK: Арденни, грудень 1944 р.: німецький наступ видихся, не дійшовши до Маасу, — вістря зупинили 24 грудня біля Фуа-Нотр-Дам; далися взнаки брак пального й боєприпасів та вперта оборона дорожніх вузлів Сен-Віт (16–21 грудня замість одного дня за планом) і Бастонь.
  - EN: Ardennes, December 1944: the German offensive ran out of steam short of the Meuse — its spearhead was stopped at Foy-Notre-Dame on 24 December; fuel and ammunition shortages and the stubborn defence of the road junctions of St. Vith (16–21 December instead of one day as planned) and Bastogne told.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_the_Bulge ; https://en.wikipedia.org/wiki/Battle_of_St._Vith
- **hostomel2022** (2022–2026, 2022)
  - RU: Гостомель, 24 февраля 2022 г.: российский вертолётный десант захватил аэродром, но вечерняя украинская контратака отбросила его, и транспортные Ил-76 с подкреплением сесть не смогли; аэродром перешёл под российский контроль лишь 25 февраля, с подходом наземных сил, и был оставлен при отходе из-под Киева.
  - UK: Гостомель, 24 лютого 2022 р.: російський вертолітний десант захопив аеродром, але вечірня українська контратака відкинула його, і транспортні Іл-76 із підкріпленням сісти не змогли; аеродром перейшов під російський контроль лише 25 лютого, з підходом наземних сил, і був залишений під час відходу з-під Києва.
  - EN: Hostomel, 24 February 2022: a Russian helicopter-borne assault took the airfield, but a Ukrainian counterattack that evening pushed it back and the Il-76 transports with reinforcements could not land; Russian control came only on 25 February with ground forces, and the airfield was abandoned in the withdrawal from Kyiv.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Antonov_Airport

**Удачное отступление от правила**

- **austerlitz1805** (классика, 1805)
  - RU: Аустерлиц, 2 декабря 1805 г.: Наполеон намеренно ослабил правый фланг и оставил союзникам Праценские высоты, чтобы втянуть их в атаку на свой правый фланг; затем корпус Сульта ударом в центр взял высоты и рассёк союзную армию.
  - UK: Аустерліц, 2 грудня 1805 р.: Наполеон навмисно послабив правий фланг і залишив союзникам Праценські висоти, щоб втягнути їх в атаку на свій правий фланг; потім корпус Сульта ударом у центр узяв висоти й розсік союзну армію.
  - EN: Austerlitz, 2 December 1805: Napoleon deliberately weakened his right flank and left the Pratzen Heights to the Allies to draw them into attacking it; Soult’s corps then struck the centre, took the heights and split the Allied army.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Austerlitz
  - Почему сработало, RU: Наполеон сам отдал Праценские высоты, чтобы выманить союзников, и взял их обратно ударом в центр.
  - Почему сработало, UK: Наполеон сам віддав Праценські висоти, щоб виманити союзників, і взяв їх назад ударом у центр.
  - Почему сработало, EN: Napoleon gave up the Pratzen Heights himself to lure the Allies, then retook them with a blow at the centre.

## П3. Охранение и разведка / Охорона і розвідка / Security and reconnaissance

- RU: Каждый подступ прикрывается охранением впереди главных сил, а противник и его орудие обнаруживаются раньше, чем вступают в бой.
- UK: Кожен підступ прикривається охороною попереду головних сил, а противник і його гармата виявляються раніше, ніж вступають у бій.
- EN: Every avenue of approach is screened ahead of the main body, and the enemy and his gun are found before they engage.
- Источник: `fm3-90`
- Примеры: waterloo1815, suomussalmi1939, kyiv2022

### P3.1 Растяжки на всех подступах / Розтяжки на всіх підступах / Tripwires on every approach

Фаза: start; механика: all; детектор: да; источник: `fm3-90` (8-43, 9-7: local security).

**Формулировка**

- RU: До первого контакта на каждом направлении (левый фланг, центр, правый фланг) стоит пост впереди баз: колонна противника останавливается при касании поста.
- UK: До першого контакту на кожному напрямку (лівий фланг, центр, правий фланг) стоїть пост попереду баз: колона противника зупиняється при дотику до поста.
- EN: Before first contact every axis (left, centre, right) has a post ahead of the bases: an enemy column stops when it touches a post.

**Соблюдение**

- RU: К контакту посты стояли впереди баз на всех трёх направлениях.
- UK: На момент контакту пости стояли попереду баз на всіх трьох напрямках.
- EN: At contact posts stood ahead of the bases on all three axes.

**Нарушение**

- RU: Хотя бы одно направление осталось без поста впереди баз.
- UK: Хоча б один напрямок лишився без поста попереду баз.
- EN: At least one axis had no post ahead of the bases.

**Как переиграть противника**

- RU: Ищите направление без охранения и ведите туда колонну по кратчайшему пути.
- UK: Шукайте напрямок без охорони й ведіть туди колону найкоротшим шляхом.
- EN: Find the unscreened axis and send a column down it by the shortest route.

**Задание**

- RU: Первыми 3–4 приказами боя выставьте малые посты (5–7 бойцов) на левом фланге, в центре и на правом фланге впереди баз.
- UK: Першими 3–4 наказами бою виставте малі пости (5–7 бійців) на лівому фланзі, у центрі та на правому фланзі попереду баз.
- EN: With the first 3–4 orders of the battle place small posts (5–7 troops) on the left, in the centre and on the right ahead of your bases.

**Исторические примеры**

- **waterloo1815** (классика, 1815)
  - RU: Ватерлоо, 18 июня 1815 г.: Веллингтон поставил пехоту за гребнем хребта (обратный скат), укрыв её от французской артиллерии; укреплённые фермы Угумон и Ла-Э-Сент впереди линии разбивали и поглощали французские атаки — у Угумона было связано около 14 тыс. французов.
  - UK: Ватерлоо, 18 червня 1815 р.: Веллінгтон поставив піхоту за гребенем хребта (зворотний схил), укривши її від французької артилерії; укріплені ферми Угумон і Ла-Е-Сент попереду лінії розбивали й поглинали французькі атаки — біля Угумона було скуто близько 14 тис. французів.
  - EN: Waterloo, 18 June 1815: Wellington placed his infantry behind the crest of the ridge (a reverse slope), sheltering it from French artillery; the fortified farms of Hougoumont and La Haye Sainte in front of his line broke up and absorbed French attacks — Hougoumont alone drew in about 14,000 French troops.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Waterloo
- **suomussalmi1939** (классика, 1939)
  - RU: Суомуссалми, декабрь 1939 – январь 1940 г.: подвижные финские лыжные отряды рассекли привязанные к дорогам советские 163-ю и 44-ю дивизии на изолированные «мотти» и уничтожили их по частям.
  - UK: Суомуссалмі, грудень 1939 – січень 1940 р.: рухливі фінські лижні загони розсікли прив’язані до доріг радянські 163-тю і 44-ту дивізії на ізольовані «мотті» та знищили їх частинами.
  - EN: Suomussalmi, December 1939 – January 1940: mobile Finnish ski troops cut the road-bound Soviet 163rd and 44th Divisions into isolated pockets (“motti”) and destroyed them piecemeal.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Suomussalmi ; https://en.wikipedia.org/wiki/Pocket_(military)
- **kyiv2022** (2022–2026, 2022)
  - RU: Киевское направление, февраль–апрель 2022 г.: российские колонны, наступавшие по дорогам из Беларуси, застряли (колонна севернее Киева к 28 февраля растянулась примерно на 64 км) из-за провалов снабжения и сопротивления — по украинским данным, засад малых групп, подорванных мостов и артиллерии по колоннам; к началу апреля войска ушли из Киевской области.
  - UK: Київський напрямок, лютий–квітень 2022 р.: російські колони, що наступали дорогами з Білорусі, застрягли (колона на північ від Києва до 28 лютого розтяглася приблизно на 64 км) через провали постачання й опір — за українськими даними, засідки малих груп, підірвані мости й артилерію по колонах; на початку квітня війська пішли з Київської області.
  - EN: Kyiv axis, February–April 2022: Russian columns advancing on roads from Belarus stalled (the convoy north of Kyiv had grown to about 64 km by 28 February) through supply failures and resistance — reportedly small-unit ambushes, demolished bridges and artillery on the convoys; by early April the forces had left the Kyiv region.
  - Источники: https://en.wikipedia.org/wiki/Kyiv_offensive_(2022)

**Удачное отступление от правила**

- **torresVedras1810** (классика, 1810)
  - RU: Линии Торрес-Ведрас, 1809–1810 гг.: Веллингтон с ноября 1809 г. в тайне построил укреплённые линии севернее Лиссабона. Массена вышел к ним 11 октября 1810 г., после неудачной разведки боем у Собрала признал их слишком сильными и в середине ноября отошёл из-за нехватки продовольствия и фуража; в марте 1811 г. его голодающая армия ушла из Португалии.
  - UK: Лінії Торрес-Ведрас, 1809–1810 рр.: Веллінгтон з листопада 1809 р. таємно збудував укріплені лінії на північ від Лісабона. Массена вийшов до них 11 жовтня 1810 р., після невдалої розвідки боєм біля Собрала визнав їх надто сильними й у середині листопада відійшов через брак продовольства й фуражу; у березні 1811 р. його голодна армія залишила Португалію.
  - EN: Lines of Torres Vedras, 1809–1810: from November 1809 Wellington had fortified lines built north of Lisbon in great secrecy. Masséna reached them on 11 October 1810, judged them too strong after a failed probe at Sobral and fell back in mid-November for lack of food and fodder; his starving army left Portugal in March 1811.
  - Источники: https://en.wikipedia.org/wiki/Lines_of_Torres_Vedras
  - Почему сработало, RU: Веллингтон не стал удерживать передний край и отошёл за подготовленные линии, где наступление противника выдохлось само.
  - Почему сработало, UK: Веллінгтон не став утримувати передній край і відійшов за підготовлені лінії, де наступ противника видихся сам.
  - Почему сработало, EN: Wellington did not hold forward and fell back behind prepared lines, where the enemy offensive ran out of steam by itself.

### P3.2 Увидеть противника раньше контакта / Побачити противника раніше за контакт / See the enemy before contact

Фаза: start; механика: all; детектор: да; источник: `fm3-90` (Reconnaissance and security).

**Формулировка**

- RU: Первая колонна противника должна быть замечена за несколько секунд до столкновения, чтобы успеть развернуть пост (готовность — 3 с и больше).
- UK: Першу колону противника треба помітити за кілька секунд до зіткнення, щоб встигнути розгорнути пост (готовність — 3 с і більше).
- EN: The first enemy column should be seen several seconds before the clash so a post can deploy (readiness takes 3 s or more).

**Соблюдение**

- RU: Колонну противника заметили за 5 с и более до контакта.
- UK: Колону противника помітили за 5 с і більше до контакту.
- EN: The enemy column was seen 5 s or more before contact.

**Нарушение**

- RU: Противник появился в поле зрения меньше чем за 2 с до контакта.
- UK: Противник з’явився в полі зору менш ніж за 2 с до контакту.
- EN: The enemy came into view less than 2 s before contact.

**Как переиграть противника**

- RU: Идите по клеткам, которые противник не видит, и выходите на его посты внезапно.
- UK: Ідіть клітинками, яких противник не бачить, і виходьте на його пости раптово.
- EN: Move through cells the enemy cannot see and come upon his posts by surprise.

**Задание**

- RU: Поставьте наблюдателя на высоту или край леса, откуда виден главный подступ противника.
- UK: Поставте спостерігача на висоту чи край лісу, звідки видно головний підступ противника.
- EN: Place an observer on a height or wood edge that overlooks the enemy’s main approach.

**Исторические примеры**

- **midway1942** (классика, 1942)
  - RU: Мидуэй, июнь 1942 г.: американцы первыми обнаружили японское авианосное соединение и нанесли удар раньше, чем японцы нашли американские авианосцы; все четыре японских ударных авианосца были потоплены ценой «Йорктауна».
  - UK: Мідвей, червень 1942 р.: американці першими виявили японське авіаносне з’єднання й ударили раніше, ніж японці знайшли американські авіаносці; усі чотири японські ударні авіаносці було потоплено ціною «Йорктауна».
  - EN: Midway, June 1942: US forces located the Japanese carrier force first and struck before the Japanese had found the US carriers; all four Japanese fleet carriers were sunk for the loss of USS Yorktown.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Midway
- **bilohorivka2022** (2022–2026, 2022)
  - RU: Северский Донец у Белогоровки, май 2022 г.: попытки 74-й мотострелковой бригады переправиться по понтонам 5–13 мая обнаружили дроны, и артиллерия с авиацией разбили переправы; по оценкам ISW и NYT — около 485 убитых и раненых и более 80 единиц техники.
  - UK: Сіверський Донець біля Білогорівки, травень 2022 р.: спроби 74-ї мотострілецької бригади переправитися понтонами 5–13 травня виявили дрони, і артилерія з авіацією розбили переправи; за оцінками ISW і NYT — близько 485 убитих і поранених та понад 80 одиниць техніки.
  - EN: Siverskyi Donets near Bilohorivka, May 2022: drones spotted the 74th Motor Rifle Brigade’s pontoon crossings of 5–13 May and artillery and aircraft destroyed them; ISW and the NYT estimated about 485 killed or wounded and over 80 vehicles lost.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_the_Siverskyi_Donets

**Удачное отступление от правила**

- **alamein1942** (классика, 1942)
  - RU: Эль-Аламейн, октябрь 1942 г.: в операции «Бертрам» около 500 макетов танков, ложный водопровод и маскировка танков под грузовики убедили противника, что главный удар будет на юге и на два дня позже.
  - UK: Ель-Аламейн, жовтень 1942 р.: в операції «Бертрам» близько 500 макетів танків, фальшивий водогін і маскування танків під вантажівки переконали противника, що головний удар буде на півдні й на два дні пізніше.
  - EN: El Alamein, October 1942: Operation Bertram used about 500 dummy tanks, a dummy water pipeline and canopies that made tanks look like lorries to make the Axis expect the main attack in the south and two days later.
  - Источники: https://en.wikipedia.org/wiki/Operation_Bertram
  - Почему сработало, RU: Под Эль-Аламейном британцы не могли скрыть само сосредоточение и вместо этого замаскировали, где и когда будет удар.
  - Почему сработало, UK: Під Ель-Аламейном британці не могли приховати саме зосередження й натомість замаскували, де й коли буде удар.
  - Почему сработало, EN: At El Alamein the British could not hide the build-up itself and disguised instead where and when the blow would fall.

### P3.3 Найти чужое орудие / Знайти чужу гармату / Find the enemy gun

Фаза: turning; механика: all; детектор: нет; источник: `rusi-2025` (Counter-reconnaissance).

**Формулировка**

- RU: Разведка ищет прежде всего орудие противника: найденное орудие можно обстрелять и спланировать на него бросок.
- UK: Розвідка шукає насамперед гармату противника: знайдену гармату можна обстріляти й спланувати на неї кидок.
- EN: Reconnaissance looks above all for the enemy gun: once found it can be shelled and a thrust planned against it.

**Соблюдение**

- RU: Орудие противника было обнаружено до финала.
- UK: Гармату противника виявили до фіналу.
- EN: The enemy gun was located before the finale.

**Нарушение**

- RU: До финала орудие противника ни разу не было видно.
- UK: До фіналу гармату противника жодного разу не було видно.
- EN: The enemy gun was never seen before the finale.

**Как переиграть противника**

- RU: Уничтожайте наблюдателей противника у своего тыла, пока они не увидели орудие.
- UK: Знищуйте спостерігачів противника біля свого тилу, поки вони не побачили гармату.
- EN: Destroy enemy observers near your rear before they see your gun.

**Задание**

- RU: Выведите малую группу на клетку, с которой видна фланговая колонна тыла противника, и держите её там.
- UK: Виведіть малу групу на клітинку, з якої видно флангову колону тилу противника, і тримайте її там.
- EN: Push a small group to a cell overlooking a flank column of the enemy rear and keep it there.

**Исторические примеры**

- **midway1942** (классика, 1942)
  - RU: Мидуэй, июнь 1942 г.: американцы первыми обнаружили японское авианосное соединение и нанесли удар раньше, чем японцы нашли американские авианосцы; все четыре японских ударных авианосца были потоплены ценой «Йорктауна».
  - UK: Мідвей, червень 1942 р.: американці першими виявили японське авіаносне з’єднання й ударили раніше, ніж японці знайшли американські авіаносці; усі чотири японські ударні авіаносці було потоплено ціною «Йорктауна».
  - EN: Midway, June 1942: US forces located the Japanese carrier force first and struck before the Japanese had found the US carriers; all four Japanese fleet carriers were sunk for the loss of USS Yorktown.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Midway
- **tannenberg1914** (классика, 1914)
  - RU: Танненберг, август 1914 г.: русская 2-я армия передавала приказы по радио незашифрованными; перехваты вместе с захваченной картой помогли немцам сосредоточиться против армии Самсонова и окружить её к 29 августа.
  - UK: Танненберг, серпень 1914 р.: російська 2-га армія передавала накази радіо незашифрованими; перехоплення разом із захопленою мапою допомогли німцям зосередитися проти армії Самсонова й оточити її до 29 серпня.
  - EN: Tannenberg, August 1914: the Russian Second Army sent its orders by radio unencrypted; the intercepts, together with a captured map, helped the Germans concentrate against Samsonov’s army and encircle it by 29 August.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Tannenberg
- **kherson2022** (2022–2026, 2022)
  - RU: Херсон, 2022 г.: удары HIMARS по Антоновскому и Дарьевскому мостам, переправе у Каховской ГЭС, складам боеприпасов и пунктам управления к осени почти отрезали российские войска на правом берегу Днепра от снабжения; 9 ноября Россия объявила об отходе, 11 ноября ВСУ вошли в город.
  - UK: Херсон, 2022 р.: удари HIMARS по Антонівському й Дар’ївському мостах, переправі біля Каховської ГЕС, складах боєприпасів і пунктах управління до осені майже відрізали російські війська на правому березі Дніпра від постачання; 9 листопада Росія оголосила про відхід, 11 листопада ЗСУ увійшли в місто.
  - EN: Kherson, 2022: HIMARS strikes on the Antonivskyi and Daryivka bridges, the Kakhovka dam crossing, ammunition depots and command posts had by autumn largely cut Russian forces on the right bank of the Dnipro off from supply; Russia announced its withdrawal on 9 November and Ukrainian troops entered the city on 11 November.
  - Источники: https://en.wikipedia.org/wiki/2022_Kherson_counteroffensive

**Удачное отступление от правила**

- **cambrai1917** (классика, 1917)
  - RU: Камбре, 20 ноября 1917 г.: около 437 танков и 1003 орудия, стрелявшие без пристрелки, добились внезапности и вклинились в линию Гинденбурга до 8 км; развить успех было нечем, и после немецкого контрудара 30 ноября бо́льшая часть захваченного была оставлена к 7 декабря.
  - UK: Камбре, 20 листопада 1917 р.: близько 437 танків і 1003 гармати, що стріляли без пристрілки, досягли раптовості й вклинилися в лінію Гінденбурга до 8 км; розвинути успіх не було чим, і після німецького контрудару 30 листопада більшу частину захопленого було залишено до 7 грудня.
  - EN: Cambrai, 20 November 1917: about 437 tanks and 1,003 guns firing without prior registration achieved surprise and broke up to 8 km into the Hindenburg Line; exploitation faltered, and after the German counterattack of 30 November most gains were given up by 7 December.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Cambrai_(1917)
  - Почему сработало, RU: Под Камбре артиллерия стреляла без пристрелки по расчётным данным и именно этим добилась внезапности.
  - Почему сработало, UK: Під Камбре артилерія стріляла без пристрілки за розрахунковими даними й саме цим досягла раптовості.
  - Почему сработало, EN: At Cambrai the artillery fired without registration from predicted data and gained surprise precisely by that.

## П4. Глубина и взаимная поддержка / Глибина і взаємна підтримка / Depth and mutual support

- RU: Оборона строится в несколько полос, и каждый пост прикрыт огнём соседнего, чтобы противник не мог атаковать один, не попав под огонь другого.
- UK: Оборону будують у кілька смуг, і кожен пост прикритий вогнем сусіднього, щоб противник не міг атакувати один, не потрапивши під вогонь іншого.
- EN: Defence is built in several belts and every post is covered by its neighbour’s fire, so the enemy cannot attack one without coming under fire from another.
- Источник: `fm3-90`
- Примеры: kursk1943, waterloo1815, zaporizhzhia2023

### P4.1 Пост под огнём соседа / Пост під вогнем сусіда / Each post covered by a neighbour

Фаза: start; механика: all; детектор: да; источник: `fm3-90` (2-21/22: mutual support).

**Формулировка**

- RU: Каждый пост стоит в дальности огня соседнего готового поста (дальность 1/2/3/4 клетки при численности <20/20–49/50–74/75+).
- UK: Кожен пост стоїть у дальності вогню сусіднього готового поста (дальність 1/2/3/4 клітинки при чисельності <20/20–49/50–74/75+).
- EN: Every post stands within fire range of a neighbouring ready post (range 1/2/3/4 cells at <20/20–49/50–74/75+ troops).

**Соблюдение**

- RU: Не меньше 60% постов к контакту были прикрыты огнём соседа.
- UK: Не менше 60% постів на момент контакту були прикриті вогнем сусіда.
- EN: At least 60% of the posts were covered by a neighbour’s fire at contact.

**Нарушение**

- RU: Три четверти постов и больше стояли вне огня соседей.
- UK: Три чверті постів і більше стояли поза вогнем сусідів.
- EN: Three quarters of the posts or more stood outside their neighbours’ fire.

**Как переиграть противника**

- RU: Атакуйте одиночные посты по очереди: каждый из них отвечает один.
- UK: Атакуйте поодинокі пости по черзі: кожен з них відповідає сам.
- EN: Attack isolated posts one at a time: each answers alone.

**Задание**

- RU: Ставьте посты парами так, чтобы соседний пост доставал огнём до клетки первого.
- UK: Ставте пости парами так, щоб сусідній пост діставав вогнем до клітинки першого.
- EN: Place posts in pairs so that the neighbouring post reaches the first one’s cell with its fire.

**Исторические примеры**

- **waterloo1815** (классика, 1815)
  - RU: Ватерлоо, 18 июня 1815 г.: Веллингтон поставил пехоту за гребнем хребта (обратный скат), укрыв её от французской артиллерии; укреплённые фермы Угумон и Ла-Э-Сент впереди линии разбивали и поглощали французские атаки — у Угумона было связано около 14 тыс. французов.
  - UK: Ватерлоо, 18 червня 1815 р.: Веллінгтон поставив піхоту за гребенем хребта (зворотний схил), укривши її від французької артилерії; укріплені ферми Угумон і Ла-Е-Сент попереду лінії розбивали й поглинали французькі атаки — біля Угумона було скуто близько 14 тис. французів.
  - EN: Waterloo, 18 June 1815: Wellington placed his infantry behind the crest of the ridge (a reverse slope), sheltering it from French artillery; the fortified farms of Hougoumont and La Haye Sainte in front of his line broke up and absorbed French attacks — Hougoumont alone drew in about 14,000 French troops.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Waterloo
- **vuhledar2023** (2022–2026, 2023)
  - RU: Угледар, январь–февраль 2023 г.: российские морские пехотные бригады раз за разом атаковали бронеколоннами по открытой заминированной местности; мины, артиллерия и противотанковый огонь останавливали атаки, наступление захлебнулось, а 155-я бригада, по оценке Минобороны Великобритании, понесла крайне высокие потери.
  - UK: Вугледар, січень–лютий 2023 р.: російські бригади морської піхоти раз у раз атакували бронеколонами по відкритій замінованій місцевості; міни, артилерія та протитанковий вогонь зупиняли атаки, наступ захлинувся, а 155-та бригада, за оцінкою Міноборони Великої Британії, зазнала надзвичайно високих втрат.
  - EN: Vuhledar, January–February 2023: Russian naval infantry brigades repeatedly attacked with armoured columns across open, heavily mined ground; mines, artillery and anti-tank fire stopped the attacks, the offensive stalled and, according to the UK Ministry of Defence, the 155th Brigade apparently suffered extremely high casualties.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Vuhledar ; https://www.rferl.org/a/ukraine-russia-battle-vuhledar/32276547.html

**Удачное отступление от правила**

- **suomussalmi1939** (классика, 1939)
  - RU: Суомуссалми, декабрь 1939 – январь 1940 г.: подвижные финские лыжные отряды рассекли привязанные к дорогам советские 163-ю и 44-ю дивизии на изолированные «мотти» и уничтожили их по частям.
  - UK: Суомуссалмі, грудень 1939 – січень 1940 р.: рухливі фінські лижні загони розсікли прив’язані до доріг радянські 163-тю і 44-ту дивізії на ізольовані «мотті» та знищили їх частинами.
  - EN: Suomussalmi, December 1939 – January 1940: mobile Finnish ski troops cut the road-bound Soviet 163rd and 44th Divisions into isolated pockets (“motti”) and destroyed them piecemeal.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Suomussalmi ; https://en.wikipedia.org/wiki/Pocket_(military)
  - Почему сработало, RU: Под Суомуссалми финские отряды действовали порознь, без взаимной огневой поддержки, но превосходили противника в подвижности.
  - Почему сработало, UK: Під Суомуссалмі фінські загони діяли окремо, без взаємної вогневої підтримки, але переважали противника в рухливості.
  - Почему сработало, EN: At Suomussalmi Finnish detachments fought apart, without mutual fire support, but outmatched the enemy in mobility.

### P4.2 Две полосы обороны / Дві смуги оборони / Two defensive belts

Фаза: start; механика: all; детектор: да; источник: `fm3-90` (9-28: defence in depth).

**Формулировка**

- RU: Оборона на своей половине строится минимум в две полосы с разрывом в 1–2 клетки, чтобы прорыв первой упирался во вторую.
- UK: Оборону на своїй половині будують щонайменше у дві смуги з розривом 1–2 клітинки, щоб прорив першої впирався в другу.
- EN: Defence on your half is built in at least two belts 1–2 cells apart, so a breach of the first runs into the second.

**Соблюдение**

- RU: Посты к контакту были расставлены в глубину на две клетки и больше.
- UK: Пости на момент контакту були розставлені в глибину на дві клітинки й більше.
- EN: At contact posts were deployed two cells or more in depth.

**Нарушение**

- RU: Все посты стояли в одну линию.
- UK: Усі пости стояли в одну лінію.
- EN: All posts stood in a single line.

**Как переиграть противника**

- RU: Прорвите линию в одном месте: за ней нет второй полосы.
- UK: Проривайте лінію в одному місці: за нею немає другої смуги.
- EN: Break the line at one point: there is no second belt behind it.

**Задание**

- RU: Поставьте хотя бы два поста на 1–2 клетки позади передних — вторую полосу.
- UK: Поставте хоча б два пости на 1–2 клітинки позаду передніх — другу смугу.
- EN: Place at least two posts 1–2 cells behind the forward ones as a second belt.

**Исторические примеры**

- **kursk1943** (классика, 1943)
  - RU: Курск, 1943 г.: зная о готовящемся ударе, советские фронты с апреля по июль построили оборону в глубину — по три главные полосы и тыловые рубежи, около 500 тыс. противотанковых мин, противотанковые опорные пункты; выдержав удар, они перешли в контрнаступление («Кутузов» с 12 июля, «Полководец Румянцев» с 3 августа) с вводом резервов, включая Степной фронт.
  - UK: Курськ, 1943 р.: знаючи про підготовку удару, радянські фронти з квітня по липень збудували оборону в глибину — по три головні смуги й тилові рубежі, близько 500 тис. протитанкових мін, протитанкові опорні пункти; витримавши удар, вони перейшли в контрнаступ («Кутузов» з 12 липня, «Полководець Румянцев» з 3 серпня) із введенням резервів, зокрема Степового фронту.
  - EN: Kursk, 1943: forewarned of the attack, the Soviet fronts built a defence in depth from April to July — three main belts each plus rear lines, some 500,000 anti-tank mines and anti-tank strongpoints; having absorbed the blow they counterattacked (Kutuzov from 12 July, Polkovodets Rumyantsev from 3 August) with reserves including the Steppe Front.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Kursk
- **zaporizhzhia2023** (2022–2026, 2023)
  - RU: Запорожское направление, 2023 г.: главный удар ВСУ от Орехова встретил эшелонированную оборону — три подготовленных рубежа («линия Суровикина»), плотные минные поля; к 23 августа взяли Работино, до Токмака не дошли. RUSI отметил, что силы распылили по нескольким направлениям в ущерб главному.
  - UK: Запорізький напрямок, 2023 р.: головний удар ЗСУ від Оріхова натрапив на ешелоновану оборону — три підготовлені рубежі («лінія Суровікіна»), щільні мінні поля; до 23 серпня взяли Роботине, до Токмака не дійшли. RUSI зазначив, що сили розпорошили на кілька напрямків на шкоду головному.
  - EN: Zaporizhzhia axis, 2023: Ukraine’s main effort from Orikhiv met a defence in depth — three prepared lines (the “Surovikin line”) and dense minefields; Robotyne was taken by 23 August and Tokmak was never reached. RUSI found that forces were spread across several axes at the expense of the main effort.
  - Источники: https://en.wikipedia.org/wiki/2023_Ukrainian_counteroffensive ; https://rusi.org/explore-our-research/publications/special-resources/preliminary-lessons-ukraines-offensive-operations-2022-23

**Удачное отступление от правила**

- **bastogne1944** (классика, 1944)
  - RU: Бастонь, декабрь 1944 г.: 101-ю воздушно-десантную дивизию с частями 10-й танковой спешно бросили в Бастонь, где сходились семь главных дорог; в окружении с 20–21 декабря они держались до деблокады 26 декабря, лишив немецкое наступление дорожного узла.
  - UK: Бастонь, грудень 1944 р.: 101-шу повітряно-десантну дивізію з частинами 10-ї танкової спішно кинули в Бастонь, де сходилися сім головних доріг; в оточенні з 20–21 грудня вони трималися до деблокади 26 грудня, позбавивши німецький наступ дорожнього вузла.
  - EN: Bastogne, December 1944: the 101st Airborne Division with elements of the 10th Armored Division was rushed into Bastogne, where seven main roads met; encircled from 20–21 December, they held until relieved on 26 December, denying the German offensive the road junction.
  - Источники: https://en.wikipedia.org/wiki/Siege_of_Bastogne
  - Почему сработало, RU: Бастонь держалась круговой обороной без глубины, потому что защищала один узел и ждала деблокады.
  - Почему сработало, UK: Бастонь трималася круговою обороною без глибини, бо захищала один вузол і чекала деблокади.
  - Почему сработало, EN: Bastogne held with an all-round defence without depth because it guarded a single node and awaited relief.

### P4.3 Огневой мешок на подступе / Вогневий мішок на підступі / Kill zone on the approach

Фаза: opening; механика: all; детектор: нет; источник: `fm3-90` (8-40/41: engagement area).

**Формулировка**

- RU: Клетка, через которую пойдёт противник, должна быть в огне двух и более постов с разных сторон: огонь поста делится между целями, а несколько постов бьют одну.
- UK: Клітинка, крізь яку піде противник, має бути у вогні двох і більше постів з різних боків: вогонь поста ділиться між цілями, а кілька постів б’ють одну.
- EN: The cell the enemy will pass must be under the fire of two or more posts from different sides: a post’s fire is split among its targets, while several posts converge on one.

**Соблюдение**

- RU: Атакующая группа попала под огонь двух и более постов.
- UK: Атакуюча група потрапила під вогонь двох і більше постів.
- EN: The attacking group came under fire from two or more posts.

**Нарушение**

- RU: Атакующая группа встретила один пост, который бился один на один.
- UK: Атакуюча група зустріла один пост, що бився сам на сам.
- EN: The attacking group met a single post fighting one-on-one.

**Как переиграть противника**

- RU: Обходите клетку, простреливаемую с двух сторон, или ослабьте одну из сторон огнём орудия.
- UK: Обходьте клітинку, що прострілюється з двох боків, або послабте один бік вогнем гармати.
- EN: Bypass a cell covered from two sides, or weaken one side with your gun.

**Задание**

- RU: Выберите клетку на главном подступе и поставьте вокруг неё три поста по 5–10 бойцов.
- UK: Оберіть клітинку на головному підступі й поставте довкола неї три пости по 5–10 бійців.
- EN: Pick a cell on the main approach and place three posts of 5–10 troops around it.

**Исторические примеры**

- **kursk1943** (классика, 1943)
  - RU: Курск, 1943 г.: зная о готовящемся ударе, советские фронты с апреля по июль построили оборону в глубину — по три главные полосы и тыловые рубежи, около 500 тыс. противотанковых мин, противотанковые опорные пункты; выдержав удар, они перешли в контрнаступление («Кутузов» с 12 июля, «Полководец Румянцев» с 3 августа) с вводом резервов, включая Степной фронт.
  - UK: Курськ, 1943 р.: знаючи про підготовку удару, радянські фронти з квітня по липень збудували оборону в глибину — по три головні смуги й тилові рубежі, близько 500 тис. протитанкових мін, протитанкові опорні пункти; витримавши удар, вони перейшли в контрнаступ («Кутузов» з 12 липня, «Полководець Румянцев» з 3 серпня) із введенням резервів, зокрема Степового фронту.
  - EN: Kursk, 1943: forewarned of the attack, the Soviet fronts built a defence in depth from April to July — three main belts each plus rear lines, some 500,000 anti-tank mines and anti-tank strongpoints; having absorbed the blow they counterattacked (Kutuzov from 12 July, Polkovodets Rumyantsev from 3 August) with reserves including the Steppe Front.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Kursk
- **vuhledar2023** (2022–2026, 2023)
  - RU: Угледар, январь–февраль 2023 г.: российские морские пехотные бригады раз за разом атаковали бронеколоннами по открытой заминированной местности; мины, артиллерия и противотанковый огонь останавливали атаки, наступление захлебнулось, а 155-я бригада, по оценке Минобороны Великобритании, понесла крайне высокие потери.
  - UK: Вугледар, січень–лютий 2023 р.: російські бригади морської піхоти раз у раз атакували бронеколонами по відкритій замінованій місцевості; міни, артилерія та протитанковий вогонь зупиняли атаки, наступ захлинувся, а 155-та бригада, за оцінкою Міноборони Великої Британії, зазнала надзвичайно високих втрат.
  - EN: Vuhledar, January–February 2023: Russian naval infantry brigades repeatedly attacked with armoured columns across open, heavily mined ground; mines, artillery and anti-tank fire stopped the attacks, the offensive stalled and, according to the UK Ministry of Defence, the 155th Brigade apparently suffered extremely high casualties.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Vuhledar ; https://www.rferl.org/a/ukraine-russia-battle-vuhledar/32276547.html

**Удачное отступление от правила**

- **suomussalmi1939** (классика, 1939)
  - RU: Суомуссалми, декабрь 1939 – январь 1940 г.: подвижные финские лыжные отряды рассекли привязанные к дорогам советские 163-ю и 44-ю дивизии на изолированные «мотти» и уничтожили их по частям.
  - UK: Суомуссалмі, грудень 1939 – січень 1940 р.: рухливі фінські лижні загони розсікли прив’язані до доріг радянські 163-тю і 44-ту дивізії на ізольовані «мотті» та знищили їх частинами.
  - EN: Suomussalmi, December 1939 – January 1940: mobile Finnish ski troops cut the road-bound Soviet 163rd and 44th Divisions into isolated pockets (“motti”) and destroyed them piecemeal.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Suomussalmi ; https://en.wikipedia.org/wiki/Pocket_(military)
  - Почему сработало, RU: Финны под Суомуссалми не строили огневых мешков, а рассекали колонны на части подвижными отрядами.
  - Почему сработало, UK: Фіни під Суомуссалмі не будували вогневих мішків, а розсікали колони на частини рухливими загонами.
  - Почему сработало, EN: At Suomussalmi the Finns built no kill zones but cut the columns into pieces with mobile detachments.

## П5. Готовность обороны / Готовність оборони / Prepared defence

- RU: Оборона подготовлена, если она готова к моменту контакта: пост занят и развёрнут раньше, чем к нему подойдёт противник.
- UK: Оборона підготовлена, якщо вона готова на момент контакту: пост зайнятий і розгорнутий раніше, ніж до нього підійде противник.
- EN: A defence is prepared if it is ready at the moment of contact: the post is occupied and deployed before the enemy reaches it.
- Источник: `fm3-90`
- Примеры: kursk1943, torresVedras1810, zaporizhzhia2023

### P5.1 Пост готов к моменту контакта / Пост готовий на момент контакту / Post ready at the moment of contact

Фаза: opening; механика: all; детектор: да; источник: `fm3-90` (8-1: occupy and prepare).

**Формулировка**

- RU: Пост не стреляет, пока не развернётся (3 с, на болоте и в постройках дольше); его не выставляют на пути видимой колонны ближе этого срока.
- UK: Пост не стріляє, поки не розгорнеться (3 с, на болоті й у будівлях довше); його не виставляють на шляху видимої колони ближче за цей строк.
- EN: A post does not fire until deployed (3 s, longer in marsh and buildings); it is not placed in the path of a visible column closer than that.

**Соблюдение**

- RU: Посты вступали в бой развёрнутыми.
- UK: Пости вступали в бій розгорнутими.
- EN: Posts entered combat deployed.

**Нарушение**

- RU: Пост выставили навстречу видимому противнику, и он вступил в бой неразвёрнутым.
- UK: Пост виставили назустріч видимому противнику, і він вступив у бій нерозгорнутим.
- EN: A post was placed facing a visible enemy and entered combat before it had deployed.

**Как переиграть противника**

- RU: Атакуйте посты сразу после их выставления, пока они не стреляют.
- UK: Атакуйте пости одразу після їх виставлення, поки вони не стріляють.
- EN: Attack posts right after they are placed, while they cannot yet fire.

**Задание**

- RU: Если колонна противника видна, ставьте пост на клетку глубже — туда, куда она дойдёт позже, чем он развернётся.
- UK: Якщо колону противника видно, ставте пост на клітинку глибше — туди, куди вона дійде пізніше, ніж він розгорнеться.
- EN: If an enemy column is visible, place the post one cell deeper, where it will arrive after the post has deployed.

**Исторические примеры**

- **kursk1943** (классика, 1943)
  - RU: Курск, 1943 г.: зная о готовящемся ударе, советские фронты с апреля по июль построили оборону в глубину — по три главные полосы и тыловые рубежи, около 500 тыс. противотанковых мин, противотанковые опорные пункты; выдержав удар, они перешли в контрнаступление («Кутузов» с 12 июля, «Полководец Румянцев» с 3 августа) с вводом резервов, включая Степной фронт.
  - UK: Курськ, 1943 р.: знаючи про підготовку удару, радянські фронти з квітня по липень збудували оборону в глибину — по три головні смуги й тилові рубежі, близько 500 тис. протитанкових мін, протитанкові опорні пункти; витримавши удар, вони перейшли в контрнаступ («Кутузов» з 12 липня, «Полководець Румянцев» з 3 серпня) із введенням резервів, зокрема Степового фронту.
  - EN: Kursk, 1943: forewarned of the attack, the Soviet fronts built a defence in depth from April to July — three main belts each plus rear lines, some 500,000 anti-tank mines and anti-tank strongpoints; having absorbed the blow they counterattacked (Kutuzov from 12 July, Polkovodets Rumyantsev from 3 August) with reserves including the Steppe Front.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Kursk
- **vuhledar2023** (2022–2026, 2023)
  - RU: Угледар, январь–февраль 2023 г.: российские морские пехотные бригады раз за разом атаковали бронеколоннами по открытой заминированной местности; мины, артиллерия и противотанковый огонь останавливали атаки, наступление захлебнулось, а 155-я бригада, по оценке Минобороны Великобритании, понесла крайне высокие потери.
  - UK: Вугледар, січень–лютий 2023 р.: російські бригади морської піхоти раз у раз атакували бронеколонами по відкритій замінованій місцевості; міни, артилерія та протитанковий вогонь зупиняли атаки, наступ захлинувся, а 155-та бригада, за оцінкою Міноборони Великої Британії, зазнала надзвичайно високих втрат.
  - EN: Vuhledar, January–February 2023: Russian naval infantry brigades repeatedly attacked with armoured columns across open, heavily mined ground; mines, artillery and anti-tank fire stopped the attacks, the offensive stalled and, according to the UK Ministry of Defence, the 155th Brigade apparently suffered extremely high casualties.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Vuhledar ; https://www.rferl.org/a/ukraine-russia-battle-vuhledar/32276547.html

**Удачное отступление от правила**

- **bastogne1944** (классика, 1944)
  - RU: Бастонь, декабрь 1944 г.: 101-ю воздушно-десантную дивизию с частями 10-й танковой спешно бросили в Бастонь, где сходились семь главных дорог; в окружении с 20–21 декабря они держались до деблокады 26 декабря, лишив немецкое наступление дорожного узла.
  - UK: Бастонь, грудень 1944 р.: 101-шу повітряно-десантну дивізію з частинами 10-ї танкової спішно кинули в Бастонь, де сходилися сім головних доріг; в оточенні з 20–21 грудня вони трималися до деблокади 26 грудня, позбавивши німецький наступ дорожнього вузла.
  - EN: Bastogne, December 1944: the 101st Airborne Division with elements of the 10th Armored Division was rushed into Bastogne, where seven main roads met; encircled from 20–21 December, they held until relieved on 26 December, denying the German offensive the road junction.
  - Источники: https://en.wikipedia.org/wiki/Siege_of_Bastogne
  - Почему сработало, RU: В Бастонь войска входили впопыхах, почти без подготовки, но успели раньше противника и удержали узел.
  - Почему сработало, UK: У Бастонь війська входили поспіхом, майже без підготовки, але встигли раніше за противника й утримали вузол.
  - Почему сработало, EN: Troops entered Bastogne in haste with little preparation, but got there before the enemy and held the junction.

### P5.2 Занять позицию раньше противника / Зайняти позицію раніше за противника / Get to the position first

Фаза: start; механика: all; детектор: нет; источник: `fm3-90` (8-1).

**Формулировка**

- RU: Ключевую клетку выигрывает тот, кто раньше развернул на ней пост, а не тот, кто сильнее подошёл позже.
- UK: Ключову клітинку виграє той, хто раніше розгорнув на ній пост, а не той, хто сильнішим підійшов пізніше.
- EN: A key cell is won by whoever deployed a post there first, not by whoever arrived later in greater strength.

**Соблюдение**

- RU: Свой пост был готов на ключевой клетке до подхода противника.
- UK: Свій пост був готовий на ключовій клітинці до підходу противника.
- EN: Your post was ready on the key cell before the enemy arrived.

**Нарушение**

- RU: Противник развернулся на ключевой клетке первым.
- UK: Противник розгорнувся на ключовій клітинці першим.
- EN: The enemy deployed on the key cell first.

**Как переиграть противника**

- RU: Если противник успел первым, не штурмуйте в лоб — обойдите или окружите клетку постами.
- UK: Якщо противник встиг першим, не штурмуйте в лоб — обійдіть або оточіть клітинку постами.
- EN: If the enemy got there first, do not assault head-on — bypass the cell or ring it with posts.

**Задание**

- RU: Первым приказом боя займите ближайшую к центру ключевую клетку.
- UK: Першим наказом бою займіть найближчу до центру ключову клітинку.
- EN: Take the key cell nearest the centre with your first order of the battle.

**Исторические примеры**

- **bastogne1944** (классика, 1944)
  - RU: Бастонь, декабрь 1944 г.: 101-ю воздушно-десантную дивизию с частями 10-й танковой спешно бросили в Бастонь, где сходились семь главных дорог; в окружении с 20–21 декабря они держались до деблокады 26 декабря, лишив немецкое наступление дорожного узла.
  - UK: Бастонь, грудень 1944 р.: 101-шу повітряно-десантну дивізію з частинами 10-ї танкової спішно кинули в Бастонь, де сходилися сім головних доріг; в оточенні з 20–21 грудня вони трималися до деблокади 26 грудня, позбавивши німецький наступ дорожнього вузла.
  - EN: Bastogne, December 1944: the 101st Airborne Division with elements of the 10th Armored Division was rushed into Bastogne, where seven main roads met; encircled from 20–21 December, they held until relieved on 26 December, denying the German offensive the road junction.
  - Источники: https://en.wikipedia.org/wiki/Siege_of_Bastogne
- **hostomel2022** (2022–2026, 2022)
  - RU: Гостомель, 24 февраля 2022 г.: российский вертолётный десант захватил аэродром, но вечерняя украинская контратака отбросила его, и транспортные Ил-76 с подкреплением сесть не смогли; аэродром перешёл под российский контроль лишь 25 февраля, с подходом наземных сил, и был оставлен при отходе из-под Киева.
  - UK: Гостомель, 24 лютого 2022 р.: російський вертолітний десант захопив аеродром, але вечірня українська контратака відкинула його, і транспортні Іл-76 із підкріпленням сісти не змогли; аеродром перейшов під російський контроль лише 25 лютого, з підходом наземних сил, і був залишений під час відходу з-під Києва.
  - EN: Hostomel, 24 February 2022: a Russian helicopter-borne assault took the airfield, but a Ukrainian counterattack that evening pushed it back and the Il-76 transports with reinforcements could not land; Russian control came only on 25 February with ground forces, and the airfield was abandoned in the withdrawal from Kyiv.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Antonov_Airport

**Удачное отступление от правила:** проверенного примера пока нет.

### P5.3 Окопаться на ключевых клетках заранее / Окопатися на ключових клітинках заздалегідь / Dig in on key cells early

Фаза: start; механика: fortification; детектор: да; источник: `fm3-90` (Preparation of the defence).

**Формулировка**

- RU: В режимах с окопами укрепление клетки копится, пока на ней стоит готовый пост; к контакту ключевые посты должны иметь хотя бы первую ступень.
- UK: У режимах з окопами укріплення клітинки накопичується, поки на ній стоїть готовий пост; до контакту ключові пости мають мати хоча б першу ступінь.
- EN: In trench modes a cell’s fortification grows while a ready post stands on it; by contact key posts should have at least the first stage.

**Соблюдение**

- RU: Посты в контакте стояли на укреплённых клетках.
- UK: Пости в контакті стояли на укріплених клітинках.
- EN: Posts in contact stood on fortified cells.

**Нарушение**

- RU: Посты, простоявшие до контакта больше 20 с, остались без укрепления.
- UK: Пости, що простояли до контакту понад 20 с, лишилися без укріплення.
- EN: Posts that had stood more than 20 s before contact had no fortification.

**Как переиграть противника**

- RU: Бейте орудием по укреплённой клетке перед штурмом: попадания снимают укрепление.
- UK: Бийте гарматою по укріпленій клітинці перед штурмом: влучання знімають укріплення.
- EN: Shell a fortified cell before assaulting it: hits strip its fortification.

**Задание**

- RU: Выставьте посты на ключевых клетках в первые секунды, чтобы они успели окопаться.
- UK: Виставте пости на ключових клітинках у перші секунди, щоб вони встигли окопатися.
- EN: Place posts on key cells in the first seconds so they have time to dig in.

**Исторические примеры**

- **torresVedras1810** (классика, 1810)
  - RU: Линии Торрес-Ведрас, 1809–1810 гг.: Веллингтон с ноября 1809 г. в тайне построил укреплённые линии севернее Лиссабона. Массена вышел к ним 11 октября 1810 г., после неудачной разведки боем у Собрала признал их слишком сильными и в середине ноября отошёл из-за нехватки продовольствия и фуража; в марте 1811 г. его голодающая армия ушла из Португалии.
  - UK: Лінії Торрес-Ведрас, 1809–1810 рр.: Веллінгтон з листопада 1809 р. таємно збудував укріплені лінії на північ від Лісабона. Массена вийшов до них 11 жовтня 1810 р., після невдалої розвідки боєм біля Собрала визнав їх надто сильними й у середині листопада відійшов через брак продовольства й фуражу; у березні 1811 р. його голодна армія залишила Португалію.
  - EN: Lines of Torres Vedras, 1809–1810: from November 1809 Wellington had fortified lines built north of Lisbon in great secrecy. Masséna reached them on 11 October 1810, judged them too strong after a failed probe at Sobral and fell back in mid-November for lack of food and fodder; his starving army left Portugal in March 1811.
  - Источники: https://en.wikipedia.org/wiki/Lines_of_Torres_Vedras
- **zaporizhzhia2023** (2022–2026, 2023)
  - RU: Запорожское направление, 2023 г.: главный удар ВСУ от Орехова встретил эшелонированную оборону — три подготовленных рубежа («линия Суровикина»), плотные минные поля; к 23 августа взяли Работино, до Токмака не дошли. RUSI отметил, что силы распылили по нескольким направлениям в ущерб главному.
  - UK: Запорізький напрямок, 2023 р.: головний удар ЗСУ від Оріхова натрапив на ешелоновану оборону — три підготовлені рубежі («лінія Суровікіна»), щільні мінні поля; до 23 серпня взяли Роботине, до Токмака не дійшли. RUSI зазначив, що сили розпорошили на кілька напрямків на шкоду головному.
  - EN: Zaporizhzhia axis, 2023: Ukraine’s main effort from Orikhiv met a defence in depth — three prepared lines (the “Surovikin line”) and dense minefields; Robotyne was taken by 23 August and Tokmak was never reached. RUSI found that forces were spread across several axes at the expense of the main effort.
  - Источники: https://en.wikipedia.org/wiki/2023_Ukrainian_counteroffensive ; https://rusi.org/explore-our-research/publications/special-resources/preliminary-lessons-ukraines-offensive-operations-2022-23

**Удачное отступление от правила**

- **bastogne1944** (классика, 1944)
  - RU: Бастонь, декабрь 1944 г.: 101-ю воздушно-десантную дивизию с частями 10-й танковой спешно бросили в Бастонь, где сходились семь главных дорог; в окружении с 20–21 декабря они держались до деблокады 26 декабря, лишив немецкое наступление дорожного узла.
  - UK: Бастонь, грудень 1944 р.: 101-шу повітряно-десантну дивізію з частинами 10-ї танкової спішно кинули в Бастонь, де сходилися сім головних доріг; в оточенні з 20–21 грудня вони трималися до деблокади 26 грудня, позбавивши німецький наступ дорожнього вузла.
  - EN: Bastogne, December 1944: the 101st Airborne Division with elements of the 10th Armored Division was rushed into Bastogne, where seven main roads met; encircled from 20–21 December, they held until relieved on 26 December, denying the German offensive the road junction.
  - Источники: https://en.wikipedia.org/wiki/Siege_of_Bastogne
  - Почему сработало, RU: Бастонь удержали без заранее построенных укреплений: решили время и узел дорог.
  - Почему сработало, UK: Бастонь утримали без заздалегідь збудованих укріплень: вирішили час і вузол доріг.
  - Почему сработало, EN: Bastogne was held without prepared fortifications: time and the road junction decided it.

## П6. Накопление сил / Накопичення сил / Building combat power

- RU: Пока фронт держится, силы копятся для решающего удара, а накопление противника срывается.
- UK: Поки фронт тримається, сили накопичуються для вирішального удару, а накопичення противника зривається.
- EN: While the front holds, combat power is built up for the decisive blow and the enemy’s build-up is disrupted.
- Источник: `fm3-90`
- Примеры: kursk1943, moscow1941, kherson2022

### P6.1 Базы ниже 20 — быстрее пополнение / Бази нижче 20 — швидше поповнення / Bases below 20 refill faster

Фаза: turning; механика: all; детектор: да; источник: `fm3-90` (10-3: striking force).

**Формулировка**

- RU: База ниже 20 бойцов получает бойца каждые 4 с, ниже 40 — каждые 6 с, выше — каждые 10 с; излишек выводится в сборный район, а не держится на базе.
- UK: База нижче 20 бійців отримує бійця кожні 4 с, нижче 40 — кожні 6 с, вище — кожні 10 с; надлишок виводять у збірний район, а не тримають на базі.
- EN: A base below 20 troops gains a soldier every 4 s, below 40 every 6 s and above that every 10 s; the surplus goes to an assembly area instead of staying on the base.

**Соблюдение**

- RU: Базы вне угрозы держались ниже 40 бойцов, излишек уходил в поле.
- UK: Бази поза загрозою трималися нижче 40 бійців, надлишок ішов у поле.
- EN: Bases out of danger stayed below 40 troops and the surplus went to the field.

**Нарушение**

- RU: База без угрозы больше минуты стояла на 40 бойцах и выше, теряя скорость пополнения.
- UK: База без загрози понад хвилину стояла на 40 бійцях і вище, втрачаючи швидкість поповнення.
- EN: A base out of danger stood at 40 troops or more for over a minute, losing refill speed.

**Как переиграть противника**

- RU: Подведите группу к базам противника: под угрозой они перестают пополняться.
- UK: Підведіть групу до баз противника: під загрозою вони перестають поповнюватися.
- EN: Bring a group close to the enemy bases: under threat they stop refilling.

**Задание**

- RU: Каждые 30–40 с выводите с полных баз пакет в 10–15 бойцов в сборный район за своими постами.
- UK: Кожні 30–40 с виводьте з повних баз пакет у 10–15 бійців у збірний район за своїми постами.
- EN: Every 30–40 s move a 10–15-strong package from full bases to an assembly area behind your posts.

**Исторические примеры**

- **moscow1941** (классика, 1941)
  - RU: Москва, декабрь 1941 г.: когда немецкое наступление выдохлось на подступах к городу, Красная армия 5–6 декабря перешла в контрнаступление, используя накопленные с осени резервы, в том числе дивизии из Сибири и с Дальнего Востока.
  - UK: Москва, грудень 1941 р.: коли німецький наступ видихся на підступах до міста, Червона армія 5–6 грудня перейшла в контрнаступ, використавши накопичені з осені резерви, зокрема дивізії із Сибіру та Далекого Сходу.
  - EN: Moscow, December 1941: when the German offensive ran out of steam short of the city, the Red Army counterattacked on 5–6 December with reserves built up since the autumn, including divisions from Siberia and the Far East.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Moscow
- **kursk1943** (классика, 1943)
  - RU: Курск, 1943 г.: зная о готовящемся ударе, советские фронты с апреля по июль построили оборону в глубину — по три главные полосы и тыловые рубежи, около 500 тыс. противотанковых мин, противотанковые опорные пункты; выдержав удар, они перешли в контрнаступление («Кутузов» с 12 июля, «Полководец Румянцев» с 3 августа) с вводом резервов, включая Степной фронт.
  - UK: Курськ, 1943 р.: знаючи про підготовку удару, радянські фронти з квітня по липень збудували оборону в глибину — по три головні смуги й тилові рубежі, близько 500 тис. протитанкових мін, протитанкові опорні пункти; витримавши удар, вони перейшли в контрнаступ («Кутузов» з 12 липня, «Полководець Румянцев» з 3 серпня) із введенням резервів, зокрема Степового фронту.
  - EN: Kursk, 1943: forewarned of the attack, the Soviet fronts built a defence in depth from April to July — three main belts each plus rear lines, some 500,000 anti-tank mines and anti-tank strongpoints; having absorbed the blow they counterattacked (Kutuzov from 12 July, Polkovodets Rumyantsev from 3 August) with reserves including the Steppe Front.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Kursk
- **dobropillia2025** (2022–2026, 2025)
  - RU: Доброполье, август 2025 г.: малые российские пехотные группы просочились через слабо прикрытый участок и продвинулись на 10–15 км, но закрепить и развить успех не смогли; украинские резервы отрезали выступ и к концу октября почти очистили его.
  - UK: Добропілля, серпень 2025 р.: малі російські піхотні групи просочилися крізь слабо прикриту ділянку й просунулися на 10–15 км, але закріпити й розвинути успіх не змогли; українські резерви відрізали виступ і до кінця жовтня майже очистили його.
  - EN: Dobropillia, August 2025: small Russian infantry groups infiltrated a weakly held sector and pushed 10–15 km, but could not consolidate or exploit it; Ukrainian reserves cut off the salient and had almost cleared it by late October.
  - Источники: https://kyivindependent.com/analysis-clean-up-of-dobropillia-breakthrough-nears-final-phase-but-larger-concerns-remain

**Удачное отступление от правила**

- **brusilov1916** (классика, 1916)
  - RU: Брусиловский прорыв, июнь 1916 г.: Юго-Западный фронт атаковал всеми четырьмя армиями на фронте около 300 км, с короткой точной артподготовкой и маскировкой; австро-венгерское командование не смогло собрать резервы против одного удара, и оборона была прорвана в нескольких местах.
  - UK: Брусиловський прорив, червень 1916 р.: Південно-Західний фронт атакував усіма чотирма арміями на фронті близько 300 км, з короткою точною артпідготовкою й маскуванням; австро-угорське командування не змогло зібрати резерви проти одного удару, і оборону було прорвано в кількох місцях.
  - EN: Brusilov offensive, June 1916: the Southwestern Front attacked with all four armies on a front of about 300 km, with short, precise bombardments and deception; the Austro-Hungarian command could not mass reserves against a single blow and its line broke in several places.
  - Источники: https://en.wikipedia.org/wiki/Brusilov_offensive ; https://www.historyofwar.org/articles/battles_kovel_stanislav.html
  - Почему сработало, RU: Брусилов наступал без крупного накопления резервов на одном участке, полагаясь на одновременность атак.
  - Почему сработало, UK: Брусилов наступав без великого накопичення резервів на одній ділянці, покладаючись на одночасність атак.
  - Почему сработало, EN: Brusilov attacked without a large build-up of reserves on one sector, relying on simultaneous attacks.

### P6.2 Ударная группа нужной силы / Ударна група потрібної сили / A strike group strong enough

Фаза: finale; механика: all; детектор: да; источник: `fm3-90` (10-3).

**Формулировка**

- RU: Скорость захвата орудия зависит от численности группы: около 27 с при <20 бойцах, 15 с при 20–49, 11 с при 50–74 и 9 с при 75+.
- UK: Швидкість захоплення гармати залежить від чисельності групи: близько 27 с при <20 бійцях, 15 с при 20–49, 11 с при 50–74 і 9 с при 75+.
- EN: Gun capture speed depends on group size: about 27 s below 20 troops, 15 s at 20–49, 11 s at 50–74 and 9 s at 75+.

**Соблюдение**

- RU: К орудию противника вышла группа из 50 бойцов и больше.
- UK: До гармати противника вийшла група з 50 бійців і більше.
- EN: A group of 50 or more reached the enemy gun.

**Нарушение**

- RU: К орудию вышла группа меньше 20 бойцов, которой нужно около 27 с на захват.
- UK: До гармати вийшла група менше 20 бійців, якій потрібно близько 27 с на захоплення.
- EN: A group of fewer than 20 reached the gun and needed about 27 s for the capture.

**Как переиграть противника**

- RU: Малую группу у своего орудия перехватывайте сразу: у вас есть почти полминуты.
- UK: Малу групу біля своєї гармати перехоплюйте одразу: у вас є майже пів хвилини.
- EN: Intercept a small group at your gun at once: you have almost half a minute.

**Задание**

- RU: Перед броском соберите ударную группу из 50 бойцов и больше в скрытом районе.
- UK: Перед кидком зберіть ударну групу з 50 бійців і більше в прихованому районі.
- EN: Before the thrust assemble a strike group of 50 or more in a concealed area.

**Исторические примеры**

- **uranus1942** (классика, 1942)
  - RU: Операция «Уран», ноябрь 1942 г.: 19–20 ноября советские войска ударили по более слабым румынским 3-й и 4-й армиям, прикрывавшим фланги 6-й армии, и 22–23 ноября замкнули кольцо у Калача и Советского.
  - UK: Операція «Уран», листопад 1942 р.: 19–20 листопада радянські війська вдарили по слабших румунських 3-й і 4-й арміях, що прикривали фланги 6-ї армії, і 22–23 листопада замкнули кільце біля Калача й Радянського.
  - EN: Operation Uranus, November 1942: on 19–20 November Soviet forces struck the weaker Romanian Third and Fourth Armies guarding the flanks of the German Sixth Army and closed the ring near Kalach and Sovetsky on 22–23 November.
  - Источники: https://en.wikipedia.org/wiki/Operation_Uranus
- **kharkiv2022** (2022–2026, 2022)
  - RU: Харьковское контрнаступление, сентябрь 2022 г.: неделями открыто говорилось о готовящемся наступлении на юге, и Россия перебросила тысячи военных на Херсонщину; 6 сентября ВСУ ударили по ослабленному участку, взяли Балаклею, Купянск, Изюм и вышли к Осколу.
  - UK: Харківський контрнаступ, вересень 2022 р.: тижнями відкрито говорилося про підготовку наступу на півдні, і Росія перекинула тисячі військових на Херсонщину; 6 вересня ЗСУ вдарили по ослабленій ділянці, взяли Балаклію, Куп’янськ, Ізюм і вийшли до Осколу.
  - EN: Kharkiv counteroffensive, September 2022: for weeks a coming southern offensive was openly talked up and Russia moved thousands of troops to Kherson Oblast; on 6 September Ukraine struck the thinned sector, took Balakliia, Kupiansk and Izium and reached the Oskil.
  - Источники: https://en.wikipedia.org/wiki/2022_Kharkiv_counteroffensive

**Удачное отступление от правила**

- **suomussalmi1939** (классика, 1939)
  - RU: Суомуссалми, декабрь 1939 – январь 1940 г.: подвижные финские лыжные отряды рассекли привязанные к дорогам советские 163-ю и 44-ю дивизии на изолированные «мотти» и уничтожили их по частям.
  - UK: Суомуссалмі, грудень 1939 – січень 1940 р.: рухливі фінські лижні загони розсікли прив’язані до доріг радянські 163-тю і 44-ту дивізії на ізольовані «мотті» та знищили їх частинами.
  - EN: Suomussalmi, December 1939 – January 1940: mobile Finnish ski troops cut the road-bound Soviet 163rd and 44th Divisions into isolated pockets (“motti”) and destroyed them piecemeal.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Suomussalmi ; https://en.wikipedia.org/wiki/Pocket_(military)
  - Почему сработало, RU: Под Суомуссалми малые финские отряды уничтожали целые дивизии, потому что те были скованы дорогами и разрезаны.
  - Почему сработало, UK: Під Суомуссалмі малі фінські загони знищували цілі дивізії, бо ті були скуті дорогами й розрізані.
  - Почему сработало, EN: At Suomussalmi small Finnish detachments destroyed whole divisions because those were road-bound and cut apart.

### P6.3 Срывать накопление противника / Зривати накопичення противника / Disrupt the enemy build-up

Фаза: turning; механика: all; детектор: нет; источник: `fm3-90` (Interdiction).

**Формулировка**

- RU: Присутствие у баз противника останавливает их пополнение, а в режимах снабжения — и подвоз по каналам.
- UK: Присутність біля баз противника зупиняє їх поповнення, а в режимах постачання — і підвезення каналами.
- EN: Presence near the enemy bases stops their refilling and, under supply rules, deliveries along the channels.

**Соблюдение**

- RU: Своя группа долго держалась у баз противника.
- UK: Своя група довго трималася біля баз противника.
- EN: Your group stayed near the enemy bases for a long time.

**Нарушение**

- RU: Базы противника весь бой пополнялись без помех.
- UK: Бази противника весь бій поповнювалися без перешкод.
- EN: The enemy bases refilled undisturbed throughout the battle.

**Как переиграть противника**

- RU: Сбивайте группы у своих баз огнём баз и ближайших постов.
- UK: Збивайте групи біля своїх баз вогнем баз і найближчих постів.
- EN: Knock out groups near your bases with base fire and the nearest posts.

**Задание**

- RU: Выведите малый пост на клетку в двух клетках от баз противника и удерживайте её.
- UK: Виведіть малий пост на клітинку за дві клітинки від баз противника й утримуйте її.
- EN: Push a small post to a cell two cells from the enemy bases and hold it.

**Исторические примеры**

- **torresVedras1810** (классика, 1810)
  - RU: Линии Торрес-Ведрас, 1809–1810 гг.: Веллингтон с ноября 1809 г. в тайне построил укреплённые линии севернее Лиссабона. Массена вышел к ним 11 октября 1810 г., после неудачной разведки боем у Собрала признал их слишком сильными и в середине ноября отошёл из-за нехватки продовольствия и фуража; в марте 1811 г. его голодающая армия ушла из Португалии.
  - UK: Лінії Торрес-Ведрас, 1809–1810 рр.: Веллінгтон з листопада 1809 р. таємно збудував укріплені лінії на північ від Лісабона. Массена вийшов до них 11 жовтня 1810 р., після невдалої розвідки боєм біля Собрала визнав їх надто сильними й у середині листопада відійшов через брак продовольства й фуражу; у березні 1811 р. його голодна армія залишила Португалію.
  - EN: Lines of Torres Vedras, 1809–1810: from November 1809 Wellington had fortified lines built north of Lisbon in great secrecy. Masséna reached them on 11 October 1810, judged them too strong after a failed probe at Sobral and fell back in mid-November for lack of food and fodder; his starving army left Portugal in March 1811.
  - Источники: https://en.wikipedia.org/wiki/Lines_of_Torres_Vedras
- **kherson2022** (2022–2026, 2022)
  - RU: Херсон, 2022 г.: удары HIMARS по Антоновскому и Дарьевскому мостам, переправе у Каховской ГЭС, складам боеприпасов и пунктам управления к осени почти отрезали российские войска на правом берегу Днепра от снабжения; 9 ноября Россия объявила об отходе, 11 ноября ВСУ вошли в город.
  - UK: Херсон, 2022 р.: удари HIMARS по Антонівському й Дар’ївському мостах, переправі біля Каховської ГЕС, складах боєприпасів і пунктах управління до осені майже відрізали російські війська на правому березі Дніпра від постачання; 9 листопада Росія оголосила про відхід, 11 листопада ЗСУ увійшли в місто.
  - EN: Kherson, 2022: HIMARS strikes on the Antonivskyi and Daryivka bridges, the Kakhovka dam crossing, ammunition depots and command posts had by autumn largely cut Russian forces on the right bank of the Dnipro off from supply; Russia announced its withdrawal on 9 November and Ukrainian troops entered the city on 11 November.
  - Источники: https://en.wikipedia.org/wiki/2022_Kherson_counteroffensive

**Удачное отступление от правила**

- **kursk1943** (классика, 1943)
  - RU: Курск, 1943 г.: зная о готовящемся ударе, советские фронты с апреля по июль построили оборону в глубину — по три главные полосы и тыловые рубежи, около 500 тыс. противотанковых мин, противотанковые опорные пункты; выдержав удар, они перешли в контрнаступление («Кутузов» с 12 июля, «Полководец Румянцев» с 3 августа) с вводом резервов, включая Степной фронт.
  - UK: Курськ, 1943 р.: знаючи про підготовку удару, радянські фронти з квітня по липень збудували оборону в глибину — по три головні смуги й тилові рубежі, близько 500 тис. протитанкових мін, протитанкові опорні пункти; витримавши удар, вони перейшли в контрнаступ («Кутузов» з 12 липня, «Полководець Румянцев» з 3 серпня) із введенням резервів, зокрема Степового фронту.
  - EN: Kursk, 1943: forewarned of the attack, the Soviet fronts built a defence in depth from April to July — three main belts each plus rear lines, some 500,000 anti-tank mines and anti-tank strongpoints; having absorbed the blow they counterattacked (Kutuzov from 12 July, Polkovodets Rumyantsev from 3 August) with reserves including the Steppe Front.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Kursk
  - Почему сработало, RU: Под Курском советская сторона дала противнику накопить силы и ударить первым, чтобы измотать его на подготовленной обороне.
  - Почему сработало, UK: Під Курськом радянська сторона дала противнику накопичити сили й ударити першим, щоб виснажити його на підготовленій обороні.
  - Почему сработало, EN: At Kursk the Soviet side let the enemy build up and strike first in order to wear him down on a prepared defence.

## П7. Сосредоточение и экономия сил / Зосередження та економія сил / Mass and economy of force

- RU: Перевес создаётся в выбранной точке, а на остальных направлениях остаётся минимально достаточное прикрытие; в игре огонь даёт число готовых позиций, а масса нужна для захвата.
- UK: Перевагу створюють у вибраній точці, а на інших напрямках лишають мінімально достатнє прикриття; у грі вогонь дає кількість готових позицій, а маса потрібна для захоплення.
- EN: Superiority is created at the chosen point while other axes keep the minimum sufficient cover; in the game fire comes from the number of ready positions, and mass is needed for the capture.
- Источник: `mearsheimer`
- Примеры: sedan1940, uranus1942, zaporizhzhia2023

### P7.1 Не больше двух направлений удара / Не більше двох напрямків удару / No more than two axes of attack

Фаза: opening; механика: all; детектор: да; источник: `rusi-2025` (Main effort).

**Формулировка**

- RU: Атака ведётся на одном-двух направлениях; на остальных хватает охранения.
- UK: Атаку ведуть на одному-двох напрямках; на інших вистачає охорони.
- EN: Attack on one or two axes; screens suffice on the others.

**Соблюдение**

- RU: В первом столкновении атака шла на одном-двух направлениях и имела успех.
- UK: У першому зіткненні атака йшла на одному-двох напрямках і мала успіх.
- EN: In the opening the attack went on one or two axes and succeeded.

**Нарушение**

- RU: Атака шла на всех трёх направлениях, и силы распылились.
- UK: Атака йшла на всіх трьох напрямках, і сили розпорошилися.
- EN: The attack went on all three axes and forces were dispersed.

**Как переиграть противника**

- RU: Против распылённой атаки держите каждое направление малыми постами и бейте резервом там, где атакующих меньше всего.
- UK: Проти розпорошеної атаки тримайте кожен напрямок малими постами й бийте резервом там, де атакуючих найменше.
- EN: Against a dispersed attack hold each axis with small posts and counter with your reserve where attackers are fewest.

**Задание**

- RU: Выберите одно направление главного удара и одно вспомогательное; третье прикройте одним постом.
- UK: Оберіть один напрямок головного удару й один допоміжний; третій прикрийте одним постом.
- EN: Pick one main axis and one supporting axis; cover the third with a single post.

**Исторические примеры**

- **sedan1940** (классика, 1940)
  - RU: Седан, май 1940 г.: главный удар немцы нанесли через Арденны на Седан, а наступление группы армий «Б» в Бельгии стало отвлекающим и увлекло союзные подвижные силы на линию Диля; 13 мая XIX танковый корпус Гудериана форсировал Маас у Седана после многочасового массированного удара авиации.
  - UK: Седан, травень 1940 р.: головний удар німці завдали через Арденни на Седан, а наступ групи армій «Б» у Бельгії став відволікальним і втягнув союзні рухливі сили на лінію Діля; 13 травня XIX танковий корпус Гудеріана форсував Маас біля Седана після багатогодинного масованого удару авіації.
  - EN: Sedan, May 1940: the Germans made their main effort through the Ardennes towards Sedan while Army Group B’s attack into Belgium acted as a diversion and drew the Allied mobile forces to the Dyle line; on 13 May Guderian’s XIX Panzer Corps forced the Meuse at Sedan after hours of massed air attack.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Sedan_(1940)
- **zaporizhzhia2023** (2022–2026, 2023)
  - RU: Запорожское направление, 2023 г.: главный удар ВСУ от Орехова встретил эшелонированную оборону — три подготовленных рубежа («линия Суровикина»), плотные минные поля; к 23 августа взяли Работино, до Токмака не дошли. RUSI отметил, что силы распылили по нескольким направлениям в ущерб главному.
  - UK: Запорізький напрямок, 2023 р.: головний удар ЗСУ від Оріхова натрапив на ешелоновану оборону — три підготовлені рубежі («лінія Суровікіна»), щільні мінні поля; до 23 серпня взяли Роботине, до Токмака не дійшли. RUSI зазначив, що сили розпорошили на кілька напрямків на шкоду головному.
  - EN: Zaporizhzhia axis, 2023: Ukraine’s main effort from Orikhiv met a defence in depth — three prepared lines (the “Surovikin line”) and dense minefields; Robotyne was taken by 23 August and Tokmak was never reached. RUSI found that forces were spread across several axes at the expense of the main effort.
  - Источники: https://en.wikipedia.org/wiki/2023_Ukrainian_counteroffensive ; https://rusi.org/explore-our-research/publications/special-resources/preliminary-lessons-ukraines-offensive-operations-2022-23

**Удачное отступление от правила**

- **brusilov1916** (классика, 1916)
  - RU: Брусиловский прорыв, июнь 1916 г.: Юго-Западный фронт атаковал всеми четырьмя армиями на фронте около 300 км, с короткой точной артподготовкой и маскировкой; австро-венгерское командование не смогло собрать резервы против одного удара, и оборона была прорвана в нескольких местах.
  - UK: Брусиловський прорив, червень 1916 р.: Південно-Західний фронт атакував усіма чотирма арміями на фронті близько 300 км, з короткою точною артпідготовкою й маскуванням; австро-угорське командування не змогло зібрати резерви проти одного удару, і оборону було прорвано в кількох місцях.
  - EN: Brusilov offensive, June 1916: the Southwestern Front attacked with all four armies on a front of about 300 km, with short, precise bombardments and deception; the Austro-Hungarian command could not mass reserves against a single blow and its line broke in several places.
  - Источники: https://en.wikipedia.org/wiki/Brusilov_offensive ; https://www.historyofwar.org/articles/battles_kovel_stanislav.html
  - Почему сработало, RU: Брусилов атаковал на многих участках сразу, и противник не смог собрать резервы против одного удара.
  - Почему сработало, UK: Брусилов атакував на багатьох ділянках одразу, і противник не зміг зібрати резерви проти одного удару.
  - Почему сработало, EN: Brusilov attacked on many sectors at once and the enemy could not mass reserves against a single blow.

### P7.2 Не сливать группы без цели / Не зливати групи без мети / Do not merge groups without purpose

Фаза: turning; механика: all; детектор: да; источник: `icds-2025` (Dispersed positions).

**Формулировка**

- RU: Огонь поста не зависит от численности (2 ед./с на пост), поэтому слияние двух постов вдвое уменьшает огонь; сливают только для ударной группы захвата, перехода через порог уровня или пополнения резерва.
- UK: Вогонь поста не залежить від чисельності (2 од./с на пост), тому злиття двох постів удвічі зменшує вогонь; зливають лише для ударної групи захоплення, переходу через поріг рівня чи поповнення резерву.
- EN: A post’s fire does not depend on its size (2 units/s per post), so merging two posts halves the fire; merge only for a capture group, to cross a tier threshold or to refill a reserve.

**Соблюдение**

- RU: Слияний было мало, приказы создавали новые огневые позиции.
- UK: Злиттів було мало, накази створювали нові вогневі позиції.
- EN: Few merges; orders created new firing positions.

**Нарушение**

- RU: Большая доля выдвижений закончилась слиянием с другими группами.
- UK: Велика частка висувань закінчилася злиттям з іншими групами.
- EN: A large share of moves ended by merging into other groups.

**Как переиграть противника**

- RU: Против противника, сливающего группы, ставьте больше постов: у него меньше огневых позиций.
- UK: Проти противника, що зливає групи, ставте більше постів: у нього менше вогневих позицій.
- EN: Against an enemy who merges, field more posts: he has fewer firing positions.

**Задание**

- RU: Выдвигайте подкрепление на соседнюю клетку, а не в тот же пост.
- UK: Висувайте підкріплення на сусідню клітинку, а не в той самий пост.
- EN: Send reinforcements to the adjacent cell, not into the same post.

**Исторические примеры**

- **icds2025** (2022–2026, 2025)
  - RU: Укрепления эпохи дронов, 2025 г. (Центр безопасности им. Сагайдачного, издание ICDS): вместо опорных пунктов на 30–100 человек предлагается сеть малых скрытых позиций по 3–8 бойцов и рубежи в 400–600 м один от другого.
  - UK: Укріплення доби дронів, 2025 р. (Центр безпеки ім. Сагайдачного, видання ICDS): замість опорних пунктів на 30–100 осіб пропонується мережа малих прихованих позицій по 3–8 бійців і рубежі за 400–600 м один від одного.
  - EN: Fortification for drone warfare, 2025 (Sahaidachnyi Security Center, published by ICDS): instead of strongpoints for 30–100 people, a network of small concealed positions for three to eight soldiers, with defensive lines 400–600 m apart.
  - Источники: https://icds.ee/en/russias-war-in-ukraine-fortification-for-drone-warfare/
- **michael1918** (классика, 1918)
  - RU: Операция «Михаэль», март–апрель 1918 г.: штурмовые группы просачиванием продвинулись до 65 км, но снабжение и тяжёлая артиллерия отстали на изрытом поле Соммы; наступление выдохлось перед Амьеном, не достигнув стратегических целей.
  - UK: Операція «Міхаель», березень–квітень 1918 р.: штурмові групи просочуванням просунулися до 65 км, але постачання й важка артилерія відстали на зритому полі Сомми; наступ видихся перед Ам’єном, не досягнувши стратегічних цілей.
  - EN: Operation Michael, March–April 1918: stormtroop infiltration gained up to 65 km, but supplies and heavy artillery could not keep up across the old Somme battlefield; the attack ran out of steam before Amiens without reaching its strategic objectives.
  - Источники: https://en.wikipedia.org/wiki/Operation_Michael

**Удачное отступление от правила**

- **uranus1942** (классика, 1942)
  - RU: Операция «Уран», ноябрь 1942 г.: 19–20 ноября советские войска ударили по более слабым румынским 3-й и 4-й армиям, прикрывавшим фланги 6-й армии, и 22–23 ноября замкнули кольцо у Калача и Советского.
  - UK: Операція «Уран», листопад 1942 р.: 19–20 листопада радянські війська вдарили по слабших румунських 3-й і 4-й арміях, що прикривали фланги 6-ї армії, і 22–23 листопада замкнули кільце біля Калача й Радянського.
  - EN: Operation Uranus, November 1942: on 19–20 November Soviet forces struck the weaker Romanian Third and Fourth Armies guarding the flanks of the German Sixth Army and closed the ring near Kalach and Sovetsky on 22–23 November.
  - Источники: https://en.wikipedia.org/wiki/Operation_Uranus
  - Почему сработало, RU: Для «Урана» силы сводили в крупные ударные группировки: масса была нужна там, где решался прорыв и окружение.
  - Почему сработало, UK: Для «Урана» сили зводили у великі ударні угруповання: маса була потрібна там, де вирішувався прорив і оточення.
  - Почему сработало, EN: For Uranus forces were massed into large strike groups: mass was needed where breakthrough and encirclement were decided.

### P7.3 Местный перевес в точке удара / Місцева перевага в точці удару / Local superiority at the point of attack

Фаза: opening; механика: all; детектор: нет; источник: `mearsheimer` (3:1 at the point of attack).

**Формулировка**

- RU: В точке удара число готовых позиций и бойцов должно заметно превышать оборону; в игре это число постов, бьющих по цели с разных сторон.
- UK: У точці удару кількість готових позицій і бійців має помітно перевищувати оборону; у грі це кількість постів, що б’ють по цілі з різних боків.
- EN: At the point of attack ready positions and troops must clearly outnumber the defence; in the game, the number of posts firing at the target from different sides.

**Соблюдение**

- RU: Атака шла с местным перевесом в 1,4 раза и больше.
- UK: Атака йшла з місцевою перевагою в 1,4 раза й більше.
- EN: The attack went in with local superiority of 1.4 times or more.

**Нарушение**

- RU: Атака шла без перевеса против развёрнутой обороны.
- UK: Атака йшла без переваги проти розгорнутої оборони.
- EN: The attack went in without superiority against a deployed defence.

**Как переиграть противника**

- RU: Встречайте атаку там, где у противника нет перевеса, и ведите огонь с нескольких постов.
- UK: Зустрічайте атаку там, де в противника немає переваги, і ведіть вогонь з кількох постів.
- EN: Meet the attack where the enemy lacks superiority and fire from several posts.

**Задание**

- RU: Перед атакой выставьте 2–3 поста по 5–10 бойцов рядом с целью и только потом вводите основную группу.
- UK: Перед атакою виставте 2–3 пости по 5–10 бійців поруч із ціллю й лише потім вводьте основну групу.
- EN: Before attacking place 2–3 posts of 5–10 troops next to the target, then commit the main group.

**Исторические примеры**

- **uranus1942** (классика, 1942)
  - RU: Операция «Уран», ноябрь 1942 г.: 19–20 ноября советские войска ударили по более слабым румынским 3-й и 4-й армиям, прикрывавшим фланги 6-й армии, и 22–23 ноября замкнули кольцо у Калача и Советского.
  - UK: Операція «Уран», листопад 1942 р.: 19–20 листопада радянські війська вдарили по слабших румунських 3-й і 4-й арміях, що прикривали фланги 6-ї армії, і 22–23 листопада замкнули кільце біля Калача й Радянського.
  - EN: Operation Uranus, November 1942: on 19–20 November Soviet forces struck the weaker Romanian Third and Fourth Armies guarding the flanks of the German Sixth Army and closed the ring near Kalach and Sovetsky on 22–23 November.
  - Источники: https://en.wikipedia.org/wiki/Operation_Uranus
- **kharkiv2022** (2022–2026, 2022)
  - RU: Харьковское контрнаступление, сентябрь 2022 г.: неделями открыто говорилось о готовящемся наступлении на юге, и Россия перебросила тысячи военных на Херсонщину; 6 сентября ВСУ ударили по ослабленному участку, взяли Балаклею, Купянск, Изюм и вышли к Осколу.
  - UK: Харківський контрнаступ, вересень 2022 р.: тижнями відкрито говорилося про підготовку наступу на півдні, і Росія перекинула тисячі військових на Херсонщину; 6 вересня ЗСУ вдарили по ослабленій ділянці, взяли Балаклію, Куп’янськ, Ізюм і вийшли до Осколу.
  - EN: Kharkiv counteroffensive, September 2022: for weeks a coming southern offensive was openly talked up and Russia moved thousands of troops to Kherson Oblast; on 6 September Ukraine struck the thinned sector, took Balakliia, Kupiansk and Izium and reached the Oskil.
  - Источники: https://en.wikipedia.org/wiki/2022_Kharkiv_counteroffensive
- **sedan1940** (классика, 1940)
  - RU: Седан, май 1940 г.: главный удар немцы нанесли через Арденны на Седан, а наступление группы армий «Б» в Бельгии стало отвлекающим и увлекло союзные подвижные силы на линию Диля; 13 мая XIX танковый корпус Гудериана форсировал Маас у Седана после многочасового массированного удара авиации.
  - UK: Седан, травень 1940 р.: головний удар німці завдали через Арденни на Седан, а наступ групи армій «Б» у Бельгії став відволікальним і втягнув союзні рухливі сили на лінію Діля; 13 травня XIX танковий корпус Гудеріана форсував Маас біля Седана після багатогодинного масованого удару авіації.
  - EN: Sedan, May 1940: the Germans made their main effort through the Ardennes towards Sedan while Army Group B’s attack into Belgium acted as a diversion and drew the Allied mobile forces to the Dyle line; on 13 May Guderian’s XIX Panzer Corps forced the Meuse at Sedan after hours of massed air attack.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Sedan_(1940)

**Удачное отступление от правила**

- **brusilov1916** (классика, 1916)
  - RU: Брусиловский прорыв, июнь 1916 г.: Юго-Западный фронт атаковал всеми четырьмя армиями на фронте около 300 км, с короткой точной артподготовкой и маскировкой; австро-венгерское командование не смогло собрать резервы против одного удара, и оборона была прорвана в нескольких местах.
  - UK: Брусиловський прорив, червень 1916 р.: Південно-Західний фронт атакував усіма чотирма арміями на фронті близько 300 км, з короткою точною артпідготовкою й маскуванням; австро-угорське командування не змогло зібрати резерви проти одного удару, і оборону було прорвано в кількох місцях.
  - EN: Brusilov offensive, June 1916: the Southwestern Front attacked with all four armies on a front of about 300 km, with short, precise bombardments and deception; the Austro-Hungarian command could not mass reserves against a single blow and its line broke in several places.
  - Источники: https://en.wikipedia.org/wiki/Brusilov_offensive ; https://www.historyofwar.org/articles/battles_kovel_stanislav.html
  - Почему сработало, RU: Брусилов не создавал подавляющего перевеса на одном участке и добился прорыва внезапностью и одновременностью.
  - Почему сработало, UK: Брусилов не створював переважної переваги на одній ділянці й досяг прориву раптовістю та одночасністю.
  - Почему сработало, EN: Brusilov did not create overwhelming superiority on one sector and broke through by surprise and simultaneity.

## П8. Огонь / Вогонь / Fires

- RU: Наступление строится вокруг огня: найденное орудие противника — первая цель своей артиллерии, а штурм начинается после того, как огневая база готова.
- UK: Наступ будується довкола вогню: знайдена гармата противника — перша ціль своєї артилерії, а штурм починається після того, як вогнева база готова.
- EN: Offence is built around fire: a located enemy gun is the first target of your own artillery, and the assault begins once the fire base is ready.
- Источник: `mcdp1-3`
- Примеры: somme1916, kurskCounterprep1943, novodarivka2023

### P8.1 Дуэль орудий: бить по видимому орудию / Дуель гармат: бити по видимій гарматі / Gun duel: fire at a visible gun

Фаза: turning; механика: all; детектор: да; источник: `mcdp1-3` (Fires; counter-battery).

**Формулировка**

- RU: Снаряд по клетке орудия бьёт его полным уроном (3–5 при 9 ОЗ), поэтому замеченное орудие противника — первая цель; перезарядка 8 с.
- UK: Снаряд по клітинці гармати б’є її повним уроном (3–5 при 9 ОЗ), тому помічена гармата противника — перша ціль; перезаряджання 8 с.
- EN: A shell on the gun’s cell hits it for full damage (3–5 against 9 HP), so a spotted enemy gun is the first target; reload takes 8 s.

**Соблюдение**

- RU: После того как орудие противника стало видно, своё орудие выстрелило по нему в течение 12 с.
- UK: Після того як гармату противника стало видно, своя гармата вистрілила по ній протягом 12 с.
- EN: Once the enemy gun became visible, your gun fired at it within 12 s.

**Нарушение**

- RU: Орудие противника было видно, а своё стреляло по другим целям или молчало.
- UK: Гармату противника було видно, а своя стріляла по інших цілях або мовчала.
- EN: The enemy gun was visible, while your gun fired at other targets or stayed silent.

**Как переиграть противника**

- RU: Не показывайте своё орудие наблюдателям противника и уводите его после выстрелов.
- UK: Не показуйте свою гармату спостерігачам противника й відводьте її після пострілів.
- EN: Keep your gun out of enemy observers’ sight and move it after firing.

**Задание**

- RU: Как только орудие противника появится на карте, дайте по нему 2–3 выстрела подряд.
- UK: Щойно гармата противника з’явиться на мапі, дайте по ній 2–3 постріли поспіль.
- EN: As soon as the enemy gun appears on the map, fire 2–3 shells at it in a row.

**Исторические примеры**

- **midway1942** (классика, 1942)
  - RU: Мидуэй, июнь 1942 г.: американцы первыми обнаружили японское авианосное соединение и нанесли удар раньше, чем японцы нашли американские авианосцы; все четыре японских ударных авианосца были потоплены ценой «Йорктауна».
  - UK: Мідвей, червень 1942 р.: американці першими виявили японське авіаносне з’єднання й ударили раніше, ніж японці знайшли американські авіаносці; усі чотири японські ударні авіаносці було потоплено ціною «Йорктауна».
  - EN: Midway, June 1942: US forces located the Japanese carrier force first and struck before the Japanese had found the US carriers; all four Japanese fleet carriers were sunk for the loss of USS Yorktown.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Midway
- **kurskCounterprep1943** (классика, 1943)
  - RU: Курск, ночь на 5 июля 1943 г.: советская артиллерия провела контрподготовку по сосредоточившимся для атаки немецким войскам; она задержала, но не сорвала начало операции «Цитадель».
  - UK: Курськ, ніч на 5 липня 1943 р.: радянська артилерія провела контрпідготовку по німецьких військах, що зосередилися для атаки; вона затримала, але не зірвала початок операції «Цитадель».
  - EN: Kursk, night of 4/5 July 1943: Soviet artillery fired a counter-preparation against German forces massing to attack; it delayed but did not derail the start of Operation Citadel.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Kursk
- **kherson2022** (2022–2026, 2022)
  - RU: Херсон, 2022 г.: удары HIMARS по Антоновскому и Дарьевскому мостам, переправе у Каховской ГЭС, складам боеприпасов и пунктам управления к осени почти отрезали российские войска на правом берегу Днепра от снабжения; 9 ноября Россия объявила об отходе, 11 ноября ВСУ вошли в город.
  - UK: Херсон, 2022 р.: удари HIMARS по Антонівському й Дар’ївському мостах, переправі біля Каховської ГЕС, складах боєприпасів і пунктах управління до осені майже відрізали російські війська на правому березі Дніпра від постачання; 9 листопада Росія оголосила про відхід, 11 листопада ЗСУ увійшли в місто.
  - EN: Kherson, 2022: HIMARS strikes on the Antonivskyi and Daryivka bridges, the Kakhovka dam crossing, ammunition depots and command posts had by autumn largely cut Russian forces on the right bank of the Dnipro off from supply; Russia announced its withdrawal on 9 November and Ukrainian troops entered the city on 11 November.
  - Источники: https://en.wikipedia.org/wiki/2022_Kherson_counteroffensive

**Удачное отступление от правила**

- **friedland1807** (классика, 1807)
  - RU: Фридланд, 14 июня 1807 г.: генерал Сенармон выдвинул массу орудий на дистанцию картечного огня к русской линии; их огонь за считаные минуты сломил оборону и стал решающим для победы французов.
  - UK: Фрідланд, 14 червня 1807 р.: генерал Сенармон висунув масу гармат на дистанцію картечного вогню до російської лінії; їхній вогонь за лічені хвилини зламав оборону й став вирішальним для перемоги французів.
  - EN: Friedland, 14 June 1807: General Sénarmont pushed a mass of guns forward to canister range of the Russian line; their fire broke the defence within minutes and was decisive for the French victory.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Friedland
  - Почему сработало, RU: Под Фридландом Сенармон бил не по артиллерии противника, а по пехоте с картечной дистанции, и это решило бой.
  - Почему сработало, UK: Під Фрідландом Сенармон бив не по артилерії противника, а по піхоті з картечної дистанції, і це вирішило бій.
  - Почему сработало, EN: At Friedland Sénarmont fired not at the enemy artillery but at the infantry from canister range, and that decided the battle.

### P8.2 Стрелять по видимым целям / Стріляти по видимих цілях / Fire at observed targets

Фаза: turning; механика: all; детектор: да; источник: `mcdp1-3` (Observed fire).

**Формулировка**

- RU: Снаряд делит урон между всеми силами противника в клетке; выстрел по клетке, где противника не видно, обычно пропадает.
- UK: Снаряд ділить урон між усіма силами противника в клітинці; постріл по клітинці, де противника не видно, зазвичай пропадає.
- EN: A shell splits its damage among all enemy forces in the cell; a shot at a cell where no enemy is seen is usually wasted.

**Соблюдение**

- RU: Большинство выстрелов пришлось по клеткам с видимым противником.
- UK: Більшість пострілів припала на клітинки з видимим противником.
- EN: Most shots landed on cells with a visible enemy.

**Нарушение**

- RU: Большинство выстрелов ушло по клеткам, где противника не было видно.
- UK: Більшість пострілів пішла по клітинках, де противника не було видно.
- EN: Most shots went to cells where no enemy was visible.

**Как переиграть противника**

- RU: Держите группы в клетках, которые противник не видит: так его орудие стреляет вслепую.
- UK: Тримайте групи в клітинках, яких противник не бачить: так його гармата стріляє наосліп.
- EN: Keep your groups in cells the enemy cannot see, so his gun fires blind.

**Задание**

- RU: Стреляйте только по клеткам, где противник виден сейчас, а при отсутствии целей держите выстрел для его орудия.
- UK: Стріляйте лише по клітинках, де противника видно зараз, а без цілей тримайте постріл для його гармати.
- EN: Fire only at cells where the enemy is visible now; with no targets, hold the shot for his gun.

**Исторические примеры**

- **somme1916** (классика, 1916)
  - RU: Сомма, 1 июля 1916 г.: недельная артподготовка на юге резала проволоку и разрушала оборону, но на многих северных участках немецкие пулемёты и гарнизоны глубоких блиндажей уцелели; потери британцев в первый день — 57 470 человек, из них 19 240 убитыми.
  - UK: Сомма, 1 липня 1916 р.: тижнева артпідготовка на півдні різала дріт і руйнувала оборону, але на багатьох північних ділянках німецькі кулемети й гарнізони глибоких бліндажів уціліли; втрати британців першого дня — 57 470 осіб, із них 19 240 убитими.
  - EN: Somme, 1 July 1916: the week-long bombardment cut the wire and wrecked defences in the south, but in many northern sectors German machine guns and deep-dugout garrisons survived; British casualties on the first day were 57,470, of whom 19,240 were killed.
  - Источники: https://en.wikipedia.org/wiki/First_day_on_the_Somme
- **novodarivka2023** (2022–2026, 2023)
  - RU: Новодаровка и Ровнополь, июнь 2023 г. (разбор Army.mil «Blocked and Bloodied»): у Новодаровки прорыв минного поля провалился — без дыма и без группы огневой поддержки одна артиллерия не подавила обороняющихся; у Ровнополя батарея и танки подавили оборону, дым и ложная атака отвлекли внимание, а третий взвод тихо проделал проходы — рота противника отошла.
  - UK: Новодарівка і Рівнопіль, червень 2023 р. (розбір Army.mil «Blocked and Bloodied»): біля Новодарівки прорив мінного поля провалився — без диму й без групи вогневої підтримки сама артилерія не придушила оборонців; біля Рівнополя батарея й танки придушили оборону, дим і хибна атака відволікли увагу, а третій взвод тихо зробив проходи — рота противника відійшла.
  - EN: Novodarivka and Rivnopil, June 2023 (Army.mil, “Blocked and Bloodied”): at Novodarivka the minefield breach failed — with no smoke and no direct-fire support force, artillery alone could not suppress the defenders; at Rivnopil a battery and tanks suppressed the defence, smoke and a feint drew attention away and a third platoon quietly opened lanes — the enemy company withdrew.
  - Источники: https://www.army.mil/article/286857

**Удачное отступление от правила**

- **cambrai1917** (классика, 1917)
  - RU: Камбре, 20 ноября 1917 г.: около 437 танков и 1003 орудия, стрелявшие без пристрелки, добились внезапности и вклинились в линию Гинденбурга до 8 км; развить успех было нечем, и после немецкого контрудара 30 ноября бо́льшая часть захваченного была оставлена к 7 декабря.
  - UK: Камбре, 20 листопада 1917 р.: близько 437 танків і 1003 гармати, що стріляли без пристрілки, досягли раптовості й вклинилися в лінію Гінденбурга до 8 км; розвинути успіх не було чим, і після німецького контрудару 30 листопада більшу частину захопленого було залишено до 7 грудня.
  - EN: Cambrai, 20 November 1917: about 437 tanks and 1,003 guns firing without prior registration achieved surprise and broke up to 8 km into the Hindenburg Line; exploitation faltered, and after the German counterattack of 30 November most gains were given up by 7 December.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Cambrai_(1917)
  - Почему сработало, RU: Под Камбре огонь вели по расчётным данным без пристрелки, и это дало внезапность в первый день.
  - Почему сработало, UK: Під Камбре вогонь вели за розрахунковими даними без пристрілки, і це дало раптовість першого дня.
  - Почему сработало, EN: At Cambrai fire was laid from predicted data without registration, which gave surprise on the first day.

### P8.3 Огневая база перед штурмом / Вогнева база перед штурмом / Fire base before the assault

Фаза: opening; механика: all; детектор: нет; источник: `mcdp1-3` (Fire support before the assault).

**Формулировка**

- RU: Перед штурмом поста 2–3 своих поста разворачиваются на соседних клетках с разных сторон и только затем входит основная группа.
- UK: Перед штурмом поста 2–3 свої пости розгортаються на сусідніх клітинках з різних боків і лише потім входить основна група.
- EN: Before assaulting a post, 2–3 own posts deploy on adjacent cells from different sides; only then does the main group go in.

**Соблюдение**

- RU: Основная группа вошла после развёртывания постов огневой базы.
- UK: Основна група увійшла після розгортання постів вогневої бази.
- EN: The main group went in after the fire-base posts had deployed.

**Нарушение**

- RU: Штурм шёл одной группой в лоб без огневой базы.
- UK: Штурм ішов однією групою в лоб без вогневої бази.
- EN: The assault went in head-on with a single group and no fire base.

**Как переиграть противника**

- RU: Срывайте огневую базу, пока она разворачивается: неготовые посты не стреляют.
- UK: Зривайте вогневу базу, поки вона розгортається: неготові пости не стріляють.
- EN: Break up the fire base while it deploys: posts that are not ready do not fire.

**Задание**

- RU: Перед следующей атакой на пост сначала поставьте два поста на соседних клетках с разных сторон.
- UK: Перед наступною атакою на пост спочатку поставте два пости на сусідніх клітинках з різних боків.
- EN: Before your next attack on a post, first place two posts on adjacent cells from different sides.

**Исторические примеры**

- **novodarivka2023** (2022–2026, 2023)
  - RU: Новодаровка и Ровнополь, июнь 2023 г. (разбор Army.mil «Blocked and Bloodied»): у Новодаровки прорыв минного поля провалился — без дыма и без группы огневой поддержки одна артиллерия не подавила обороняющихся; у Ровнополя батарея и танки подавили оборону, дым и ложная атака отвлекли внимание, а третий взвод тихо проделал проходы — рота противника отошла.
  - UK: Новодарівка і Рівнопіль, червень 2023 р. (розбір Army.mil «Blocked and Bloodied»): біля Новодарівки прорив мінного поля провалився — без диму й без групи вогневої підтримки сама артилерія не придушила оборонців; біля Рівнополя батарея й танки придушили оборону, дим і хибна атака відволікли увагу, а третій взвод тихо зробив проходи — рота противника відійшла.
  - EN: Novodarivka and Rivnopil, June 2023 (Army.mil, “Blocked and Bloodied”): at Novodarivka the minefield breach failed — with no smoke and no direct-fire support force, artillery alone could not suppress the defenders; at Rivnopil a battery and tanks suppressed the defence, smoke and a feint drew attention away and a third platoon quietly opened lanes — the enemy company withdrew.
  - Источники: https://www.army.mil/article/286857
- **somme1916** (классика, 1916)
  - RU: Сомма, 1 июля 1916 г.: недельная артподготовка на юге резала проволоку и разрушала оборону, но на многих северных участках немецкие пулемёты и гарнизоны глубоких блиндажей уцелели; потери британцев в первый день — 57 470 человек, из них 19 240 убитыми.
  - UK: Сомма, 1 липня 1916 р.: тижнева артпідготовка на півдні різала дріт і руйнувала оборону, але на багатьох північних ділянках німецькі кулемети й гарнізони глибоких бліндажів уціліли; втрати британців першого дня — 57 470 осіб, із них 19 240 убитими.
  - EN: Somme, 1 July 1916: the week-long bombardment cut the wire and wrecked defences in the south, but in many northern sectors German machine guns and deep-dugout garrisons survived; British casualties on the first day were 57,470, of whom 19,240 were killed.
  - Источники: https://en.wikipedia.org/wiki/First_day_on_the_Somme

**Удачное отступление от правила**

- **brusilov1916** (классика, 1916)
  - RU: Брусиловский прорыв, июнь 1916 г.: Юго-Западный фронт атаковал всеми четырьмя армиями на фронте около 300 км, с короткой точной артподготовкой и маскировкой; австро-венгерское командование не смогло собрать резервы против одного удара, и оборона была прорвана в нескольких местах.
  - UK: Брусиловський прорив, червень 1916 р.: Південно-Західний фронт атакував усіма чотирма арміями на фронті близько 300 км, з короткою точною артпідготовкою й маскуванням; австро-угорське командування не змогло зібрати резерви проти одного удару, і оборону було прорвано в кількох місцях.
  - EN: Brusilov offensive, June 1916: the Southwestern Front attacked with all four armies on a front of about 300 km, with short, precise bombardments and deception; the Austro-Hungarian command could not mass reserves against a single blow and its line broke in several places.
  - Источники: https://en.wikipedia.org/wiki/Brusilov_offensive ; https://www.historyofwar.org/articles/battles_kovel_stanislav.html
  - Почему сработало, RU: Брусилов заменил долгую артподготовку короткой и точной — внезапность оказалась важнее длительности огня.
  - Почему сработало, UK: Брусилов замінив довгу артпідготовку короткою й точною — раптовість виявилася важливішою за тривалість вогню.
  - Почему сработало, EN: Brusilov replaced the long bombardment with a short, precise one — surprise mattered more than duration.

## П9. Манёвр / Маневр / Manoeuvre

- RU: Обход и удар в стык предпочтительнее лобовой атаки; противника сначала сковывают, затем бьют туда, где он не может ответить.
- UK: Обхід і удар у стик кращі за лобову атаку; противника спочатку сковують, потім б’ють туди, де він не може відповісти.
- EN: Envelopment and blows at the seams are preferred to frontal attack; the enemy is fixed first, then struck where he cannot respond.
- Источник: `mcdp1-3`
- Примеры: uranus1942, marne1914, kharkiv2022

### P9.1 Обход, а не лоб / Обхід, а не лоб / Envelop rather than attack frontally

Фаза: opening; механика: all; детектор: да; источник: `mcdp1-3` (Forms of manoeuvre).

**Формулировка**

- RU: Атакуют там, где обороны меньше, — во фланг, в стык, мимо главных сил противника; лобовая атака на укрытую оборону дорога.
- UK: Атакують там, де оборони менше, — у фланг, у стик, повз головні сили противника; лобова атака на вкриту оборону дорога.
- EN: Attack where the defence is thinnest — a flank, a seam, past the enemy main body; a frontal attack on a covered defence is costly.

**Соблюдение**

- RU: К орудию вышли на направлении, где не было главных сил противника.
- UK: До гармати вийшли на напрямку, де не було головних сил противника.
- EN: The gun was reached on an axis away from the enemy main body.

**Нарушение**

- RU: Атака в лоб на укрытую или более сильную оборону была отбита.
- UK: Атаку в лоб на вкриту чи сильнішу оборону було відбито.
- EN: A frontal attack on a covered or stronger defence was repelled.

**Как переиграть противника**

- RU: Держите охранение на флангах: обход виден заранее.
- UK: Тримайте охорону на флангах: обхід видно заздалегідь.
- EN: Keep screens on the flanks: an envelopment can then be seen in advance.

**Задание**

- RU: Найдите направление, где противника меньше всего, и ведите удар туда, а не на его главные силы.
- UK: Знайдіть напрямок, де противника найменше, і ведіть удар туди, а не на його головні сили.
- EN: Find the axis where the enemy is weakest and strike there, not at his main body.

**Исторические примеры**

- **uranus1942** (классика, 1942)
  - RU: Операция «Уран», ноябрь 1942 г.: 19–20 ноября советские войска ударили по более слабым румынским 3-й и 4-й армиям, прикрывавшим фланги 6-й армии, и 22–23 ноября замкнули кольцо у Калача и Советского.
  - UK: Операція «Уран», листопад 1942 р.: 19–20 листопада радянські війська вдарили по слабших румунських 3-й і 4-й арміях, що прикривали фланги 6-ї армії, і 22–23 листопада замкнули кільце біля Калача й Радянського.
  - EN: Operation Uranus, November 1942: on 19–20 November Soviet forces struck the weaker Romanian Third and Fourth Armies guarding the flanks of the German Sixth Army and closed the ring near Kalach and Sovetsky on 22–23 November.
  - Источники: https://en.wikipedia.org/wiki/Operation_Uranus
- **marne1914** (классика, 1914)
  - RU: Марна, сентябрь 1914 г.: развернувшись против французской 6-й армии, 1-я армия Клука открыла разрыв около 50 км со 2-й армией Бюлова; британцы и французская 5-я армия вошли в этот стык, и немцы отошли за Эну.
  - UK: Марна, вересень 1914 р.: розвернувшись проти французької 6-ї армії, 1-ша армія Клука відкрила розрив близько 50 км із 2-ю армією Бюлова; британці й французька 5-та армія увійшли в цей стик, і німці відійшли за Ену.
  - EN: Marne, September 1914: turning to face the French Sixth Army, Kluck’s First Army opened a gap of about 50 km to Bülow’s Second Army; the BEF and the French Fifth Army advanced into it and the Germans fell back to the Aisne.
  - Источники: https://en.wikipedia.org/wiki/First_Battle_of_the_Marne
- **vuhledar2023** (2022–2026, 2023)
  - RU: Угледар, январь–февраль 2023 г.: российские морские пехотные бригады раз за разом атаковали бронеколоннами по открытой заминированной местности; мины, артиллерия и противотанковый огонь останавливали атаки, наступление захлебнулось, а 155-я бригада, по оценке Минобороны Великобритании, понесла крайне высокие потери.
  - UK: Вугледар, січень–лютий 2023 р.: російські бригади морської піхоти раз у раз атакували бронеколонами по відкритій замінованій місцевості; міни, артилерія та протитанковий вогонь зупиняли атаки, наступ захлинувся, а 155-та бригада, за оцінкою Міноборони Великої Британії, зазнала надзвичайно високих втрат.
  - EN: Vuhledar, January–February 2023: Russian naval infantry brigades repeatedly attacked with armoured columns across open, heavily mined ground; mines, artillery and anti-tank fire stopped the attacks, the offensive stalled and, according to the UK Ministry of Defence, the 155th Brigade apparently suffered extremely high casualties.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Vuhledar ; https://www.rferl.org/a/ukraine-russia-battle-vuhledar/32276547.html

**Удачное отступление от правила**

- **sedan1940** (классика, 1940)
  - RU: Седан, май 1940 г.: главный удар немцы нанесли через Арденны на Седан, а наступление группы армий «Б» в Бельгии стало отвлекающим и увлекло союзные подвижные силы на линию Диля; 13 мая XIX танковый корпус Гудериана форсировал Маас у Седана после многочасового массированного удара авиации.
  - UK: Седан, травень 1940 р.: головний удар німці завдали через Арденни на Седан, а наступ групи армій «Б» у Бельгії став відволікальним і втягнув союзні рухливі сили на лінію Діля; 13 травня XIX танковий корпус Гудеріана форсував Маас біля Седана після багатогодинного масованого удару авіації.
  - EN: Sedan, May 1940: the Germans made their main effort through the Ardennes towards Sedan while Army Group B’s attack into Belgium acted as a diversion and drew the Allied mobile forces to the Dyle line; on 13 May Guderian’s XIX Panzer Corps forced the Meuse at Sedan after hours of massed air attack.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Sedan_(1940)
  - Почему сработало, RU: У Седана немцы атаковали в лоб через Маас, но в точке удара сосредоточили подавляющие силы и авиацию.
  - Почему сработало, UK: Біля Седана німці атакували в лоб через Маас, але в точці удару зосередили переважні сили й авіацію.
  - Почему сработало, EN: At Sedan the Germans attacked head-on across the Meuse but massed overwhelming force and air power at that point.

### P9.2 Сковать перед рейдом / Скувати перед рейдом / Fix before the raid

Фаза: finale; механика: all; детектор: да; источник: `mcdp1-3` (Fix and strike).

**Формулировка**

- RU: Пост в контакте не может уйти целиком; пока свои группы держат противника в бою, рейд к орудию идёт без перехвата.
- UK: Пост у контакті не може піти цілком; поки свої групи тримають противника в бою, рейд до гармати йде без перехоплення.
- EN: A post in contact cannot withdraw entirely; while your groups hold the enemy in combat, the raid on the gun goes in unintercepted.

**Соблюдение**

- RU: Во время броска к орудию свои группы вели бой с противником на другом участке.
- UK: Під час кидка до гармати свої групи вели бій з противником на іншій ділянці.
- EN: During the thrust to the gun your groups were fighting the enemy elsewhere.

**Нарушение**

- RU: Рейд шёл, пока остальные силы противника были свободны и могли перехватить его.
- UK: Рейд ішов, поки інші сили противника були вільні й могли його перехопити.
- EN: The raid went in while the rest of the enemy forces were free to intercept it.

**Как переиграть противника**

- RU: Не давайте сковать все свои группы: держите свободный резерв для перехвата.
- UK: Не давайте скувати всі свої групи: тримайте вільний резерв для перехоплення.
- EN: Do not let all your groups be fixed: keep a free reserve for interception.

**Задание**

- RU: Перед рейдом навяжите бой малыми группами всем постам противника, которые могут прийти на помощь орудию.
- UK: Перед рейдом нав’яжіть бій малими групами всім постам противника, які можуть прийти на допомогу гарматі.
- EN: Before the raid engage every enemy post that could help the gun with small groups.

**Исторические примеры**

- **austerlitz1805** (классика, 1805)
  - RU: Аустерлиц, 2 декабря 1805 г.: Наполеон намеренно ослабил правый фланг и оставил союзникам Праценские высоты, чтобы втянуть их в атаку на свой правый фланг; затем корпус Сульта ударом в центр взял высоты и рассёк союзную армию.
  - UK: Аустерліц, 2 грудня 1805 р.: Наполеон навмисно послабив правий фланг і залишив союзникам Праценські висоти, щоб втягнути їх в атаку на свій правий фланг; потім корпус Сульта ударом у центр узяв висоти й розсік союзну армію.
  - EN: Austerlitz, 2 December 1805: Napoleon deliberately weakened his right flank and left the Pratzen Heights to the Allies to draw them into attacking it; Soult’s corps then struck the centre, took the heights and split the Allied army.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Austerlitz
- **plancenoit1815** (классика, 1815)
  - RU: Ватерлоо, Планшенуа, 1815 г.: удар пруссаков по Планшенуа заставил Наполеона отправить туда Молодую гвардию и несколько батальонов Старой и Средней гвардии; для последней атаки на линию Веллингтона гвардии осталось меньше.
  - UK: Ватерлоо, Плансенуа, 1815 р.: удар пруссаків по Плансенуа змусив Наполеона відправити туди Молоду гвардію та кілька батальйонів Старої й Середньої гвардії; для останньої атаки на лінію Веллінгтона гвардії лишилося менше.
  - EN: Waterloo, Plancenoit, 1815: the Prussian assault on Plancenoit forced Napoleon to send the Young Guard and several Old and Middle Guard battalions to hold his right flank, leaving fewer Guard troops for the final attack on Wellington’s line.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Waterloo
- **mariupol2022** (2022–2026, 2022)
  - RU: Мариуполь, февраль–май 2022 г.: защитники, в конце сосредоточенные на «Азовстали», держались с 24 февраля до сдачи по приказу 16–20 мая; по словам украинских официальных лиц и тогдашней прессы, оборона сковывала значительные российские силы и задержала наступление в Донбассе.
  - UK: Маріуполь, лютий–травень 2022 р.: захисники, наприкінці зосереджені на «Азовсталі», трималися з 24 лютого до здачі за наказом 16–20 травня; за словами українських посадовців і тодішньої преси, оборона сковувала значні російські сили й затримала наступ на Донбасі.
  - EN: Mariupol, February–May 2022: the defenders, finally concentrated in the Azovstal works, held from 24 February until surrendering on orders on 16–20 May; Ukrainian officials and contemporary reporting said the defence tied down significant Russian forces and delayed the offensive in Donbas.
  - Источники: https://en.wikipedia.org/wiki/Siege_of_Mariupol

**Удачное отступление от правила**

- **kursk2024** (2022–2026, 2024)
  - RU: Курская область, август 2024 г.: ВСУ внезапно пересекли границу на слабо прикрытом участке и к середине августа заняли около 1000 км²; к октябрю продвижение остановилось, к концу ноября Россия вернула около половины, а мартовский контрудар 2025 г. вытеснил основную часть украинских сил.
  - UK: Курська область, серпень 2024 р.: ЗСУ раптово перетнули кордон на слабо прикритій ділянці й до середини серпня зайняли близько 1000 км²; до жовтня просування зупинилося, до кінця листопада Росія повернула близько половини, а березневий контрудар 2025 р. витіснив основну частину українських сил.
  - EN: Kursk Oblast, August 2024: Ukrainian forces crossed the border by surprise on a weakly held sector and held about 1,000 km² by mid-August; the advance stalled by October, Russia regained about half by the end of November, and a March 2025 counterattack forced most Ukrainian forces out.
  - Источники: https://en.wikipedia.org/wiki/2024_Kursk_offensive
  - Почему сработало, RU: В Курской области ВСУ вошли без предварительного сковывания: решила внезапность на слабо прикрытом участке.
  - Почему сработало, UK: У Курській області ЗСУ увійшли без попереднього сковування: вирішила раптовість на слабо прикритій ділянці.
  - Почему сработало, EN: In Kursk Oblast Ukraine went in without first fixing the enemy: surprise on a weakly held sector decided it.

### P9.3 Рейд, который можно поддержать / Рейд, який можна підтримати / A raid that can be supported

Фаза: finale; механика: all; детектор: нет; источник: `mcdp1-3` (Exploitation).

**Формулировка**

- RU: Глубокий рейд без пути для подкрепления отрезается раньше, чем возьмёт орудие.
- UK: Глибокий рейд без шляху для підкріплення відрізають раніше, ніж він візьме гармату.
- EN: A deep raid with no route for reinforcement is cut off before it takes the gun.

**Соблюдение**

- RU: За рейдом шла вторая группа или путь к нему оставался открытым.
- UK: За рейдом ішла друга група або шлях до нього лишався відкритим.
- EN: A second group followed the raid or the route to it stayed open.

**Нарушение**

- RU: Рейдовая группа была отрезана и уничтожена до захвата.
- UK: Рейдову групу було відрізано й знищено до захоплення.
- EN: The raiding group was cut off and destroyed before the capture.

**Как переиграть противника**

- RU: Отрежьте рейд постом позади него и добейте огнём.
- UK: Відріжте рейд постом позаду нього й добийте вогнем.
- EN: Cut the raid off with a post behind it and finish it with fire.

**Задание**

- RU: Пускайте рейд, только когда за ним готова идти вторая группа.
- UK: Пускайте рейд, лише коли за ним готова йти друга група.
- EN: Launch a raid only when a second group is ready to follow.

**Исторические примеры**

- **marketGarden1944** (классика, 1944)
  - RU: «Маркет Гарден», сентябрь 1944 г.: британская 1-я воздушно-десантная дивизия высадилась до 13 км от Арнемского моста, и к мосту прорвалась лишь небольшая часть; 30-й корпус, наступавший по единственной узкой дороге, не успел, и дивизия потеряла около трёх четвертей состава.
  - UK: «Маркет Гарден», вересень 1944 р.: британська 1-ша повітряно-десантна дивізія висадилася до 13 км від Арнемського мосту, і до мосту прорвалася лише невелика частина; 30-й корпус, що наступав єдиною вузькою дорогою, не встиг, і дивізія втратила близько трьох чвертей складу.
  - EN: Market Garden, September 1944: the British 1st Airborne Division landed up to 13 km from the Arnhem bridge and only a small force reached it; XXX Corps, advancing along a single narrow road, could not arrive in time and the division lost about three-quarters of its strength.
  - Источники: https://en.wikipedia.org/wiki/Operation_Market_Garden ; https://en.wikipedia.org/wiki/Battle_of_Arnhem
- **dobropillia2025** (2022–2026, 2025)
  - RU: Доброполье, август 2025 г.: малые российские пехотные группы просочились через слабо прикрытый участок и продвинулись на 10–15 км, но закрепить и развить успех не смогли; украинские резервы отрезали выступ и к концу октября почти очистили его.
  - UK: Добропілля, серпень 2025 р.: малі російські піхотні групи просочилися крізь слабо прикриту ділянку й просунулися на 10–15 км, але закріпити й розвинути успіх не змогли; українські резерви відрізали виступ і до кінця жовтня майже очистили його.
  - EN: Dobropillia, August 2025: small Russian infantry groups infiltrated a weakly held sector and pushed 10–15 km, but could not consolidate or exploit it; Ukrainian reserves cut off the salient and had almost cleared it by late October.
  - Источники: https://kyivindependent.com/analysis-clean-up-of-dobropillia-breakthrough-nears-final-phase-but-larger-concerns-remain
- **hostomel2022** (2022–2026, 2022)
  - RU: Гостомель, 24 февраля 2022 г.: российский вертолётный десант захватил аэродром, но вечерняя украинская контратака отбросила его, и транспортные Ил-76 с подкреплением сесть не смогли; аэродром перешёл под российский контроль лишь 25 февраля, с подходом наземных сил, и был оставлен при отходе из-под Киева.
  - UK: Гостомель, 24 лютого 2022 р.: російський вертолітний десант захопив аеродром, але вечірня українська контратака відкинула його, і транспортні Іл-76 із підкріпленням сісти не змогли; аеродром перейшов під російський контроль лише 25 лютого, з підходом наземних сил, і був залишений під час відходу з-під Києва.
  - EN: Hostomel, 24 February 2022: a Russian helicopter-borne assault took the airfield, but a Ukrainian counterattack that evening pushed it back and the Il-76 transports with reinforcements could not land; Russian control came only on 25 February with ground forces, and the airfield was abandoned in the withdrawal from Kyiv.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Antonov_Airport

**Удачное отступление от правила**

- **kharkiv2022** (2022–2026, 2022)
  - RU: Харьковское контрнаступление, сентябрь 2022 г.: неделями открыто говорилось о готовящемся наступлении на юге, и Россия перебросила тысячи военных на Херсонщину; 6 сентября ВСУ ударили по ослабленному участку, взяли Балаклею, Купянск, Изюм и вышли к Осколу.
  - UK: Харківський контрнаступ, вересень 2022 р.: тижнями відкрито говорилося про підготовку наступу на півдні, і Росія перекинула тисячі військових на Херсонщину; 6 вересня ЗСУ вдарили по ослабленій ділянці, взяли Балаклію, Куп’янськ, Ізюм і вийшли до Осколу.
  - EN: Kharkiv counteroffensive, September 2022: for weeks a coming southern offensive was openly talked up and Russia moved thousands of troops to Kherson Oblast; on 6 September Ukraine struck the thinned sector, took Balakliia, Kupiansk and Izium and reached the Oskil.
  - Источники: https://en.wikipedia.org/wiki/2022_Kharkiv_counteroffensive
  - Почему сработало, RU: Под Харьковом ВСУ быстро вышли к Осколу, не дожидаясь подхода всех сил: оборона противника рушилась.
  - Почему сработало, UK: Під Харковом ЗСУ швидко вийшли до Осколу, не чекаючи підходу всіх сил: оборона противника руйнувалася.
  - Почему сработало, EN: Near Kharkiv Ukraine pushed fast to the Oskil without waiting for all forces: the enemy defence was collapsing.

## П10. Резервы / Резерви / Reserves

- RU: Резерв держится вне огня противника, вводится по заранее понятному признаку целым пакетом и сразу восстанавливается.
- UK: Резерв тримають поза вогнем противника, вводять за заздалегідь зрозумілою ознакою цілим пакетом і одразу відновлюють.
- EN: The reserve is kept out of the enemy’s fire, committed on a clear trigger as one package and reconstituted at once.
- Источник: `fm3-90`
- Примеры: austerlitzGuard1805, kursk1943, dobropillia2025

### P10.1 Держать резерв / Тримати резерв / Keep a reserve

Фаза: start; механика: all; детектор: да; источник: `fm3-90` (9-13: reserve size).

**Формулировка**

- RU: К первому контакту на базах или в сборном районе остаётся не меньше 15% сил; базы при этом сильнее отвечают огнём.
- UK: На перший контакт на базах або в збірному районі лишається не менше 15% сил; бази при цьому сильніше відповідають вогнем.
- EN: At first contact at least 15% of the force remains on the bases or in an assembly area; the bases also fire harder.

**Соблюдение**

- RU: К контакту в резерве было 15% сил и больше.
- UK: На момент контакту в резерві було 15% сил і більше.
- EN: At contact 15% of the force or more was in reserve.

**Нарушение**

- RU: К контакту в резерве оставалось меньше 10% сил.
- UK: На момент контакту в резерві лишалося менше 10% сил.
- EN: At contact less than 10% of the force was left in reserve.

**Как переиграть противника**

- RU: Против противника без резерва бейте вторым ударом: ответить ему нечем.
- UK: Проти противника без резерву бийте другим ударом: відповісти йому нічим.
- EN: Against an enemy without a reserve, strike a second time: he has nothing to answer with.

**Задание**

- RU: До первого контакта держите на базах не меньше пятой части сил.
- UK: До першого контакту тримайте на базах не менше п’ятої частини сил.
- EN: Until first contact keep at least a fifth of your force on the bases.

**Исторические примеры**

- **austerlitzGuard1805** (классика, 1805)
  - RU: Аустерлиц, 1805 г.: Наполеон держал Императорскую гвардию в резерве и около полудня бросил её кавалерию против контратаки русской гвардии на Праценских высотах; гвардейская пехота так и осталась нетронутой.
  - UK: Аустерліц, 1805 р.: Наполеон тримав Імператорську гвардію в резерві й близько полудня кинув її кінноту проти контратаки російської гвардії на Праценських висотах; гвардійська піхота так і лишилася незадіяною.
  - EN: Austerlitz, 1805: Napoleon kept the Imperial Guard in reserve and around midday sent its cavalry against the Russian Guard’s counterattack on the Pratzen Heights; the Guard infantry stayed largely uncommitted.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Austerlitz ; https://www.frenchempire.net/battles/austerlitz/
- **kursk1943** (классика, 1943)
  - RU: Курск, 1943 г.: зная о готовящемся ударе, советские фронты с апреля по июль построили оборону в глубину — по три главные полосы и тыловые рубежи, около 500 тыс. противотанковых мин, противотанковые опорные пункты; выдержав удар, они перешли в контрнаступление («Кутузов» с 12 июля, «Полководец Румянцев» с 3 августа) с вводом резервов, включая Степной фронт.
  - UK: Курськ, 1943 р.: знаючи про підготовку удару, радянські фронти з квітня по липень збудували оборону в глибину — по три головні смуги й тилові рубежі, близько 500 тис. протитанкових мін, протитанкові опорні пункти; витримавши удар, вони перейшли в контрнаступ («Кутузов» з 12 липня, «Полководець Румянцев» з 3 серпня) із введенням резервів, зокрема Степового фронту.
  - EN: Kursk, 1943: forewarned of the attack, the Soviet fronts built a defence in depth from April to July — three main belts each plus rear lines, some 500,000 anti-tank mines and anti-tank strongpoints; having absorbed the blow they counterattacked (Kutuzov from 12 July, Polkovodets Rumyantsev from 3 August) with reserves including the Steppe Front.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Kursk
- **dobropillia2025** (2022–2026, 2025)
  - RU: Доброполье, август 2025 г.: малые российские пехотные группы просочились через слабо прикрытый участок и продвинулись на 10–15 км, но закрепить и развить успех не смогли; украинские резервы отрезали выступ и к концу октября почти очистили его.
  - UK: Добропілля, серпень 2025 р.: малі російські піхотні групи просочилися крізь слабо прикриту ділянку й просунулися на 10–15 км, але закріпити й розвинути успіх не змогли; українські резерви відрізали виступ і до кінця жовтня майже очистили його.
  - EN: Dobropillia, August 2025: small Russian infantry groups infiltrated a weakly held sector and pushed 10–15 km, but could not consolidate or exploit it; Ukrainian reserves cut off the salient and had almost cleared it by late October.
  - Источники: https://kyivindependent.com/analysis-clean-up-of-dobropillia-breakthrough-nears-final-phase-but-larger-concerns-remain

**Удачное отступление от правила**

- **brusilov1916** (классика, 1916)
  - RU: Брусиловский прорыв, июнь 1916 г.: Юго-Западный фронт атаковал всеми четырьмя армиями на фронте около 300 км, с короткой точной артподготовкой и маскировкой; австро-венгерское командование не смогло собрать резервы против одного удара, и оборона была прорвана в нескольких местах.
  - UK: Брусиловський прорив, червень 1916 р.: Південно-Західний фронт атакував усіма чотирма арміями на фронті близько 300 км, з короткою точною артпідготовкою й маскуванням; австро-угорське командування не змогло зібрати резерви проти одного удару, і оборону було прорвано в кількох місцях.
  - EN: Brusilov offensive, June 1916: the Southwestern Front attacked with all four armies on a front of about 300 km, with short, precise bombardments and deception; the Austro-Hungarian command could not mass reserves against a single blow and its line broke in several places.
  - Источники: https://en.wikipedia.org/wiki/Brusilov_offensive ; https://www.historyofwar.org/articles/battles_kovel_stanislav.html
  - Почему сработало, RU: Брусилов наступал без крупных резервов, но одновременные удары не дали противнику использовать свои.
  - Почему сработало, UK: Брусилов наступав без великих резервів, але одночасні удари не дали противнику використати свої.
  - Почему сработало, EN: Brusilov attacked without large reserves, but simultaneous blows kept the enemy from using his.

### P10.2 Вводить целым пакетом / Вводити цілим пакетом / Commit as one package

Фаза: turning; механика: all; детектор: да; источник: `fm3-90` (10-33: commit as a whole).

**Формулировка**

- RU: Резерв вводится одним-двумя крупными приказами, а не каплями по 3–8 бойцов: малые группы гибнут по одной.
- UK: Резерв вводять одним-двома великими наказами, а не краплями по 3–8 бійців: малі групи гинуть по одній.
- EN: The reserve is committed with one or two large orders, not in drops of 3–8 troops: small groups die one by one.

**Соблюдение**

- RU: Резерв вошёл одним пакетом, после чего размен сложился в пользу вводившего.
- UK: Резерв увійшов одним пакетом, після чого розмін склався на користь того, хто вводив.
- EN: The reserve went in as one package and the exchange then favoured the side that committed it.

**Нарушение**

- RU: На одно направление за 30 с ушло четыре и больше малых групп с баз.
- UK: На один напрямок за 30 с пішло чотири й більше малих груп з баз.
- EN: Four or more small groups left the bases for one axis within 30 s.

**Как переиграть противника**

- RU: Встречайте капельные подкрепления постом на подходе: каждая группа приходит одна.
- UK: Зустрічайте крапельні підкріплення постом на підході: кожна група приходить сама.
- EN: Meet drip-fed reinforcements with a post on their route: each group arrives alone.

**Задание**

- RU: Копите резерв до 15–20 бойцов и вводите его одним приказом.
- UK: Накопичуйте резерв до 15–20 бійців і вводьте його одним наказом.
- EN: Build the reserve up to 15–20 troops and commit it with one order.

**Исторические примеры**

- **moscow1941** (классика, 1941)
  - RU: Москва, декабрь 1941 г.: когда немецкое наступление выдохлось на подступах к городу, Красная армия 5–6 декабря перешла в контрнаступление, используя накопленные с осени резервы, в том числе дивизии из Сибири и с Дальнего Востока.
  - UK: Москва, грудень 1941 р.: коли німецький наступ видихся на підступах до міста, Червона армія 5–6 грудня перейшла в контрнаступ, використавши накопичені з осені резерви, зокрема дивізії із Сибіру та Далекого Сходу.
  - EN: Moscow, December 1941: when the German offensive ran out of steam short of the city, the Red Army counterattacked on 5–6 December with reserves built up since the autumn, including divisions from Siberia and the Far East.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Moscow
- **dobropillia2025** (2022–2026, 2025)
  - RU: Доброполье, август 2025 г.: малые российские пехотные группы просочились через слабо прикрытый участок и продвинулись на 10–15 км, но закрепить и развить успех не смогли; украинские резервы отрезали выступ и к концу октября почти очистили его.
  - UK: Добропілля, серпень 2025 р.: малі російські піхотні групи просочилися крізь слабо прикриту ділянку й просунулися на 10–15 км, але закріпити й розвинути успіх не змогли; українські резерви відрізали виступ і до кінця жовтня майже очистили його.
  - EN: Dobropillia, August 2025: small Russian infantry groups infiltrated a weakly held sector and pushed 10–15 km, but could not consolidate or exploit it; Ukrainian reserves cut off the salient and had almost cleared it by late October.
  - Источники: https://kyivindependent.com/analysis-clean-up-of-dobropillia-breakthrough-nears-final-phase-but-larger-concerns-remain

**Удачное отступление от правила**

- **stalingradCity1942** (классика, 1942) — **НЕ ПОДТВЕРЖДЁН**: Interpretive: the “limited reinforcement as bait” framing is not stated by Wikipedia; kept for proofreading only.
  - RU: Сталинград, осень 1942 г.: 62-я армия получала через Волгу ровно столько подкреплений, сколько требовалось, чтобы удержать город, пока для «Урана» копились свежие силы (трактовка, не подтверждённая основным источником).
  - UK: Сталінград, осінь 1942 р.: 62-га армія отримувала через Волгу рівно стільки підкріплень, скільки потрібно було, щоб утримати місто, поки для «Урана» накопичувалися свіжі сили (трактування, не підтверджене основним джерелом).
  - EN: Stalingrad, autumn 1942: the 62nd Army received across the Volga just enough reinforcement to hold the city while fresh forces were massed for Uranus (an interpretation not confirmed by the main source).
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Stalingrad ; https://www.historyofwar.org/articles/battles_stalingrad_4_soviet_offensive.html
  - Почему сработало, RU: В Сталинграде подкрепления подавались в город понемногу, чтобы удержать его до контрнаступления.
  - Почему сработало, UK: У Сталінграді підкріплення подавали в місто потроху, щоб утримати його до контрнаступу.
  - Почему сработало, EN: At Stalingrad reinforcements were fed into the city a little at a time to hold it until the counteroffensive.

### P10.3 Восстанавливать резерв / Відновлювати резерв / Reconstitute the reserve

Фаза: turning; механика: all; детектор: нет; источник: `mcdp1-3` (Reconstitute the reserve).

**Формулировка**

- RU: После ввода резерва сразу назначается новый, хотя бы половина прежнего.
- UK: Після введення резерву одразу призначають новий, хоча б половину попереднього.
- EN: After committing the reserve a new one, at least half the old, is designated at once.

**Соблюдение**

- RU: Через минуту после ввода резерва на базах снова было не меньше половины прежнего.
- UK: Через хвилину після введення резерву на базах знову було не менше половини попереднього.
- EN: A minute after commitment the bases again held at least half of the previous reserve.

**Нарушение**

- RU: После ввода резерва базы остались пустыми до конца боя.
- UK: Після введення резерву бази лишилися порожніми до кінця бою.
- EN: After the reserve went in, the bases stayed empty to the end.

**Как переиграть противника**

- RU: Когда противник ввёл резерв, ударьте на другом направлении.
- UK: Коли противник ввів резерв, вдарте на іншому напрямку.
- EN: When the enemy commits his reserve, strike on another axis.

**Задание**

- RU: После ввода резерва дайте базам снова набрать 15–20 бойцов, прежде чем выводить следующую группу.
- UK: Після введення резерву дайте базам знову набрати 15–20 бійців, перш ніж виводити наступну групу.
- EN: After committing the reserve let the bases rebuild 15–20 troops before sending the next group.

**Исторические примеры**

- **cambrai1917** (классика, 1917)
  - RU: Камбре, 20 ноября 1917 г.: около 437 танков и 1003 орудия, стрелявшие без пристрелки, добились внезапности и вклинились в линию Гинденбурга до 8 км; развить успех было нечем, и после немецкого контрудара 30 ноября бо́льшая часть захваченного была оставлена к 7 декабря.
  - UK: Камбре, 20 листопада 1917 р.: близько 437 танків і 1003 гармати, що стріляли без пристрілки, досягли раптовості й вклинилися в лінію Гінденбурга до 8 км; розвинути успіх не було чим, і після німецького контрудару 30 листопада більшу частину захопленого було залишено до 7 грудня.
  - EN: Cambrai, 20 November 1917: about 437 tanks and 1,003 guns firing without prior registration achieved surprise and broke up to 8 km into the Hindenburg Line; exploitation faltered, and after the German counterattack of 30 November most gains were given up by 7 December.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Cambrai_(1917)
- **dobropillia2025** (2022–2026, 2025)
  - RU: Доброполье, август 2025 г.: малые российские пехотные группы просочились через слабо прикрытый участок и продвинулись на 10–15 км, но закрепить и развить успех не смогли; украинские резервы отрезали выступ и к концу октября почти очистили его.
  - UK: Добропілля, серпень 2025 р.: малі російські піхотні групи просочилися крізь слабо прикриту ділянку й просунулися на 10–15 км, але закріпити й розвинути успіх не змогли; українські резерви відрізали виступ і до кінця жовтня майже очистили його.
  - EN: Dobropillia, August 2025: small Russian infantry groups infiltrated a weakly held sector and pushed 10–15 km, but could not consolidate or exploit it; Ukrainian reserves cut off the salient and had almost cleared it by late October.
  - Источники: https://kyivindependent.com/analysis-clean-up-of-dobropillia-breakthrough-nears-final-phase-but-larger-concerns-remain

**Удачное отступление от правила:** проверенного примера пока нет.

## П11. Кульминация и темп / Кульмінація і темп / Culmination and tempo

- RU: Захлебнувшуюся атаку не подпитывают; момент, когда выдохся противник, используют для удара.
- UK: Атаку, що захлинулася, не підживлюють; момент, коли видихся противник, використовують для удару.
- EN: An attack that has culminated is not fed; the moment the enemy culminates is used to strike.
- Источник: `clausewitz`
- Примеры: michael1918, moscow1941, vuhledar2023

### P11.1 Не кормить захлебнувшуюся атаку / Не годувати атаку, що захлинулася / Do not feed a culminated attack

Фаза: opening; механика: all; детектор: да; источник: `jp5-0` (Culminating point).

**Формулировка**

- RU: Если атака отбита, новые группы на то же направление не посылают: закрепляются постами, меняют ось или копят силы.
- UK: Якщо атаку відбито, нові групи на той самий напрямок не посилають: закріплюються постами, змінюють вісь або накопичують сили.
- EN: If an attack is repelled, no new groups are sent down the same axis: consolidate with posts, change axis or build up.

**Соблюдение**

- RU: После отбитой атаки новых групп на это направление не посылали.
- UK: Після відбитої атаки нових груп на цей напрямок не посилали.
- EN: After the repelled attack no new groups were sent down that axis.

**Нарушение**

- RU: После отбитой атаки на то же направление ушли новые группы и тоже понесли потери.
- UK: Після відбитої атаки на той самий напрямок пішли нові групи й теж зазнали втрат.
- EN: After the repelled attack new groups went down the same axis and also took losses.

**Как переиграть противника**

- RU: Если противник продолжает атаковать там, где его уже отбили, держите там оборону и переносите силы на другое направление.
- UK: Якщо противник продовжує атакувати там, де його вже відбили, тримайте там оборону й переносьте сили на інший напрямок.
- EN: If the enemy keeps attacking where he was already repelled, hold there and shift forces to another axis.

**Задание**

- RU: Если атака отбита, следующие два приказа отдайте на другое направление или на пост для закрепления.
- UK: Якщо атаку відбито, наступні два накази віддайте на інший напрямок або на пост для закріплення.
- EN: If an attack is repelled, give your next two orders to another axis or to a post to consolidate.

**Исторические примеры**

- **michael1918** (классика, 1918)
  - RU: Операция «Михаэль», март–апрель 1918 г.: штурмовые группы просачиванием продвинулись до 65 км, но снабжение и тяжёлая артиллерия отстали на изрытом поле Соммы; наступление выдохлось перед Амьеном, не достигнув стратегических целей.
  - UK: Операція «Міхаель», березень–квітень 1918 р.: штурмові групи просочуванням просунулися до 65 км, але постачання й важка артилерія відстали на зритому полі Сомми; наступ видихся перед Ам’єном, не досягнувши стратегічних цілей.
  - EN: Operation Michael, March–April 1918: stormtroop infiltration gained up to 65 km, but supplies and heavy artillery could not keep up across the old Somme battlefield; the attack ran out of steam before Amiens without reaching its strategic objectives.
  - Источники: https://en.wikipedia.org/wiki/Operation_Michael
- **vuhledar2023** (2022–2026, 2023)
  - RU: Угледар, январь–февраль 2023 г.: российские морские пехотные бригады раз за разом атаковали бронеколоннами по открытой заминированной местности; мины, артиллерия и противотанковый огонь останавливали атаки, наступление захлебнулось, а 155-я бригада, по оценке Минобороны Великобритании, понесла крайне высокие потери.
  - UK: Вугледар, січень–лютий 2023 р.: російські бригади морської піхоти раз у раз атакували бронеколонами по відкритій замінованій місцевості; міни, артилерія та протитанковий вогонь зупиняли атаки, наступ захлинувся, а 155-та бригада, за оцінкою Міноборони Великої Британії, зазнала надзвичайно високих втрат.
  - EN: Vuhledar, January–February 2023: Russian naval infantry brigades repeatedly attacked with armoured columns across open, heavily mined ground; mines, artillery and anti-tank fire stopped the attacks, the offensive stalled and, according to the UK Ministry of Defence, the 155th Brigade apparently suffered extremely high casualties.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Vuhledar ; https://www.rferl.org/a/ukraine-russia-battle-vuhledar/32276547.html

**Удачное отступление от правила**

- **stalingradCity1942** (классика, 1942) — **НЕ ПОДТВЕРЖДЁН**: Interpretive: the “limited reinforcement as bait” framing is not stated by Wikipedia; kept for proofreading only.
  - RU: Сталинград, осень 1942 г.: 62-я армия получала через Волгу ровно столько подкреплений, сколько требовалось, чтобы удержать город, пока для «Урана» копились свежие силы (трактовка, не подтверждённая основным источником).
  - UK: Сталінград, осінь 1942 р.: 62-га армія отримувала через Волгу рівно стільки підкріплень, скільки потрібно було, щоб утримати місто, поки для «Урана» накопичувалися свіжі сили (трактування, не підтверджене основним джерелом).
  - EN: Stalingrad, autumn 1942: the 62nd Army received across the Volga just enough reinforcement to hold the city while fresh forces were massed for Uranus (an interpretation not confirmed by the main source).
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Stalingrad ; https://www.historyofwar.org/articles/battles_stalingrad_4_soviet_offensive.html
  - Почему сработало, RU: В Сталинграде оборону подпитывали, хотя она несла огромные потери, — ради выигрыша времени для «Урана».
  - Почему сработало, UK: У Сталінграді оборону підживлювали, хоча вона зазнавала величезних втрат, — заради виграшу часу для «Урана».
  - Почему сработало, EN: At Stalingrad the defence was fed despite huge losses — to win time for Uranus.

### P11.2 Ловить кульминацию противника / Ловити кульмінацію противника / Exploit the enemy’s culmination

Фаза: turning; механика: all; детектор: да; источник: `clausewitz` (Culminating point; counterstroke).

**Формулировка**

- RU: Когда атака противника отбита, у него есть окно слабости: туда вводят свои силы, пока он не восстановился.
- UK: Коли атаку противника відбито, у нього є вікно слабкості: туди вводять свої сили, поки він не відновився.
- EN: When the enemy attack is repelled he has a window of weakness: commit your forces into it before he recovers.

**Соблюдение**

- RU: После отбитой атаки противника свои группы в течение минуты пошли вперёд на этом направлении.
- UK: Після відбитої атаки противника свої групи протягом хвилини пішли вперед на цьому напрямку.
- EN: After the enemy attack was repelled your groups advanced on that axis within a minute.

**Нарушение**

- RU: Атака противника была отбита, но ответного продвижения не было.
- UK: Атаку противника було відбито, але відповідного просування не було.
- EN: The enemy attack was repelled but no counter-advance followed.

**Как переиграть противника**

- RU: После своей неудачной атаки сразу закрепитесь: противник ударит в ответ.
- UK: Після своєї невдалої атаки одразу закріпіться: противник ударить у відповідь.
- EN: After a failed attack of your own, consolidate at once: the enemy will strike back.

**Задание**

- RU: Как только атака противника отбита, введите на этом направлении готовый пакет из баз.
- UK: Щойно атаку противника відбито, введіть на цьому напрямку готовий пакет із баз.
- EN: As soon as the enemy attack is repelled, commit a ready package from the bases on that axis.

**Исторические примеры**

- **moscow1941** (классика, 1941)
  - RU: Москва, декабрь 1941 г.: когда немецкое наступление выдохлось на подступах к городу, Красная армия 5–6 декабря перешла в контрнаступление, используя накопленные с осени резервы, в том числе дивизии из Сибири и с Дальнего Востока.
  - UK: Москва, грудень 1941 р.: коли німецький наступ видихся на підступах до міста, Червона армія 5–6 грудня перейшла в контрнаступ, використавши накопичені з осені резерви, зокрема дивізії із Сибіру та Далекого Сходу.
  - EN: Moscow, December 1941: when the German offensive ran out of steam short of the city, the Red Army counterattacked on 5–6 December with reserves built up since the autumn, including divisions from Siberia and the Far East.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Moscow
- **kursk1943** (классика, 1943)
  - RU: Курск, 1943 г.: зная о готовящемся ударе, советские фронты с апреля по июль построили оборону в глубину — по три главные полосы и тыловые рубежи, около 500 тыс. противотанковых мин, противотанковые опорные пункты; выдержав удар, они перешли в контрнаступление («Кутузов» с 12 июля, «Полководец Румянцев» с 3 августа) с вводом резервов, включая Степной фронт.
  - UK: Курськ, 1943 р.: знаючи про підготовку удару, радянські фронти з квітня по липень збудували оборону в глибину — по три головні смуги й тилові рубежі, близько 500 тис. протитанкових мін, протитанкові опорні пункти; витримавши удар, вони перейшли в контрнаступ («Кутузов» з 12 липня, «Полководець Румянцев» з 3 серпня) із введенням резервів, зокрема Степового фронту.
  - EN: Kursk, 1943: forewarned of the attack, the Soviet fronts built a defence in depth from April to July — three main belts each plus rear lines, some 500,000 anti-tank mines and anti-tank strongpoints; having absorbed the blow they counterattacked (Kutuzov from 12 July, Polkovodets Rumyantsev from 3 August) with reserves including the Steppe Front.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Kursk
- **dobropillia2025** (2022–2026, 2025)
  - RU: Доброполье, август 2025 г.: малые российские пехотные группы просочились через слабо прикрытый участок и продвинулись на 10–15 км, но закрепить и развить успех не смогли; украинские резервы отрезали выступ и к концу октября почти очистили его.
  - UK: Добропілля, серпень 2025 р.: малі російські піхотні групи просочилися крізь слабо прикриту ділянку й просунулися на 10–15 км, але закріпити й розвинути успіх не змогли; українські резерви відрізали виступ і до кінця жовтня майже очистили його.
  - EN: Dobropillia, August 2025: small Russian infantry groups infiltrated a weakly held sector and pushed 10–15 km, but could not consolidate or exploit it; Ukrainian reserves cut off the salient and had almost cleared it by late October.
  - Источники: https://kyivindependent.com/analysis-clean-up-of-dobropillia-breakthrough-nears-final-phase-but-larger-concerns-remain

**Удачное отступление от правила:** проверенного примера пока нет.

### P11.3 Развивать успех, пока противник не опомнился / Розвивати успіх, поки противник не оговтався / Exploit before the enemy recovers

Фаза: turning; механика: all; детектор: нет; источник: `mcdp1-3` (Exploitation).

**Формулировка**

- RU: Удачный прорыв развивают сразу; пауза даёт противнику время закрыть брешь.
- UK: Вдалий прорив розвивають одразу; пауза дає противнику час закрити пролом.
- EN: A successful breakthrough is exploited at once; a pause gives the enemy time to close the gap.

**Соблюдение**

- RU: За прорывом в течение 20 с пошли новые группы.
- UK: За проривом протягом 20 с пішли нові групи.
- EN: New groups followed the breakthrough within 20 s.

**Нарушение**

- RU: После прорыва больше минуты не было новых приказов на этом направлении.
- UK: Після прориву понад хвилину не було нових наказів на цьому напрямку.
- EN: After the breakthrough there were no new orders on that axis for over a minute.

**Как переиграть противника**

- RU: Закрывайте брешь сразу, пока противник медлит.
- UK: Закривайте пролом одразу, поки противник зволікає.
- EN: Close the gap at once while the enemy hesitates.

**Задание**

- RU: Держите пакет на базе готовым именно для развития успеха.
- UK: Тримайте пакет на базі готовим саме для розвитку успіху.
- EN: Keep a package ready on the base specifically for exploitation.

**Исторические примеры**

- **anzio1944** (классика, 1944)
  - RU: Анцио, 22 января 1944 г.: высадка застала противника врасплох почти без сопротивления, но генерал Лукас занялся укреплением плацдарма вместо продвижения вглубь; немцы успели его блокировать почти на четыре месяца, до прорыва 23 мая.
  - UK: Анціо, 22 січня 1944 р.: висадка заскочила противника зненацька майже без опору, але генерал Лукас зайнявся укріпленням плацдарму замість просування вглиб; німці встигли його блокувати майже на чотири місяці, до прориву 23 травня.
  - EN: Anzio, 22 January 1944: the landing achieved complete surprise against almost no opposition, but Major General Lucas consolidated the beachhead instead of pushing inland; the Germans contained it for about four months, until the breakout of 23 May.
  - Источники: https://en.wikipedia.org/wiki/Operation_Shingle
- **kharkiv2022** (2022–2026, 2022)
  - RU: Харьковское контрнаступление, сентябрь 2022 г.: неделями открыто говорилось о готовящемся наступлении на юге, и Россия перебросила тысячи военных на Херсонщину; 6 сентября ВСУ ударили по ослабленному участку, взяли Балаклею, Купянск, Изюм и вышли к Осколу.
  - UK: Харківський контрнаступ, вересень 2022 р.: тижнями відкрито говорилося про підготовку наступу на півдні, і Росія перекинула тисячі військових на Херсонщину; 6 вересня ЗСУ вдарили по ослабленій ділянці, взяли Балаклію, Куп’янськ, Ізюм і вийшли до Осколу.
  - EN: Kharkiv counteroffensive, September 2022: for weeks a coming southern offensive was openly talked up and Russia moved thousands of troops to Kherson Oblast; on 6 September Ukraine struck the thinned sector, took Balakliia, Kupiansk and Izium and reached the Oskil.
  - Источники: https://en.wikipedia.org/wiki/2022_Kharkiv_counteroffensive
- **cambrai1917** (классика, 1917)
  - RU: Камбре, 20 ноября 1917 г.: около 437 танков и 1003 орудия, стрелявшие без пристрелки, добились внезапности и вклинились в линию Гинденбурга до 8 км; развить успех было нечем, и после немецкого контрудара 30 ноября бо́льшая часть захваченного была оставлена к 7 декабря.
  - UK: Камбре, 20 листопада 1917 р.: близько 437 танків і 1003 гармати, що стріляли без пристрілки, досягли раптовості й вклинилися в лінію Гінденбурга до 8 км; розвинути успіх не було чим, і після німецького контрудару 30 листопада більшу частину захопленого було залишено до 7 грудня.
  - EN: Cambrai, 20 November 1917: about 437 tanks and 1,003 guns firing without prior registration achieved surprise and broke up to 8 km into the Hindenburg Line; exploitation faltered, and after the German counterattack of 30 November most gains were given up by 7 December.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Cambrai_(1917)

**Удачное отступление от правила:** проверенного примера пока нет.

## П12. Обман и маскировка / Обман і маскування / Deception and concealment

- RU: Противник должен видеть не то, что есть: малые группы скрыты, а мнимая угроза настолько реальна, что на неё нельзя не ответить.
- UK: Противник має бачити не те, що є: малі групи приховані, а уявна загроза настільки реальна, що на неї не можна не відповісти.
- EN: The enemy must see something other than what is there: small groups stay hidden and a feint is real enough that it must be answered.
- Источник: `suntzu`
- Примеры: fortitude1944, bagration1944, kharkiv2022

### P12.1 Малые группы — скрытно / Малі групи — приховано / Small groups stay hidden

Фаза: start; механика: all; детектор: да; источник: `suntzu` (Concealment).

**Формулировка**

- RU: В режимах с маскирующими клетками группа до 7 бойцов на такой клетке невидима, пока не выстрелит или не столкнётся с противником; охранение и наблюдатели ставятся скрытно.
- UK: У режимах з маскувальними клітинками група до 7 бійців на такій клітинці невидима, поки не вистрілить або не зіткнеться з противником; охорону й спостерігачів ставлять приховано.
- EN: Where masking cells exist, a group of up to 7 troops on such a cell is invisible until it fires or clashes; screens and observers are placed hidden.

**Соблюдение**

- RU: Малые передовые посты стояли в скрытом режиме.
- UK: Малі передові пости стояли в прихованому режимі.
- EN: Small forward posts were in hidden mode.

**Нарушение**

- RU: Малые передовые посты стояли открыто и были обнаружены.
- UK: Малі передові пости стояли відкрито й були виявлені.
- EN: Small forward posts stood in the open and were detected.

**Как переиграть противника**

- RU: Открытые посты противника обходите или бейте орудием — они видны.
- UK: Відкриті пости противника обходьте або бийте гарматою — їх видно.
- EN: Bypass or shell the enemy’s open posts — they can be seen.

**Задание**

- RU: Ставьте наблюдателей до 7 бойцов на маскирующих клетках в скрытом режиме.
- UK: Ставте спостерігачів до 7 бійців на маскувальних клітинках у прихованому режимі.
- EN: Place observers of up to 7 troops on masking cells in hidden mode.

**Исторические примеры**

- **alamein1942** (классика, 1942)
  - RU: Эль-Аламейн, октябрь 1942 г.: в операции «Бертрам» около 500 макетов танков, ложный водопровод и маскировка танков под грузовики убедили противника, что главный удар будет на юге и на два дня позже.
  - UK: Ель-Аламейн, жовтень 1942 р.: в операції «Бертрам» близько 500 макетів танків, фальшивий водогін і маскування танків під вантажівки переконали противника, що головний удар буде на півдні й на два дні пізніше.
  - EN: El Alamein, October 1942: Operation Bertram used about 500 dummy tanks, a dummy water pipeline and canopies that made tanks look like lorries to make the Axis expect the main attack in the south and two days later.
  - Источники: https://en.wikipedia.org/wiki/Operation_Bertram
- **icds2025** (2022–2026, 2025)
  - RU: Укрепления эпохи дронов, 2025 г. (Центр безопасности им. Сагайдачного, издание ICDS): вместо опорных пунктов на 30–100 человек предлагается сеть малых скрытых позиций по 3–8 бойцов и рубежи в 400–600 м один от другого.
  - UK: Укріплення доби дронів, 2025 р. (Центр безпеки ім. Сагайдачного, видання ICDS): замість опорних пунктів на 30–100 осіб пропонується мережа малих прихованих позицій по 3–8 бійців і рубежі за 400–600 м один від одного.
  - EN: Fortification for drone warfare, 2025 (Sahaidachnyi Security Center, published by ICDS): instead of strongpoints for 30–100 people, a network of small concealed positions for three to eight soldiers, with defensive lines 400–600 m apart.
  - Источники: https://icds.ee/en/russias-war-in-ukraine-fortification-for-drone-warfare/

**Удачное отступление от правила:** проверенного примера пока нет.

### P12.2 Отвлечение, на которое нельзя не ответить / Відволікання, на яке не можна не відповісти / A feint that must be answered

Фаза: turning; механика: all; детектор: нет; источник: `suntzu` (All warfare is based on deception).

**Формулировка**

- RU: Отвлекающий удар должен быть настоящим по силе и огню, иначе противник его проигнорирует.
- UK: Відволікальний удар має бути справжнім за силою й вогнем, інакше противник його проігнорує.
- EN: A feint must be real in strength and fire, otherwise the enemy will ignore it.

**Соблюдение**

- RU: Отвлекающий удар стянул резерв противника до начала главного.
- UK: Відволікальний удар стягнув резерв противника до початку головного.
- EN: The feint drew the enemy reserve before the main blow began.

**Нарушение**

- RU: Отвлекающий удар был слабым, и противник не ответил на него.
- UK: Відволікальний удар був слабким, і противник на нього не відповів.
- EN: The feint was weak and the enemy did not respond.

**Как переиграть противника**

- RU: Отвечайте на угрозу малыми силами, пока не увидите второго признака.
- UK: Відповідайте на загрозу малими силами, поки не побачите другої ознаки.
- EN: Answer a threat with small forces until a second sign appears.

**Задание**

- RU: Начните отвлекающий удар на одном фланге за 20–30 с до главного на другом.
- UK: Почніть відволікальний удар на одному фланзі за 20–30 с до головного на іншому.
- EN: Start the feint on one flank 20–30 s before the main blow on the other.

**Исторические примеры**

- **fortitude1944** (классика, 1944)
  - RU: Операция «Фортитьюд», 1944 г.: вымышленная 1-я группа армий США «под командованием Паттона» убеждала немцев, что главная высадка будет в Па-де-Кале; вера во вторую высадку держалась неделями после дня «Д», удерживая 15-ю армию вдали от Нормандии.
  - UK: Операція «Фортітьюд», 1944 р.: вигадана 1-ша група армій США «під командуванням Паттона» переконувала німців, що головна висадка буде в Па-де-Кале; віра в другу висадку трималася тижнями після дня «Д», утримуючи 15-ту армію далеко від Нормандії.
  - EN: Operation Fortitude, 1944: the fictitious First US Army Group “under Patton” persuaded the Germans that the main landing would come in the Pas-de-Calais; belief in a second landing lasted for weeks after D-Day, keeping the Fifteenth Army away from Normandy.
  - Источники: https://en.wikipedia.org/wiki/Operation_Fortitude ; https://www.english-heritage.org.uk/visit/places/dover-castle/history-and-stories/d-day-deception/
- **austerlitz1805** (классика, 1805)
  - RU: Аустерлиц, 2 декабря 1805 г.: Наполеон намеренно ослабил правый фланг и оставил союзникам Праценские высоты, чтобы втянуть их в атаку на свой правый фланг; затем корпус Сульта ударом в центр взял высоты и рассёк союзную армию.
  - UK: Аустерліц, 2 грудня 1805 р.: Наполеон навмисно послабив правий фланг і залишив союзникам Праценські висоти, щоб втягнути їх в атаку на свій правий фланг; потім корпус Сульта ударом у центр узяв висоти й розсік союзну армію.
  - EN: Austerlitz, 2 December 1805: Napoleon deliberately weakened his right flank and left the Pratzen Heights to the Allies to draw them into attacking it; Soult’s corps then struck the centre, took the heights and split the Allied army.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Austerlitz
- **kharkiv2022** (2022–2026, 2022)
  - RU: Харьковское контрнаступление, сентябрь 2022 г.: неделями открыто говорилось о готовящемся наступлении на юге, и Россия перебросила тысячи военных на Херсонщину; 6 сентября ВСУ ударили по ослабленному участку, взяли Балаклею, Купянск, Изюм и вышли к Осколу.
  - UK: Харківський контрнаступ, вересень 2022 р.: тижнями відкрито говорилося про підготовку наступу на півдні, і Росія перекинула тисячі військових на Херсонщину; 6 вересня ЗСУ вдарили по ослабленій ділянці, взяли Балаклію, Куп’янськ, Ізюм і вийшли до Осколу.
  - EN: Kharkiv counteroffensive, September 2022: for weeks a coming southern offensive was openly talked up and Russia moved thousands of troops to Kherson Oblast; on 6 September Ukraine struck the thinned sector, took Balakliia, Kupiansk and Izium and reached the Oskil.
  - Источники: https://en.wikipedia.org/wiki/2022_Kharkiv_counteroffensive

**Удачное отступление от правила:** проверенного примера пока нет.

### P12.3 Не реагировать на одиночный признак / Не реагувати на поодиноку ознаку / Do not react to a single sign

Фаза: turning; механика: all; детектор: нет; источник: `fm3-90` (Counter-deception; reserve triggers).

**Формулировка**

- RU: Резерв двигают по двум независимым признакам угрозы, кроме угрозы своему орудию.
- UK: Резерв рухають за двома незалежними ознаками загрози, крім загрози своїй гарматі.
- EN: Move the reserve on two independent signs of threat, except a threat to your own gun.

**Соблюдение**

- RU: Резерв ушёл на направление, где угрозу подтвердили два признака.
- UK: Резерв пішов на напрямок, де загрозу підтвердили дві ознаки.
- EN: The reserve went to an axis where two signs confirmed the threat.

**Нарушение**

- RU: Резерв ушёл за малой группой противника, а главный удар пришёл в другом месте.
- UK: Резерв пішов за малою групою противника, а головний удар прийшов в іншому місці.
- EN: The reserve chased a small enemy group and the main blow came elsewhere.

**Как переиграть противника**

- RU: Покажите противнику угрозу на одном фланге и бейте на другом.
- UK: Покажіть противнику загрозу на одному фланзі й бийте на іншому.
- EN: Show the enemy a threat on one flank and strike on the other.

**Задание**

- RU: Прежде чем двигать резерв, дождитесь второго признака угрозы — контакта или потерь.
- UK: Перш ніж рухати резерв, дочекайтеся другої ознаки загрози — контакту чи втрат.
- EN: Before moving the reserve, wait for a second sign of threat — contact or losses.

**Исторические примеры**

- **fortitude1944** (классика, 1944)
  - RU: Операция «Фортитьюд», 1944 г.: вымышленная 1-я группа армий США «под командованием Паттона» убеждала немцев, что главная высадка будет в Па-де-Кале; вера во вторую высадку держалась неделями после дня «Д», удерживая 15-ю армию вдали от Нормандии.
  - UK: Операція «Фортітьюд», 1944 р.: вигадана 1-ша група армій США «під командуванням Паттона» переконувала німців, що головна висадка буде в Па-де-Кале; віра в другу висадку трималася тижнями після дня «Д», утримуючи 15-ту армію далеко від Нормандії.
  - EN: Operation Fortitude, 1944: the fictitious First US Army Group “under Patton” persuaded the Germans that the main landing would come in the Pas-de-Calais; belief in a second landing lasted for weeks after D-Day, keeping the Fifteenth Army away from Normandy.
  - Источники: https://en.wikipedia.org/wiki/Operation_Fortitude ; https://www.english-heritage.org.uk/visit/places/dover-castle/history-and-stories/d-day-deception/
- **bagration1944** (классика, 1944)
  - RU: Операция «Багратион», июнь 1944 г.: советская маскировка укрепила немецкое командование в ожидании главного летнего удара на юге, по группе армий «Северная Украина»; удар 22 июня пришёлся по группе армий «Центр» в Белоруссии, и 28 её дивизий были уничтожены.
  - UK: Операція «Багратіон», червень 1944 р.: радянське маскування утвердило німецьке командування в очікуванні головного літнього удару на півдні, по групі армій «Північна Україна»; удар 22 червня припав на групу армій «Центр» у Білорусі, і 28 її дивізій було знищено.
  - EN: Operation Bagration, June 1944: Soviet deception reinforced the German expectation that the main summer blow would fall on Army Group North Ukraine; instead the attack of 22 June hit Army Group Centre in Belorussia and destroyed 28 of its divisions.
  - Источники: https://en.wikipedia.org/wiki/Operation_Bagration
- **kharkiv2022** (2022–2026, 2022)
  - RU: Харьковское контрнаступление, сентябрь 2022 г.: неделями открыто говорилось о готовящемся наступлении на юге, и Россия перебросила тысячи военных на Херсонщину; 6 сентября ВСУ ударили по ослабленному участку, взяли Балаклею, Купянск, Изюм и вышли к Осколу.
  - UK: Харківський контрнаступ, вересень 2022 р.: тижнями відкрито говорилося про підготовку наступу на півдні, і Росія перекинула тисячі військових на Херсонщину; 6 вересня ЗСУ вдарили по ослабленій ділянці, взяли Балаклію, Куп’янськ, Ізюм і вийшли до Осколу.
  - EN: Kharkiv counteroffensive, September 2022: for weeks a coming southern offensive was openly talked up and Russia moved thousands of troops to Kherson Oblast; on 6 September Ukraine struck the thinned sector, took Balakliia, Kupiansk and Izium and reached the Oskil.
  - Источники: https://en.wikipedia.org/wiki/2022_Kharkiv_counteroffensive

**Удачное отступление от правила:** проверенного примера пока нет.

## П13. Управление и связь / Управління та зв’язок / Command and communications

- RU: Замысел задаётся заранее и понятен исполнителям; приказы не дёргают, а связь защищают, потому что её потеря или перехват стоят дорого.
- UK: Задум задається заздалегідь і зрозумілий виконавцям; накази не смикають, а зв’язок захищають, бо його втрата чи перехоплення коштують дорого.
- EN: Intent is set in advance and understood by subordinates; orders are not jerked around, and communications are protected because losing them or having them intercepted is costly.
- Источник: `adp6-0`
- Примеры: trafalgar1805, tannenberg1914, commsLeaks2022

### P13.1 Не тратить приказы впустую / Не витрачати накази марно / Do not waste orders

Фаза: turning; механика: all; детектор: да; источник: `adp6-0` (Commander’s intent).

**Формулировка**

- RU: Приказ, отклонённый правилами (контакт, недоступная клетка, частичный отход уже был), — потерянное время; замысел задают заранее, а не перебором приказов.
- UK: Наказ, відхилений правилами (контакт, недоступна клітинка, частковий відхід уже був), — втрачений час; задум задають заздалегідь, а не перебиранням наказів.
- EN: An order rejected by the rules (in contact, unreachable cell, partial withdrawal already used) is lost time; intent is set in advance, not by trial and error.

**Соблюдение**

- RU: Отклонённых приказов почти не было.
- UK: Відхилених наказів майже не було.
- EN: Almost no orders were rejected.

**Нарушение**

- RU: Три и больше приказов в фазе были отклонены правилами.
- UK: Три й більше наказів у фазі було відхилено правилами.
- EN: Three or more orders in a phase were rejected by the rules.

**Как переиграть противника**

- RU: Связывайте группы противника контактом — их приказы на отход будут отклоняться.
- UK: Зв’язуйте групи противника контактом — їхні накази на відхід відхилятимуться.
- EN: Tie enemy groups up in contact — their withdrawal orders will be rejected.

**Задание**

- RU: Перед приказом группе в контакте проверьте, может ли она отойти: частичный отход разрешён один раз.
- UK: Перед наказом групі в контакті перевірте, чи може вона відійти: частковий відхід дозволено один раз.
- EN: Before ordering a group in contact, check whether it may withdraw: a partial withdrawal is allowed once.

**Исторические примеры**

- **trafalgar1805** (классика, 1805)
  - RU: Трафальгар, 1805 г.: в меморандуме от 9 октября Нельсон заранее изложил капитанам свой замысел и добавил: если сигналы не видны, капитан не ошибётся, поставив свой корабль борт о борт с вражеским.
  - UK: Трафальгар, 1805 р.: у меморандумі від 9 жовтня Нельсон заздалегідь виклав капітанам свій задум і додав: якщо сигнали не видно, капітан не помилиться, поставивши свій корабель борт до борту з ворожим.
  - EN: Trafalgar, 1805: in his memorandum of 9 October Nelson set out his intent to his captains in advance and added that if signals could not be seen, no captain could do very wrong by placing his ship alongside an enemy.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Trafalgar ; https://www.rmg.co.uk/collections/archive/rmgc-object-514427
- **dobropillia2025** (2022–2026, 2025)
  - RU: Доброполье, август 2025 г.: малые российские пехотные группы просочились через слабо прикрытый участок и продвинулись на 10–15 км, но закрепить и развить успех не смогли; украинские резервы отрезали выступ и к концу октября почти очистили его.
  - UK: Добропілля, серпень 2025 р.: малі російські піхотні групи просочилися крізь слабо прикриту ділянку й просунулися на 10–15 км, але закріпити й розвинути успіх не змогли; українські резерви відрізали виступ і до кінця жовтня майже очистили його.
  - EN: Dobropillia, August 2025: small Russian infantry groups infiltrated a weakly held sector and pushed 10–15 km, but could not consolidate or exploit it; Ukrainian reserves cut off the salient and had almost cleared it by late October.
  - Источники: https://kyivindependent.com/analysis-clean-up-of-dobropillia-breakthrough-nears-final-phase-but-larger-concerns-remain

**Удачное отступление от правила**

- **copenhagen1801** (классика, 1801)
  - RU: Копенгаген, 2 апреля 1801 г.: Паркер поднял сигнал, разрешавший прекратить бой; Нельсон, по преданию приложив подзорную трубу к слепому глазу, не стал его репетовать и продолжил бой, закончившийся британским успехом и перемирием.
  - UK: Копенгаген, 2 квітня 1801 р.: Паркер підняв сигнал, що дозволяв припинити бій; Нельсон, за переказом приклавши підзорну трубу до сліпого ока, не став його репетувати й продовжив бій, що завершився британським успіхом і перемир’ям.
  - EN: Copenhagen, 2 April 1801: Parker hoisted a signal permitting Nelson to break off; Nelson, reportedly putting his telescope to his blind eye, did not repeat it and fought on to a British success and an armistice.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Copenhagen_(1801)
  - Почему сработало, RU: Нельсон под Копенгагеном не исполнил сигнал командующего и выиграл бой, потому что видел обстановку лучше.
  - Почему сработало, UK: Нельсон під Копенгагеном не виконав сигнал командувача й виграв бій, бо бачив обстановку краще.
  - Почему сработало, EN: At Copenhagen Nelson did not obey his commander’s signal and won because he saw the situation better.

### P13.2 Держать посты на связи / Тримати пости на зв’язку / Keep posts connected

Фаза: turning; механика: comms; детектор: да; источник: `adp6-0` (Communications).

**Формулировка**

- RU: В режиме связи пост без цепочки до базы докладывает с опозданием, а приказы ему исполняются с задержкой; посты в бою держат в цепочке связи.
- UK: У режимі зв’язку пост без ланцюжка до бази доповідає із запізненням, а накази йому виконуються із затримкою; пости в бою тримають у ланцюжку зв’язку.
- EN: In communications mode a post without a chain to the base reports late and its orders are executed with a delay; keep fighting posts in the chain.

**Соблюдение**

- RU: Посты в бою оставались на связи.
- UK: Пости в бою лишалися на зв’язку.
- EN: Fighting posts stayed connected.

**Нарушение**

- RU: Два и больше поста вели бой без связи.
- UK: Два й більше пости вели бій без зв’язку.
- EN: Two or more posts fought without communications.

**Как переиграть противника**

- RU: Рвите цепочку связи противника, занимая промежуточные клетки между его постами и базами.
- UK: Рвіть ланцюжок зв’язку противника, займаючи проміжні клітинки між його постами й базами.
- EN: Break the enemy chain by taking the cells between his posts and bases.

**Задание**

- RU: Ставьте промежуточный пост так, чтобы передовые посты не выпадали из цепочки до базы.
- UK: Ставте проміжний пост так, щоб передові пости не випадали з ланцюжка до бази.
- EN: Place a relay post so forward posts stay in the chain to the base.

**Исторические примеры**

- **tannenberg1914** (классика, 1914)
  - RU: Танненберг, август 1914 г.: русская 2-я армия передавала приказы по радио незашифрованными; перехваты вместе с захваченной картой помогли немцам сосредоточиться против армии Самсонова и окружить её к 29 августа.
  - UK: Танненберг, серпень 1914 р.: російська 2-га армія передавала накази радіо незашифрованими; перехоплення разом із захопленою мапою допомогли німцям зосередитися проти армії Самсонова й оточити її до 29 серпня.
  - EN: Tannenberg, August 1914: the Russian Second Army sent its orders by radio unencrypted; the intercepts, together with a captured map, helped the Germans concentrate against Samsonov’s army and encircle it by 29 August.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Tannenberg
- **commsLeaks2022** (2022–2026, 2022)
  - RU: Связь, 2022 г.: из-за нехватки защищённых радиостанций многие российские военные пользовались открытыми рациями и обычными телефонами; украинская сторона перехватывала и пеленговала эти переговоры, и, по словам американских официальных лиц (NYT), это как минимум однажды привело к удару, убившему генерала.
  - UK: Зв’язок, 2022 р.: через брак захищених радіостанцій багато російських військових користувалися відкритими радіостанціями й звичайними телефонами; українська сторона перехоплювала й пеленгувала ці розмови, і, за словами американських посадовців (NYT), це щонайменше раз призвело до удару, що вбив генерала.
  - EN: Communications, 2022: short of secure radios, many Russian troops used open radios and ordinary phones; Ukraine intercepted and located these calls and, according to US officials quoted by the NYT, at least once this led to a strike that killed a general.
  - Источники: https://www.rferl.org/amp/communication-lapses-russia-invasion-failures/31761259.html

**Удачное отступление от правила**

- **copenhagen1801** (классика, 1801)
  - RU: Копенгаген, 2 апреля 1801 г.: Паркер поднял сигнал, разрешавший прекратить бой; Нельсон, по преданию приложив подзорную трубу к слепому глазу, не стал его репетовать и продолжил бой, закончившийся британским успехом и перемирием.
  - UK: Копенгаген, 2 квітня 1801 р.: Паркер підняв сигнал, що дозволяв припинити бій; Нельсон, за переказом приклавши підзорну трубу до сліпого ока, не став його репетувати й продовжив бій, що завершився британським успіхом і перемир’ям.
  - EN: Copenhagen, 2 April 1801: Parker hoisted a signal permitting Nelson to break off; Nelson, reportedly putting his telescope to his blind eye, did not repeat it and fought on to a British success and an armistice.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Copenhagen_(1801)
  - Почему сработало, RU: Нельсон действовал без связи с командующим по ясному собственному замыслу — и выиграл.
  - Почему сработало, UK: Нельсон діяв без зв’язку з командувачем за ясним власним задумом — і виграв.
  - Почему сработало, EN: Nelson acted without contact with his commander on a clear intent of his own — and won.

### P13.3 Под РЭБ не полагаться на связь через зону / Під РЕБ не покладатися на зв’язок через зону / Do not rely on links through a jamming zone

Фаза: turning; механика: comms; детектор: нет; источник: `rusi-2025` (Electronic warfare).

**Формулировка**

- RU: В режиме РЭБ укреплённый выше второй ступени пост противника глушит связь через свою зону и снижает обзор; цепочку строят в обход.
- UK: У режимі РЕБ укріплений вище другої ступені пост противника глушить зв’язок через свою зону й знижує огляд; ланцюжок будують в обхід.
- EN: In EW mode an enemy post fortified beyond the second stage jams links through its zone and reduces sight; build the chain around it.

**Соблюдение**

- RU: Цепочка связи шла в обход зоны подавления.
- UK: Ланцюжок зв’язку йшов в обхід зони придушення.
- EN: The chain bypassed the jamming zone.

**Нарушение**

- RU: Посты потеряли связь, проходя через зону подавления.
- UK: Пости втратили зв’язок, проходячи крізь зону придушення.
- EN: Posts lost communications passing through the jamming zone.

**Как переиграть противника**

- RU: Ставьте глушащий пост на узле, через который проходит связь противника.
- UK: Ставте глушний пост на вузлі, крізь який проходить зв’язок противника.
- EN: Put a jamming post on the node the enemy chain passes through.

**Задание**

- RU: Обнаружив зону подавления, выбейте глушащий пост огнём орудия или постройте цепочку в обход.
- UK: Виявивши зону придушення, виб’йте глушний пост вогнем гармати або побудуйте ланцюжок в обхід.
- EN: Once you find a jamming zone, knock out the jamming post with your gun or build the chain around it.

**Исторические примеры**

- **excalibur2024** (2022–2026, 2024)
  - RU: Радиоэлектронная борьба, 2023–2024 гг.: по закрытым украинским оценкам, на которые ссылалась Washington Post в мае 2024 г., доля попаданий снарядов Excalibur с GPS-наведением упала с более чем 50% в начале 2023 г. до менее 10% за несколько месяцев из-за российского подавления GPS.
  - UK: Радіоелектронна боротьба, 2023–2024 рр.: за закритими українськими оцінками, на які посилалася Washington Post у травні 2024 р., частка влучань снарядів Excalibur з GPS-наведенням упала з понад 50% на початку 2023 р. до менш ніж 10% за кілька місяців через російське придушення GPS.
  - EN: Electronic warfare, 2023–2024: according to confidential Ukrainian assessments reported by the Washington Post in May 2024, the share of GPS-guided Excalibur shells hitting their targets fell from over 50% in early 2023 to under 10% within months because of Russian GPS jamming.
  - Источники: https://en.wikipedia.org/wiki/M982_Excalibur ; https://www.stripes.com/theaters/europe/2024-05-24/russian-jamming-high-tech-weapons-ukraine-13964032.html
- **tannenberg1914** (классика, 1914)
  - RU: Танненберг, август 1914 г.: русская 2-я армия передавала приказы по радио незашифрованными; перехваты вместе с захваченной картой помогли немцам сосредоточиться против армии Самсонова и окружить её к 29 августа.
  - UK: Танненберг, серпень 1914 р.: російська 2-га армія передавала накази радіо незашифрованими; перехоплення разом із захопленою мапою допомогли німцям зосередитися проти армії Самсонова й оточити її до 29 серпня.
  - EN: Tannenberg, August 1914: the Russian Second Army sent its orders by radio unencrypted; the intercepts, together with a captured map, helped the Germans concentrate against Samsonov’s army and encircle it by 29 August.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Tannenberg

**Удачное отступление от правила:** проверенного примера пока нет.

## П14. Безопасность орудия / Безпека гармати / Security of the gun

- RU: Орудие прикрывают на подступах, а не на его клетке, и уводят с позиции, которую противник мог засечь.
- UK: Гармату прикривають на підступах, а не на її клітинці, і виводять з позиції, яку противник міг засікти.
- EN: The gun is guarded on its approaches rather than on its own cell, and moved off any position the enemy may have located.
- Источник: `fm3-90`
- Примеры: midway1942, himars2022, kherson2022

### P14.1 Охрана на подступах к орудию / Охорона на підступах до гармати / Guard the approaches to the gun

Фаза: finale; механика: all; детектор: да; источник: `fm3-90` (Rear security).

**Формулировка**

- RU: Охрана орудия почти не наносит урона (0,5 ед./с), остановить рейд может только пост, в который упрётся колонна; поэтому посты ставят в 1–2 клетках от орудия на подступах.
- UK: Охорона гармати майже не завдає урону (0,5 од./с), зупинити рейд може лише пост, у який упреться колона; тому пости ставлять за 1–2 клітинки від гармати на підступах.
- EN: The gun guard deals almost no damage (0.5 units/s); only a post the column runs into can stop a raid, so posts stand 1–2 cells from the gun on its approaches.

**Соблюдение**

- RU: Когда противник подошёл к орудию, на подступе стоял свой пост.
- UK: Коли противник підійшов до гармати, на підступі стояв свій пост.
- EN: When the enemy approached the gun, an own post stood on the approach.

**Нарушение**

- RU: Видимая группа противника подошла к орудию, а прикрытия на подступах не было.
- UK: Видима група противника підійшла до гармати, а прикриття на підступах не було.
- EN: A visible enemy group approached the gun with no cover on the approaches.

**Как переиграть противника**

- RU: Ищите орудие без постов на подступах: его берёт даже малая группа.
- UK: Шукайте гармату без постів на підступах: її бере навіть мала група.
- EN: Look for a gun with no posts on its approaches: even a small group can take it.

**Задание**

- RU: Поставьте 2 малых поста в 1–2 клетках от своего орудия на направлениях к противнику.
- UK: Поставте 2 малі пости за 1–2 клітинки від своєї гармати на напрямках до противника.
- EN: Place 2 small posts 1–2 cells from your gun on the sides facing the enemy.

**Исторические примеры**

- **midway1942** (классика, 1942)
  - RU: Мидуэй, июнь 1942 г.: американцы первыми обнаружили японское авианосное соединение и нанесли удар раньше, чем японцы нашли американские авианосцы; все четыре японских ударных авианосца были потоплены ценой «Йорктауна».
  - UK: Мідвей, червень 1942 р.: американці першими виявили японське авіаносне з’єднання й ударили раніше, ніж японці знайшли американські авіаносці; усі чотири японські ударні авіаносці було потоплено ціною «Йорктауна».
  - EN: Midway, June 1942: US forces located the Japanese carrier force first and struck before the Japanese had found the US carriers; all four Japanese fleet carriers were sunk for the loss of USS Yorktown.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Midway
- **kherson2022** (2022–2026, 2022)
  - RU: Херсон, 2022 г.: удары HIMARS по Антоновскому и Дарьевскому мостам, переправе у Каховской ГЭС, складам боеприпасов и пунктам управления к осени почти отрезали российские войска на правом берегу Днепра от снабжения; 9 ноября Россия объявила об отходе, 11 ноября ВСУ вошли в город.
  - UK: Херсон, 2022 р.: удари HIMARS по Антонівському й Дар’ївському мостах, переправі біля Каховської ГЕС, складах боєприпасів і пунктах управління до осені майже відрізали російські війська на правому березі Дніпра від постачання; 9 листопада Росія оголосила про відхід, 11 листопада ЗСУ увійшли в місто.
  - EN: Kherson, 2022: HIMARS strikes on the Antonivskyi and Daryivka bridges, the Kakhovka dam crossing, ammunition depots and command posts had by autumn largely cut Russian forces on the right bank of the Dnipro off from supply; Russia announced its withdrawal on 9 November and Ukrainian troops entered the city on 11 November.
  - Источники: https://en.wikipedia.org/wiki/2022_Kherson_counteroffensive

**Удачное отступление от правила**

- **friedland1807** (классика, 1807)
  - RU: Фридланд, 14 июня 1807 г.: генерал Сенармон выдвинул массу орудий на дистанцию картечного огня к русской линии; их огонь за считаные минуты сломил оборону и стал решающим для победы французов.
  - UK: Фрідланд, 14 червня 1807 р.: генерал Сенармон висунув масу гармат на дистанцію картечного вогню до російської лінії; їхній вогонь за лічені хвилини зламав оборону й став вирішальним для перемоги французів.
  - EN: Friedland, 14 June 1807: General Sénarmont pushed a mass of guns forward to canister range of the Russian line; their fire broke the defence within minutes and was decisive for the French victory.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Friedland
  - Почему сработало, RU: Под Фридландом Сенармон вывел орудия вперёд без пехотного прикрытия, и их огонь решил бой.
  - Почему сработало, UK: Під Фрідландом Сенармон вивів гармати вперед без піхотного прикриття, і їхній вогонь вирішив бій.
  - Почему сработало, EN: At Friedland Sénarmont took his guns forward without infantry cover and their fire decided the battle.

### P14.2 Сменить позицию после обстрела / Змінити позицію після обстрілу / Relocate after being bracketed

Фаза: turning; механика: all; детектор: да; источник: `rusi-2025` (Gun survivability).

**Формулировка**

- RU: Если снаряды противника легли рядом с орудием, его засекли: орудие уводят, пока не пришло прямое попадание.
- UK: Якщо снаряди противника лягли поруч із гарматою, її засікли: гармату відводять, поки не прийшло пряме влучання.
- EN: If enemy shells land next to your gun it has been located: move it before a direct hit arrives.

**Соблюдение**

- RU: После разрыва рядом орудие сменило позицию в течение 12 с.
- UK: Після розриву поруч гармата змінила позицію протягом 12 с.
- EN: After a near miss the gun moved within 12 s.

**Нарушение**

- RU: Орудие осталось на месте после разрывов рядом.
- UK: Гармата лишилася на місці після розривів поруч.
- EN: The gun stayed put after near misses.

**Как переиграть противника**

- RU: Пристрелявшись по орудию противника, стреляйте снова сразу после перезарядки.
- UK: Пристрілявшись по гарматі противника, стріляйте знову одразу після перезаряджання.
- EN: Once you have bracketed the enemy gun, fire again right after reloading.

**Задание**

- RU: После первого разрыва рядом с орудием переместите его на 2–3 клетки вдоль тыла.
- UK: Після першого розриву поруч із гарматою перемістіть її на 2–3 клітинки вздовж тилу.
- EN: After the first near miss move your gun 2–3 cells along the rear.

**Исторические примеры**

- **himars2022** (2022–2026, 2022)
  - RU: HIMARS в Украине, 2022 г.: установка может выстрелить и за минуты сменить позицию, а украинская сторона прикрывала пусковые ложными целями; до конца 2022 г. американские официальные лица говорили, что ни одна установка не уничтожена, первая подтверждённая потеря — март 2024 г.
  - UK: HIMARS в Україні, 2022 р.: установка може вистрілити й за хвилини змінити позицію, а українська сторона прикривала пускові хибними цілями; до кінця 2022 р. американські посадовці казали, що жодної установки не знищено, перша підтверджена втрата — березень 2024 р.
  - EN: HIMARS in Ukraine, 2022: the launcher can fire and relocate within minutes, and Ukraine also protected launchers with decoys; through late 2022 US officials stated that none had been destroyed, and the first confirmed loss came in March 2024.
  - Источники: https://en.wikipedia.org/wiki/M142_HIMARS ; https://taskandpurpose.com/news/himars-ukraine-russia-undefeated/

**Удачное отступление от правила**

- **friedland1807** (классика, 1807)
  - RU: Фридланд, 14 июня 1807 г.: генерал Сенармон выдвинул массу орудий на дистанцию картечного огня к русской линии; их огонь за считаные минуты сломил оборону и стал решающим для победы французов.
  - UK: Фрідланд, 14 червня 1807 р.: генерал Сенармон висунув масу гармат на дистанцію картечного вогню до російської лінії; їхній вогонь за лічені хвилини зламав оборону й став вирішальним для перемоги французів.
  - EN: Friedland, 14 June 1807: General Sénarmont pushed a mass of guns forward to canister range of the Russian line; their fire broke the defence within minutes and was decisive for the French victory.
  - Источники: https://en.wikipedia.org/wiki/Battle_of_Friedland
  - Почему сработало, RU: Орудия Сенармона не меняли позицию, а сближались с противником, потому что его артиллерия не могла им ответить.
  - Почему сработало, UK: Гармати Сенармона не змінювали позицію, а зближалися з противником, бо його артилерія не могла їм відповісти.
  - Почему сработало, EN: Sénarmont’s guns did not relocate but closed in, because the enemy artillery could not answer them.

## Пояснения разбора (детекторы, ревизия 2)

Ключ: правило.часть+вариант — w «почему такой вывод», s «как надо было / почему сработало»; c соблюдено, v нарушено, d отступление оправдалось. {n} — значения из боя.

- **P3.1.wc**
  - RU: Правило: к первому контакту впереди баз стоит хотя бы один пост на каждом из трёх направлений (A–C, D–G, H–J). Измерено в {0}: посты впереди баз — {4}, прикрыты все три направления.
  - UK: Правило: на момент першого контакту попереду баз стоїть хоча б один пост на кожному з трьох напрямків (A–C, D–G, H–J). Виміряно о {0}: пости попереду баз — {4}, прикрито всі три напрямки.
  - EN: Rule: by first contact at least one post stands ahead of the bases on each of the three axes (A–C, D–G, H–J). Measured at {0}: posts ahead of the bases — {4}; all three axes covered.
- **P3.1.sc**
  - RU: Колонна на любом направлении попадала под наблюдение и огонь передового поста раньше, чем выходила к базам.
  - UK: Колона на будь-якому напрямку потрапляла під спостереження й вогонь передового поста раніше, ніж виходила до баз.
  - EN: A column on any axis came under the observation and fire of a forward post before it reached the bases.
- **P3.1.wv**
  - RU: Правило: к первому контакту впереди баз стоит хотя бы один пост на каждом из трёх направлений (A–C, D–G, H–J). Измерено в {0}: поста впереди баз не было {1}; чужих бойцов на этом направлении за серединой поля — {2}.
  - UK: Правило: на момент першого контакту попереду баз стоїть хоча б один пост на кожному з трьох напрямків (A–C, D–G, H–J). Виміряно о {0}: поста попереду баз не було {1}; чужих бійців на цьому напрямку за серединою поля — {2}.
  - EN: Rule: by first contact at least one post stands ahead of the bases on each of the three axes (A–C, D–G, H–J). Measured at {0}: there was no post ahead of the bases {1}; hostile troops on that axis past the middle of the field: {2}.
- **P3.1.sv**
  - RU: До {0} выставить пост из 5–7 бойцов на {3}, в двух клетках впереди баз: он заметил бы колонну заранее и задержал её огнём.
  - UK: До {0} виставити пост із 5–7 бійців на {3}, за дві клітинки попереду баз: він помітив би колону заздалегідь і затримав її вогнем.
  - EN: Before {0}, place a post of 5–7 troops on {3}, two cells ahead of the bases: it would have spotted the column early and delayed it with fire.
- **P3.1.sd**
  - RU: Сторона первой перешла середину поля и получила преимущество на старте, поэтому открытым направлением противник воспользоваться не успел.
  - UK: Сторона першою перейшла середину поля й здобула перевагу на старті, тому противник не встиг скористатися відкритим напрямком.
  - EN: This side crossed the middle of the field first and gained the opening advantage, so the opponent had no time to exploit the open axis.
- **P3.2.wc**
  - RU: Правило: первую чужую колонну нужно увидеть не меньше чем за 5 с до контакта. Измерено: колонну на {2} увидели в {1}, за {0} с до контакта в {3}.
  - UK: Правило: першу чужу колону треба побачити не менше ніж за 5 с до контакту. Виміряно: колону на {2} побачили о {1}, за {0} с до контакту о {3}.
  - EN: Rule: the first hostile column must be seen at least 5 s before contact. Measured: the column on {2} was seen at {1}, {0} s before contact at {3}.
- **P3.2.sc**
  - RU: Этого времени хватило, чтобы встретить колонну огнём готового поста, а не отвечать на внезапный удар.
  - UK: Цього часу вистачило, щоб зустріти колону вогнем готового поста, а не відповідати на раптовий удар.
  - EN: That was enough time to meet the column with the fire of a ready post instead of answering a surprise blow.
- **P3.2.wv**
  - RU: Правило: первую чужую колонну нужно увидеть не меньше чем за 5 с до контакта; меньше 2 с — это внезапность. Измерено: колонна появилась в поле зрения лишь за {0} с до контакта в {3}.
  - UK: Правило: першу чужу колону треба побачити не менше ніж за 5 с до контакту; менше 2 с — це раптовість. Виміряно: колона з’явилася в полі зору лише за {0} с до контакту о {3}.
  - EN: Rule: the first hostile column must be seen at least 5 s before contact; less than 2 s is surprise. Measured: the column came into view only {0} s before contact at {3}.
- **P3.2.sv**
  - RU: Поставить пост так, чтобы клетка {4}, через которую шла колонна, была в его обзоре: пост видит на дальность своего огня плюс одну клетку (пост из 20–49 бойцов — на 3 клетки).
  - UK: Поставити пост так, щоб клітинка {4}, через яку йшла колона, була в його огляді: пост бачить на дальність свого вогню плюс одну клітинку (пост із 20–49 бійців — на 3 клітинки).
  - EN: Place a post so that cell {4}, which the column passed through, is within its view: a post sees as far as its fire range plus one cell (a post of 20–49 troops sees 3 cells).
- **P2.1.wc**
  - RU: Правило: к первому контакту не меньше половины бойцов постов стоит в укрытии — на клетках, где прямой урон снижен до 85% и ниже (лес, постройки). Измерено в {3}: в укрытии {0}% ({1} из {2}).
  - UK: Правило: на момент першого контакту не менше половини бійців постів стоїть в укритті — на клітинках, де прямі втрати знижено до 85% і менше (ліс, будівлі). Виміряно о {3}: в укритті {0}% ({1} з {2}).
  - EN: Rule: by first contact at least half the troops of the posts stand in cover — on cells where direct damage is reduced to 85% or less (woods, buildings). Measured at {3}: {0}% in cover ({1} of {2}).
- **P2.1.sc**
  - RU: Укрытие уменьшило потери постов от прямого огня в первом столкновении.
  - UK: Укриття зменшило втрати постів від прямого вогню в першому зіткненні.
  - EN: Cover reduced the posts’ losses to direct fire in the first clash.
- **P2.1.wv**
  - RU: Правило: к первому контакту не меньше половины бойцов постов стоит в укрытии (урон 85% и ниже: лес, постройки); меньше четверти — нарушение. Измерено в {3}: в укрытии лишь {0}% ({1} из {2}), хотя клетки с укрытием были рядом.
  - UK: Правило: на момент першого контакту не менше половини бійців постів стоїть в укритті (втрати 85% і менше: ліс, будівлі); менше чверті — порушення. Виміряно о {3}: в укритті лише {0}% ({1} з {2}), хоча клітинки з укриттям були поруч.
  - EN: Rule: by first contact at least half the troops of the posts stand in cover (damage 85% or less: woods, buildings); under a quarter is a violation. Measured at {3}: only {0}% in cover ({1} of {2}), although cover cells were adjacent.
- **P2.1.sv**
  - RU: Перевести посты на соседние клетки с укрытием: {4}. На укрытой клетке тот же пост теряет от прямого огня меньше бойцов.
  - UK: Перевести пости на сусідні клітинки з укриттям: {4}. На вкритій клітинці той самий пост втрачає від прямого вогню менше бійців.
  - EN: Move the posts to adjacent cover cells: {4}. On a covered cell the same post loses fewer troops to direct fire.
- **P4.1.wc**
  - RU: Правило: каждый пост стоит в огне соседнего поста или вплотную к нему (дальность огня: до 19 бойцов — 1 клетка, 20–49 — 2, 50–74 — 3, 75 и больше — 4). Измерено в {2}: прикрыты огнём соседей {0} из {1} постов.
  - UK: Правило: кожен пост стоїть у вогні сусіднього поста або впритул до нього (дальність вогню: до 19 бійців — 1 клітинка, 20–49 — 2, 50–74 — 3, 75 і більше — 4). Виміряно о {2}: прикрито вогнем сусідів {0} з {1} постів.
  - EN: Rule: every post stands within the fire of a neighbouring post or right next to it (fire range: up to 19 troops — 1 cell, 20–49 — 2, 50–74 — 3, 75 or more — 4). Measured at {2}: {0} of {1} posts covered by neighbours’ fire.
- **P4.1.sc**
  - RU: Атакованный пост поддерживал огнём сосед, и атакующий нёс потери сразу от двух постов.
  - UK: Атакований пост підтримував вогнем сусід, і нападник зазнавав втрат одразу від двох постів.
  - EN: An attacked post was supported by its neighbour’s fire, and the attacker took losses from two posts at once.
- **P4.1.wv**
  - RU: Правило: каждый пост стоит в огне соседнего поста или вплотную к нему (дальность огня: до 19 бойцов — 1 клетка, 20–49 — 2, 50–74 — 3, 75 и больше — 4). Измерено в {8}: вне огня соседей стояли {0} из {1} постов; пост на {3} был в {5} кл. от ближайшего поста на {4}, а тот при {6} бойцах стреляет лишь на {7} кл.
  - UK: Правило: кожен пост стоїть у вогні сусіднього поста або впритул до нього (дальність вогню: до 19 бійців — 1 клітинка, 20–49 — 2, 50–74 — 3, 75 і більше — 4). Виміряно о {8}: поза вогнем сусідів стояли {0} з {1} постів; пост на {3} був за {5} кл. від найближчого поста на {4}, а той при {6} бійцях стріляє лише на {7} кл.
  - EN: Rule: every post stands within the fire of a neighbouring post or right next to it (fire range: up to 19 troops — 1 cell, 20–49 — 2, 50–74 — 3, 75 or more — 4). Measured at {8}: {0} of {1} posts stood outside their neighbours’ fire; the post on {3} was {5} cells from the nearest post on {4}, which with {6} troops fires only {7} cells.
- **P4.1.sv**
  - RU: Усилить пост на {4} до {9} бойцов, чтобы его огонь накрыл {3}, или поставить промежуточный пост на {10}.
  - UK: Посилити пост на {4} до {9} бійців, щоб його вогонь накрив {3}, або поставити проміжний пост на {10}.
  - EN: Reinforce the post on {4} to {9} troops so that its fire covers {3}, or place an intermediate post on {10}.
- **P4.1.sv2**
  - RU: Поставить промежуточный пост на {10}: от поста на {4} до {3} больше 4 клеток, туда не достаёт огонь даже поста из 75 бойцов.
  - UK: Поставити проміжний пост на {10}: від поста на {4} до {3} понад 4 клітинки, туди не дістає вогонь навіть поста з 75 бійців.
  - EN: Place an intermediate post on {10}: {3} is more than 4 cells from the post on {4}, beyond the fire even of a 75-troop post.
- **P4.2.wc**
  - RU: Правило: обороняющаяся сторона ставит посты на своей половине в глубину — не меньше двух клеток (1000 м) между передним и задним постом. Измерено в {0}: глубина {1} м, постов на своей половине — {2}.
  - UK: Правило: сторона, що обороняється, ставить пости на своїй половині в глибину — не менше двох клітинок (1000 м) між переднім і заднім постом. Виміряно о {0}: глибина {1} м, постів на своїй половині — {2}.
  - EN: Rule: the defending side deploys its posts on its own half in depth — at least two cells (1000 m) between the front and rear post. Measured at {0}: depth {1} m, posts on its own half: {2}.
- **P4.2.sc**
  - RU: Прорвавшись через первый пост, атакующий попадал под огонь следующего.
  - UK: Прорвавшись через перший пост, нападник потрапляв під вогонь наступного.
  - EN: Having broken past the first post, the attacker came under the fire of the next one.
- **P4.2.wv**
  - RU: Правило: обороняющаяся сторона ставит посты на своей половине в глубину — не меньше двух клеток (1000 м) между передним и задним постом. Измерено в {0}: все {1} постов на своей половине стояли в одну линию, в ряду {2}.
  - UK: Правило: сторона, що обороняється, ставить пости на своїй половині в глибину — не менше двох клітинок (1000 м) між переднім і заднім постом. Виміряно о {0}: усі {1} постів на своїй половині стояли в одну лінію, у ряду {2}.
  - EN: Rule: the defending side deploys its posts on its own half in depth — at least two cells (1000 m) between the front and rear post. Measured at {0}: all {1} posts on its own half stood in one line, in row {2}.
- **P4.2.sv**
  - RU: Отвести пост с {3} на две клетки назад, на {4}: прорвавшаяся через линию группа встретила бы второй рубеж.
  - UK: Відвести пост із {3} на дві клітинки назад, на {4}: група, що прорвалася через лінію, зустріла б другий рубіж.
  - EN: Pull the post on {3} two cells back to {4}: a group breaking through the line would have met a second line.
- **P10.1.wc**
  - RU: Правило: к первому контакту на базах остаётся не меньше 15% сил — резерв для ответа на прорыв. Измерено в {0}: на базах {1}% ({2} из {3}).
  - UK: Правило: на момент першого контакту на базах лишається не менше 15% сил — резерв для відповіді на прорив. Виміряно о {0}: на базах {1}% ({2} з {3}).
  - EN: Rule: by first contact at least 15% of the force stays on the bases as a reserve against a breakthrough. Measured at {0}: {1}% on the bases ({2} of {3}).
- **P10.1.sc**
  - RU: Резерв на базах позволял закрыть прорыв или развить успех, не оголяя другие направления.
  - UK: Резерв на базах дозволяв закрити прорив або розвинути успіх, не оголюючи інших напрямків.
  - EN: The reserve on the bases made it possible to seal a breakthrough or exploit a success without stripping other axes.
- **P10.1.wv**
  - RU: Правило: к первому контакту на базах остаётся не меньше 15% сил; меньше 10% — резерва нет. Измерено в {0}: на базах лишь {1}% ({2} из {3}).
  - UK: Правило: на момент першого контакту на базах лишається не менше 15% сил; менше 10% — резерву немає. Виміряно о {0}: на базах лише {1}% ({2} з {3}).
  - EN: Rule: by first contact at least 15% of the force stays on the bases; under 10% means no reserve. Measured at {0}: only {1}% on the bases ({2} of {3}).
- **P10.1.sv**
  - RU: Оставить на базах ещё {4} бойцов, выдвигая в поле группы поменьше: тогда на прорыв было бы чем ответить.
  - UK: Залишити на базах ще {4} бійців, висуваючи в поле менші групи: тоді на прорив було б чим відповісти.
  - EN: Keep {4} more troops on the bases by sending smaller groups into the field: then there would have been something to meet a breakthrough with.
- **P10.1.sd**
  - RU: Почти все силы были в поле и дали перевес массой на старте, поэтому отсутствием резерва не успели воспользоваться.
  - UK: Майже всі сили були в полі й дали перевагу масою на старті, тому відсутністю резерву не встигли скористатися.
  - EN: Almost the whole force was in the field and gave an advantage by mass at the start, so the missing reserve could not be exploited in time.
- **P12.1.wc**
  - RU: Правило: малые передовые посты (до 7 бойцов) держат в скрытном положении. Измерено в {2}: скрытно стояли {0} из {1} таких постов.
  - UK: Правило: малі передові пости (до 7 бійців) тримають у прихованому положенні. Виміряно о {2}: приховано стояли {0} з {1} таких постів.
  - EN: Rule: small forward posts (up to 7 troops) are kept concealed. Measured at {2}: {0} of {1} such posts were concealed.
- **P12.1.sc**
  - RU: Передовые посты видели противника, оставаясь незамеченными, и он выходил на них без подготовки.
  - UK: Передові пости бачили противника, залишаючись непоміченими, і він виходив на них без підготовки.
  - EN: The forward posts saw the opponent while staying unseen, and he walked into them unprepared.
- **P12.1.wv**
  - RU: Правило: малые передовые посты (до 7 бойцов) держат в скрытном положении. Измерено в {1}: ни один из {0} таких постов ({2}) не стоял скрытно.
  - UK: Правило: малі передові пости (до 7 бійців) тримають у прихованому положенні. Виміряно о {1}: жоден із {0} таких постів ({2}) не стояв приховано.
  - EN: Rule: small forward posts (up to 7 troops) are kept concealed. Measured at {1}: none of the {0} such posts ({2}) was concealed.
- **P12.1.sv**
  - RU: Перевести посты {2} в скрытное положение до подхода противника: малый пост ценен тем, что видит, оставаясь невидимым.
  - UK: Перевести пости {2} у приховане положення до підходу противника: малий пост цінний тим, що бачить, залишаючись невидимим.
  - EN: Switch the posts {2} to concealment before the opponent arrives: a small post is valuable because it sees while staying unseen.
- **P5.3.wc**
  - RU: Правило (окопы): пост, простоявший до контакта больше 20 с, стоит на укреплённой клетке. Измерено в {1}: на укреплённых клетках все такие посты ({0}).
  - UK: Правило (окопи): пост, що простояв до контакту понад 20 с, стоїть на укріпленій клітинці. Виміряно о {1}: на укріплених клітинках усі такі пости ({0}).
  - EN: Rule (entrenchment): a post that has stood for more than 20 s before contact stands on a fortified cell. Measured at {1}: all such posts ({0}) were on fortified cells.
- **P5.3.sc**
  - RU: Укрепление снижало прямой урон по постам: со ступени 30 — до 85%, со ступени 60 — до 70%.
  - UK: Укріплення знижувало прямі втрати постів: зі ступеня 30 — до 85%, зі ступеня 60 — до 70%.
  - EN: Fortification reduced direct damage to the posts: from stage 30 to 85%, from stage 60 to 70%.
- **P5.3.wv**
  - RU: Правило (окопы): пост, простоявший до контакта больше 20 с, стоит на укреплённой клетке. Измерено в {1}: без укрепления стояли посты {2} (всего {0}).
  - UK: Правило (окопи): пост, що простояв до контакту понад 20 с, стоїть на укріпленій клітинці. Виміряно о {1}: без укріплення стояли пости {2} (усього {0}).
  - EN: Rule (entrenchment): a post that has stood for more than 20 s before contact stands on a fortified cell. Measured at {1}: posts {2} stood without fortification ({0} in all).
- **P5.3.sv**
  - RU: Держать на {2} готовый пост побольше: укрепление копится под готовым своим постом и растёт быстрее с численностью до 22 бойцов; со ступени 30 прямой урон снижается до 85%.
  - UK: Тримати на {2} готовий пост більшої чисельності: укріплення накопичується під готовим своїм постом і росте швидше з чисельністю до 22 бійців; зі ступеня 30 прямі втрати знижуються до 85%.
  - EN: Keep a larger ready post on {2}: fortification builds up under an own ready post and grows faster with up to 22 troops; from stage 30 direct damage drops to 85%.
- **P5.1.wc**
  - RU: Правило: пост вступает в бой развёрнутым — постройка поста занимает 3 с. Измерено: все {0} постов, вступивших в бой, были развёрнуты к контакту.
  - UK: Правило: пост вступає в бій розгорнутим — будівництво поста триває 3 с. Виміряно: усі {0} постів, що вступили в бій, були розгорнуті до контакту.
  - EN: Rule: a post enters combat deployed — building a post takes 3 s. Measured: all {0} posts that entered combat were deployed by contact.
- **P5.1.sc**
  - RU: Развёрнутые посты сразу вели огонь.
  - UK: Розгорнуті пости одразу вели вогонь.
  - EN: Deployed posts opened fire at once.
- **P5.1.wv**
  - RU: Правило: пост выставляют там, где противник не успеет атаковать его до развёртывания (постройка — 3 с). Измерено: пост на {1} выставили в {3}, когда чужая группа ({5} бойцов) уже была видна на {4}, не дальше 3 клеток; в {0} он вступил в бой неразвёрнутым и за 20 с потерял {2} бойцов.
  - UK: Правило: пост виставляють там, де противник не встигне атакувати його до розгортання (будівництво — 3 с). Виміряно: пост на {1} виставили о {3}, коли чужа група ({5} бійців) уже була видна на {4}, не далі 3 клітинок; о {0} він вступив у бій нерозгорнутим і за 20 с втратив {2} бійців.
  - EN: Rule: a post is set up where the opponent cannot attack it before it deploys (building takes 3 s). Measured: the post on {1} was set up at {3}, when a hostile group ({5} troops) was already visible on {4}, no more than 3 cells away; at {0} it entered combat undeployed and lost {2} troops in 20 s.
- **P5.1.sv**
  - RU: Не выставлять пост на {1} рядом с видимой группой на {4}: колонна проходит 2,5 клетки в секунду, а постройка поста занимает 3 с. Ставить его там, где соседний готовый пост накрывает клетку огнём, или дальше от группы.
  - UK: Не виставляти пост на {1} поруч із видимою групою на {4}: колона проходить 2,5 клітинки за секунду, а будівництво поста триває 3 с. Ставити його там, де сусідній готовий пост накриває клітинку вогнем, або далі від групи.
  - EN: Do not set up a post on {1} next to the visible group on {4}: a column moves 2.5 cells per second and building a post takes 3 s. Set it where a neighbouring ready post covers the cell with fire, or farther from the group.
- **P7.1.wv**
  - RU: Правило: главный удар наносят на одном направлении, на остальных лишь сковывают противника. Измерено: в {3} атаки шли на всех трёх направлениях; успешных — {0}, отбитых — {1}, безрезультатных — {2}.
  - UK: Правило: головний удар завдають на одному напрямку, на інших лише сковують противника. Виміряно: о {3} атаки йшли на всіх трьох напрямках; успішних — {0}, відбитих — {1}, безрезультатних — {2}.
  - EN: Rule: the main blow is struck on one axis; on the others the opponent is only fixed. Measured: at {3} attacks went in on all three axes; successful: {0}, repelled: {1}, without result: {2}.
- **P7.1.sv**
  - RU: Собрать силы трёх атак в одну {5}, где оборона просела сильнее всего, а на двух других направлениях оставить по малому посту для сковывания.
  - UK: Зібрати сили трьох атак в одну {5}, де оборона просіла найбільше, а на двох інших напрямках залишити по малому посту для сковування.
  - EN: Gather the forces of the three attacks into one {5}, where the defence sagged the most, and leave a small post on each of the other two axes to fix the opponent.
- **P7.1.sd**
  - RU: Перевес в массе позволил добиться успеха сразу на двух направлениях.
  - UK: Перевага в масі дала змогу досягти успіху одразу на двох напрямках.
  - EN: Superiority in mass allowed success on two axes at once.
- **P7.1.wc**
  - RU: Правило: главный удар наносят на одном направлении. Измерено: в {3} удар шёл {0} и удался: потери обороны — {1}, атакующих — {2}.
  - UK: Правило: головний удар завдають на одному напрямку. Виміряно: о {3} удар ішов {0} й удався: втрати оборони — {1}, нападників — {2}.
  - EN: Rule: the main blow is struck on one axis. Measured: at {3} the blow went in {0} and succeeded: defender losses {1}, attacker losses {2}.
- **P7.1.sc**
  - RU: Сосредоточение дало местный перевес там, где решался бой.
  - UK: Зосередження дало місцеву перевагу там, де вирішувався бій.
  - EN: Concentration gave local superiority where the battle was decided.
- **P9.1.wv**
  - RU: Правило: атаку направляют в обход сильного участка — во фланг или туда, где обороны меньше. Измерено: в {1} атака {0} шла в лоб на {2} и была отбита: потери атакующих — {3}, обороны — {4}.
  - UK: Правило: атаку спрямовують в обхід сильної ділянки — у фланг або туди, де оборони менше. Виміряно: о {1} атака {0} йшла в лоб на {2} і була відбита: втрати нападників — {3}, оборони — {4}.
  - EN: Rule: an attack goes around a strong sector — into the flank or where the defence is thinner. Measured: at {1} the attack {0} went head-on into {2} and was repelled: attacker losses {3}, defender losses {4}.
- **P9.1.sv**
  - RU: Сковать оборону {0} малой группой, а основные силы направить {5}, где в тот момент было меньше всего бойцов обороны ({6}).
  - UK: Скувати оборону {0} малою групою, а основні сили спрямувати {5}, де в ту мить було найменше бійців оборони ({6}).
  - EN: Fix the defence {0} with a small group and send the main force {5}, where the defence had the fewest troops at that moment ({6}).
- **P9.1.wc**
  - RU: Правило: удар направляют туда, где нет основных сил противника. Измерено: в {0} выход к орудию шёл {1}, а основные силы обороны стояли {2}.
  - UK: Правило: удар спрямовують туди, де немає основних сил противника. Виміряно: о {0} вихід до гармати йшов {1}, а основні сили оборони стояли {2}.
  - EN: Rule: the blow goes where the opponent’s main force is not. Measured: at {0} the approach to the gun went {1}, while the defence’s main force stood {2}.
- **P9.1.sc**
  - RU: Обороне пришлось перебрасывать силы через всё поле, и к орудию она не успела.
  - UK: Обороні довелося перекидати сили через усе поле, і до гармати вона не встигла.
  - EN: The defence had to shift forces across the whole field and did not reach the gun in time.
- **P11.1.wv**
  - RU: Правило: отбитую атаку не подпитывают новыми группами на том же направлении. Измерено: после отбитой к {5} атаки {0} туда ушло новых выдвижений до {2}: {1}; потери за это время: атакующих — {3}, обороны — {4}.
  - UK: Правило: відбиту атаку не підживлюють новими групами на тому самому напрямку. Виміряно: після відбитої до {5} атаки {0} туди пішло нових висувань до {2}: {1}; втрати за цей час: нападників — {3}, оборони — {4}.
  - EN: Rule: a repelled attack is not fed with new groups on the same axis. Measured: after the attack {0} was repelled by {5}, new moves sent there until {2}: {1}; losses in that time: attackers {3}, defence {4}.
- **P11.1.sv**
  - RU: После {5} прекратить подачу {0}, собрать подходящие группы на базах в одну массу и ударить на другом направлении.
  - UK: Після {5} припинити подачу {0}, зібрати групи, що підходять, на базах в одну масу й ударити на іншому напрямку.
  - EN: After {5} stop feeding the axis {0}, gather the arriving groups on the bases into one mass and strike on another axis.
- **P11.1.wc**
  - RU: Правило: отбитую атаку не подпитывают новыми группами. Измерено: после отбитой к {1} атаки {0} новых групп туда не посылали.
  - UK: Правило: відбиту атаку не підживлюють новими групами. Виміряно: після відбитої до {1} атаки {0} нових груп туди не посилали.
  - EN: Rule: a repelled attack is not fed with new groups. Measured: after the attack {0} was repelled by {1}, no new groups were sent there.
- **P11.1.sc**
  - RU: Силы не сгорели по частям перед подготовленной обороной.
  - UK: Сили не згоріли частинами перед підготовленою обороною.
  - EN: The force was not burned piecemeal against a prepared defence.
- **P11.2.wc**
  - RU: Правило: после отбитой чужой атаки в течение минуты переходят в контрудар на этом направлении, пока атаковавший не восстановился. Измерено: атака {1} отбита к {0}, и в течение минуты сторона пошла там вперёд.
  - UK: Правило: після відбитої чужої атаки впродовж хвилини переходять у контрудар на цьому напрямку, поки нападник не відновився. Виміряно: атаку {1} відбито до {0}, і впродовж хвилини сторона пішла там уперед.
  - EN: Rule: after repelling a hostile attack, counter-attack on that axis within a minute, before the attacker recovers. Measured: the attack {1} was repelled by {0}, and within a minute this side advanced there.
- **P11.2.sc**
  - RU: Ослабленный атакой противник не успел восстановить оборону на этом направлении.
  - UK: Ослаблений атакою противник не встиг відновити оборону на цьому напрямку.
  - EN: The opponent, weakened by his attack, had no time to restore the defence on that axis.
- **P11.2.wv**
  - RU: Правило: после отбитой чужой атаки в течение минуты переходят в контрудар на этом направлении. Измерено: атака {1} отбита к {0}, но до {2} продвижения там не было.
  - UK: Правило: після відбитої чужої атаки впродовж хвилини переходять у контрудар на цьому напрямку. Виміряно: атаку {1} відбито до {0}, але до {2} просування там не було.
  - EN: Rule: after repelling a hostile attack, counter-attack on that axis within a minute. Measured: the attack {1} was repelled by {0}, but there was no advance there until {2}.
- **P11.2.sv**
  - RU: Сразу после {0} выдвинуть ближайшую группу {1} к середине поля, на {3}, пока атаковавший не пополнил силы.
  - UK: Одразу після {0} висунути найближчу групу {1} до середини поля, на {3}, поки нападник не поповнив сили.
  - EN: Right after {0}, push the nearest group {1} to the middle of the field, to {3}, before the attacker replenished.
- **P6.1.wv**
  - RU: Правило: база вне угрозы держится ниже 40 бойцов: ниже 20 она прибавляет бойца каждые 4 с, от 20 до 39 — каждые 6 с, от 40 — лишь каждые 10 с. Измерено: база на {2} с {3} простояла без угрозы на 40 бойцах и выше {0} с; ниже 20 она дала бы примерно на {1} бойцов больше.
  - UK: Правило: база поза загрозою тримається нижче 40 бійців: нижче 20 вона додає бійця кожні 4 с, від 20 до 39 — кожні 6 с, від 40 — лише кожні 10 с. Виміряно: база на {2} з {3} простояла без загрози на 40 бійцях і вище {0} с; нижче 20 вона дала б приблизно на {1} бійців більше.
  - EN: Rule: a base out of danger is kept below 40 troops: under 20 it adds a soldier every 4 s, from 20 to 39 every 6 s, from 40 only every 10 s. Measured: the base on {2} stood unthreatened at 40 troops or more for {0} s from {3}; below 20 it would have produced about {1} more troops.
- **P6.1.sv**
  - RU: Выводить из базы на {2} группы, как только в ней набирается 40 бойцов, — на посты или в резервную группу в поле — и держать её ниже 20, пока рядом нет противника.
  - UK: Виводити з бази на {2} групи, щойно в ній набирається 40 бійців, — на пости або в резервну групу в полі — і тримати її нижче 20, поки поруч немає противника.
  - EN: Send groups out of the base on {2} as soon as it holds 40 troops — to posts or a reserve group in the field — and keep it below 20 while no opponent is near.
- **P6.1.wc**
  - RU: Правило: база вне угрозы держится ниже 40 бойцов, где её прирост быстрее. Измерено: средняя численность баз — {0}.
  - UK: Правило: база поза загрозою тримається нижче 40 бійців, де її приріст швидший. Виміряно: середня чисельність баз — {0}.
  - EN: Rule: a base out of danger is kept below 40 troops, where it grows faster. Measured: average base strength {0}.
- **P6.1.sc**
  - RU: Базы прибавляли бойцов в полную силу, и подкрепления шли в поле без перерыва.
  - UK: Бази додавали бійців на повну силу, і підкріплення йшли в поле без перерви.
  - EN: The bases produced troops at full rate and reinforcements flowed into the field without a break.
- **P7.2.wv**
  - RU: Правило: группы не сливают с уже стоящими постами без нужды: каждое слияние оставляет на одну огневую позицию меньше (порог — 4 слияния и 40% выдвижений за фазу). Измерено: в фазе «{0}» {1} из {2} выдвижений закончились слиянием.
  - UK: Правило: групи не зливають із постами, що вже стоять, без потреби: кожне злиття лишає на одну вогневу позицію менше (поріг — 4 злиття й 40% висувань за фазу). Виміряно: у фазі «{0}» {1} з {2} висувань закінчилися злиттям.
  - EN: Rule: groups are not merged into standing posts without need: every merge leaves one firing position fewer (threshold: 4 merges and 40% of moves in a phase). Measured: in the phase “{0}” {1} of {2} moves ended in a merge.
- **P7.2.sv**
  - RU: Ставить подходящие группы на свободные клетки рядом с постом — чаще всего слияния шли на {3}: два соседних поста прикрывают друг друга огнём.
  - UK: Ставити групи, що підходять, на вільні клітинки поруч із постом — найчастіше злиття йшли на {3}: два сусідні пости прикривають один одного вогнем.
  - EN: Put arriving groups on free cells next to the post — most merges went into {3}: two adjacent posts cover each other with fire.
- **P10.2.wv**
  - RU: Правило: резерв вводят одним пакетом, а не малыми группами по очереди (меньше 10 бойцов, 4 группы и больше за 30 с). Измерено: с {0} за 30 с {1} ушли из баз {2} малых групп, всего {3} бойцов; потери за 40 с: вводившей стороны — {4}, другой — {5}.
  - UK: Правило: резерв вводять одним пакетом, а не малими групами по черзі (менше 10 бійців, 4 групи й більше за 30 с). Виміряно: з {0} за 30 с {1} пішли з баз {2} малих груп, усього {3} бійців; втрати за 40 с: сторони, що вводила, — {4}, іншої — {5}.
  - EN: Rule: the reserve is committed in one package, not in small groups one after another (under 10 troops, 4 or more groups in 30 s). Measured: from {0}, within 30 s, {2} small groups with {3} troops in all left the bases {1}; losses over 40 s: the committing side {4}, the other {5}.
- **P10.2.sv**
  - RU: Дождаться, пока на базах наберётся {3} бойцов, и ввести их {1} одним приказом: малые группы по очереди попадают под огонь обороны поодиночке.
  - UK: Дочекатися, поки на базах набереться {3} бійців, і ввести їх {1} одним наказом: малі групи по черзі потрапляють під вогонь оборони поодинці.
  - EN: Wait until {3} troops gather on the bases and commit them {1} in a single order: small groups one after another come under the defence’s fire one at a time.
- **P10.2.wc**
  - RU: Правило: резерв вводят одним пакетом. Измерено: в {0} из баз одним пакетом выдвинуто {1} бойцов; потери после ввода: вводившей стороны — {2}, другой — {3}.
  - UK: Правило: резерв вводять одним пакетом. Виміряно: о {0} з баз одним пакетом висунуто {1} бійців; втрати після введення: сторони, що вводила, — {2}, іншої — {3}.
  - EN: Rule: the reserve is committed in one package. Measured: at {0}, {1} troops left the bases in one package; losses afterwards: the committing side {2}, the other {3}.
- **P10.2.sc**
  - RU: Резерв вступил в бой массой и изменил соотношение сил на участке.
  - UK: Резерв вступив у бій масою і змінив співвідношення сил на ділянці.
  - EN: The reserve entered combat in mass and changed the balance of forces in the sector.
- **P8.1.wc**
  - RU: Правило: увиденное чужое орудие — первая цель своего орудия: выстрел по нему в течение 12 с. Измерено: орудие на {1} стало видно в {0}, выстрел по нему — через {2} с.
  - UK: Правило: побачена чужа гармата — перша ціль своєї гармати: постріл по ній упродовж 12 с. Виміряно: гармата на {1} стала видна о {0}, постріл по ній — через {2} с.
  - EN: Rule: a hostile gun once seen is the first target for one’s own gun: fire at it within 12 s. Measured: the gun on {1} became visible at {0}; it was fired on {2} s later.
- **P8.1.sc**
  - RU: Каждое попадание приближало уничтожение чужого орудия, а с ним — конец его огня по своим постам.
  - UK: Кожне влучання наближало знищення чужої гармати, а з ним — кінець її вогню по своїх постах.
  - EN: Every hit brought the destruction of the hostile gun closer, and with it the end of its fire on one’s posts.
- **P8.1.wv**
  - RU: Правило: увиденное чужое орудие — первая цель своего орудия: выстрел по нему в течение 12 с. Измерено: орудие на {1} было видно с {0}, а выстрелы в следующие 12 с ушли по {2}.
  - UK: Правило: побачена чужа гармата — перша ціль своєї гармати: постріл по ній упродовж 12 с. Виміряно: гармата на {1} була видна з {0}, а постріли в наступні 12 с пішли по {2}.
  - EN: Rule: a hostile gun once seen is the first target for one’s own gun: fire at it within 12 s. Measured: the gun on {1} was visible from {0}, but the shots in the next 12 s went to {2}.
- **P8.1.sv**
  - RU: Сразу после {0} перенести огонь на {1}: перезарядка орудия — 8 с, и выстрел по орудию был бы первым в очереди.
  - UK: Одразу після {0} перенести вогонь на {1}: перезаряджання гармати — 8 с, і постріл по гарматі був би першим у черзі.
  - EN: Right after {0}, switch fire to {1}: the gun reloads in 8 s, and the shot at the gun would have been first in line.
- **P8.2.wv**
  - RU: Правило: орудие стреляет по клеткам, где противник замечен в последние 6 с. Измерено: из {0} выстрелов {1} ушли по клеткам без замеченного противника; урон от них — {2}.
  - UK: Правило: гармата стріляє по клітинках, де противника помічено в останні 6 с. Виміряно: з {0} пострілів {1} пішли по клітинках без поміченого противника; втрати від них — {2}.
  - EN: Rule: the gun fires at cells where the opponent was seen in the last 6 s. Measured: {1} of {0} shots went to cells with no observed opponent; damage from them: {2}.
- **P8.2.sv**
  - RU: Сначала вывести наблюдателя — пост видит на дальность своего огня плюс одну клетку — и стрелять по замеченным группам, а не по клеткам вроде {3}.
  - UK: Спершу вивести спостерігача — пост бачить на дальність свого вогню плюс одну клітинку — і стріляти по помічених групах, а не по клітинках на кшталт {3}.
  - EN: First bring up an observer — a post sees as far as its fire range plus one cell — and fire at observed groups, not at cells such as {3}.
- **P8.2.wc**
  - RU: Правило: орудие стреляет по клеткам с замеченным противником. Измерено: {1} из {0} выстрелов пришлись по таким клеткам.
  - UK: Правило: гармата стріляє по клітинках із поміченим противником. Виміряно: {1} з {0} пострілів припали на такі клітинки.
  - EN: Rule: the gun fires at cells with an observed opponent. Measured: {1} of {0} shots fell on such cells.
- **P8.2.sc**
  - RU: Снаряды не тратились впустую: выстрелы шли туда, где был противник.
  - UK: Снаряди не витрачалися марно: постріли йшли туди, де був противник.
  - EN: No shells were wasted: shots went where the opponent was.
- **P14.2.wc**
  - RU: Правило: после разрыва рядом с орудием оно меняет позицию в течение 12 с. Измерено: разрыв у орудия на {1} в {0}, позиция сменена через {2} с.
  - UK: Правило: після розриву поруч із гарматою вона змінює позицію впродовж 12 с. Виміряно: розрив біля гармати на {1} о {0}, позицію змінено через {2} с.
  - EN: Rule: after a shell bursts next to the gun, it changes position within 12 s. Measured: a burst by the gun on {1} at {0}; position changed after {2} s.
- **P14.2.sc**
  - RU: Пристрелявшийся противник бил по опустевшей клетке.
  - UK: Противник, що пристрілявся, бив по спорожнілій клітинці.
  - EN: The opponent, having found the range, hit an empty cell.
- **P14.2.wv**
  - RU: Правило: после разрыва рядом с орудием оно меняет позицию в течение 12 с. Измерено: после разрыва у орудия на {1} в {0} оно осталось на месте; прямых попаданий за следующие 40 с — {2}.
  - UK: Правило: після розриву поруч із гарматою вона змінює позицію впродовж 12 с. Виміряно: після розриву біля гармати на {1} о {0} вона лишилася на місці; прямих влучань за наступні 40 с — {2}.
  - EN: Rule: after a shell bursts next to the gun, it changes position within 12 s. Measured: after the burst by the gun on {1} at {0} it stayed in place; direct hits in the next 40 s: {2}.
- **P14.2.sv**
  - RU: Сразу после {0} перевести орудие на {3}, на две клетки в сторону: орудие проходит 1,5 клетки в секунду.
  - UK: Одразу після {0} перевести гармату на {3}, на дві клітинки вбік: гармата проходить 1,5 клітинки за секунду.
  - EN: Right after {0}, move the gun to {3}, two cells sideways: the gun moves 1.5 cells per second.
- **P13.1.wv**
  - RU: Правило: приказы отдают так, чтобы правила боя их исполняли; три и больше отклонённых приказа за фазу — потеря темпа. Измерено: в фазе «{0}» отклонено приказов — {1}.
  - UK: Правило: накази віддають так, щоб правила бою їх виконували; три й більше відхилених накази за фазу — втрата темпу. Виміряно: у фазі «{0}» відхилено наказів — {1}.
  - EN: Rule: orders are given so that the battle rules execute them; three or more rejected orders in a phase lose tempo. Measured: rejected orders in the phase “{0}”: {1}.
- **P13.1.sv**
  - RU: Перед приказом проверять, что у отряда есть свободные бойцы и клетка назначения доступна; первый отклонённый приказ в этой фазе — {2}.
  - UK: Перед наказом перевіряти, що в загону є вільні бійці й клітинка призначення досяжна; перший відхилений наказ у цій фазі — {2}.
  - EN: Before an order, check that the unit has free troops and the destination cell is reachable; the first rejected order in this phase: {2}.
- **P13.2.wv**
  - RU: Правило (связь): пост ведёт бой на связи; без связи приказы с поста и на пост исполняются через 2 с, а его донесения не доходят до карты командира. Измерено: без связи вели бой посты {1} (всего {0}).
  - UK: Правило (зв’язок): пост веде бій на зв’язку; без зв’язку накази з поста й на пост виконуються через 2 с, а його донесення не доходять до карти командира. Виміряно: без зв’язку вели бій пости {1} (усього {0}).
  - EN: Rule (links): a post fights while linked; without a link orders from or to it execute after 2 s and its reports do not reach the commander’s map. Measured: posts {1} fought without a link ({0} in all).
- **P13.2.sv**
  - RU: Держать посты {1} в цепочке связи через свои посты и не тянуть её через зону РЭБ противника — клетки рядом с его постом на укреплении выше 90.
  - UK: Тримати пости {1} у ланцюжку зв’язку через свої пости й не вести його через зону РЕБ противника — клітинки поруч із його постом на укріпленні понад 90.
  - EN: Keep posts {1} in a chain of links through own posts and do not run it through the opponent’s EW zone — cells next to his post on fortification above 90.
- **P13.2.wc**
  - RU: Правило (связь): пост ведёт бой на связи. Измерено: все {0} постов в бою оставались на связи.
  - UK: Правило (зв’язок): пост веде бій на зв’язку. Виміряно: усі {0} постів у бою залишалися на зв’язку.
  - EN: Rule (links): a post fights while linked. Measured: all {0} posts in combat stayed linked.
- **P13.2.sc**
  - RU: Приказы доходили без задержки, а донесения постов — на карту командира.
  - UK: Накази доходили без затримки, а донесення постів — на карту командира.
  - EN: Orders arrived without delay, and the posts’ reports reached the commander’s map.
- **P6.2.wc**
  - RU: Правило: к орудию выходят группой не меньше 50 бойцов: захват группой до 19 бойцов занимает около 27 с, 20–49 — 15 с, 50–74 — 11 с, 75 и больше — 9 с. Измерено: к орудию на {2} вышла группа из {0} бойцов, захват — около {1} с.
  - UK: Правило: до гармати виходять групою не менше 50 бійців: захоплення групою до 19 бійців триває близько 27 с, 20–49 — 15 с, 50–74 — 11 с, 75 і більше — 9 с. Виміряно: до гармати на {2} вийшла група з {0} бійців, захоплення — близько {1} с.
  - EN: Rule: go for the gun with a group of at least 50 troops: capture by up to 19 troops takes about 27 s, 20–49 — 15 s, 50–74 — 11 s, 75 or more — 9 s. Measured: a group of {0} troops reached the gun on {2}; capture took about {1} s.
- **P6.2.sc**
  - RU: Быстрый захват не оставил обороне времени спасти орудие.
  - UK: Швидке захоплення не залишило обороні часу врятувати гармату.
  - EN: The quick capture left the defence no time to save the gun.
- **P6.2.wv**
  - RU: Правило: к орудию выходят группой не меньше 50 бойцов: захват группой до 19 бойцов занимает около 27 с, 20–49 — 15 с, 50–74 — 11 с, 75 и больше — 9 с. Измерено: к орудию на {1} вышла группа лишь из {0} бойцов — захват около 27 с.
  - UK: Правило: до гармати виходять групою не менше 50 бійців: захоплення групою до 19 бійців триває близько 27 с, 20–49 — 15 с, 50–74 — 11 с, 75 і більше — 9 с. Виміряно: до гармати на {1} вийшла група лише з {0} бійців — захоплення близько 27 с.
  - EN: Rule: go for the gun with a group of at least 50 troops: capture by up to 19 troops takes about 27 s, 20–49 — 15 s, 50–74 — 11 s, 75 or more — 9 s. Measured: a group of only {0} troops reached the gun on {1} — capture about 27 s.
- **P6.2.sv**
  - RU: Соединить группы до броска, чтобы к {1} вышло не меньше 50 бойцов: захват занял бы около 11 с вместо 27.
  - UK: З’єднати групи до кидка, щоб до {1} вийшло не менше 50 бійців: захоплення тривало б близько 11 с замість 27.
  - EN: Join the groups before the thrust so that at least 50 troops reach {1}: capture would take about 11 s instead of 27.
- **P9.2.wc**
  - RU: Правило: во время броска к орудию другие группы сковывают боем силы обороны вдали от орудия. Измерено: в {0} вне района орудия было сковано боем {1} бойцов обороны.
  - UK: Правило: під час кидка до гармати інші групи сковують боєм сили оборони далеко від гармати. Виміряно: о {0} поза районом гармати було сковано боєм {1} бійців оборони.
  - EN: Rule: during the thrust at the gun other groups fix the defence in combat away from the gun. Measured: at {0}, {1} defending troops were held in combat away from the gun.
- **P9.2.sc**
  - RU: Скованные группы обороны не могли прийти на помощь орудию.
  - UK: Сковані групи оборони не могли прийти на допомогу гарматі.
  - EN: The fixed defending groups could not come to the gun’s aid.
- **P9.2.wv**
  - RU: Правило: во время броска к орудию другие группы сковывают боем силы обороны вдали от орудия. Измерено: в {0} вне района орудия оставались свободными от боя {1} бойцов обороны — на {2}.
  - UK: Правило: під час кидка до гармати інші групи сковують боєм сили оборони далеко від гармати. Виміряно: о {0} поза районом гармати залишалися вільними від бою {1} бійців оборони — на {2}.
  - EN: Rule: during the thrust at the gun other groups fix the defence in combat away from the gun. Measured: at {0}, {1} defending troops away from the gun were free of combat — on {2}.
- **P9.2.sv**
  - RU: Перед броском выдвинуть группы к {2} и связать их боем, а потом бросать главные силы к орудию.
  - UK: Перед кидком висунути групи до {2} і зв’язати їх боєм, а потім кидати головні сили до гармати.
  - EN: Before the thrust, push groups towards {2} and engage them, then throw the main force at the gun.
- **P14.1.wc**
  - RU: Правило: на подступах к орудию — в пределах 2 клеток — стоит охранение от 3 бойцов. Измерено: когда в {0} чужая группа ({1}) подошла к орудию на {3}, рядом было {2} бойцов охранения.
  - UK: Правило: на підступах до гармати — у межах 2 клітинок — стоїть охорона від 3 бійців. Виміряно: коли о {0} чужа група ({1}) підійшла до гармати на {3}, поруч було {2} бійців охорони.
  - EN: Rule: a guard of at least 3 troops stands on the approaches to the gun, within 2 cells. Measured: when a hostile group ({1}) approached the gun on {3} at {0}, {2} guard troops were nearby.
- **P14.1.sc**
  - RU: Охранение встретило группу огнём и выиграло время для помощи орудию.
  - UK: Охорона зустріла групу вогнем і виграла час для допомоги гарматі.
  - EN: The guard met the group with fire and won time for help to reach the gun.
- **P14.1.wv**
  - RU: Правило: на подступах к орудию — в пределах 2 клеток — стоит охранение от 3 бойцов. Измерено: в {0} замеченная чужая группа ({1}) подошла к орудию на {3} на {2} м, а охранения в пределах 2 клеток не было.
  - UK: Правило: на підступах до гармати — у межах 2 клітинок — стоїть охорона від 3 бійців. Виміряно: о {0} помічена чужа група ({1}) підійшла до гармати на {3} на {2} м, а охорони в межах 2 клітинок не було.
  - EN: Rule: a guard of at least 3 troops stands on the approaches to the gun, within 2 cells. Measured: at {0} an observed hostile group ({1}) came within {2} m of the gun on {3}, and there was no guard within 2 cells.
- **P14.1.sv**
  - RU: Держать у орудия пост от 5 бойцов на {4} — между орудием и направлением угрозы.
  - UK: Тримати біля гармати пост від 5 бійців на {4} — між гарматою та напрямком загрози.
  - EN: Keep a post of at least 5 troops by the gun on {4}, between the gun and the direction of the threat.
