import {extendLessons,type CurriculumSkill} from './curriculum'
import type {LessonKind} from './domain'
import type {VisualUnit} from './visual-trace'
export interface LessonStep {title:string;why:string;condition:string;alternative:string;orders:Array<{unit:string;to:[number,number]}>}
export interface VisualLesson {title:string;objective:string;criterion:string;intent:Array<[number,number]>;units:VisualUnit[];steps:LessonStep[]}
const unit=(id:string,x:number,y:number,value=25):VisualUnit=>[id,'blue','unit',x,y,value]
const base:VisualUnit[]=[['Б','blue','base',5,18,50],['А','blue','gun',5,16,9],['П','red','unit',5,8,35],['О','red','gun',5,1,9]]
/** Authored explanations of the four existing training objectives. Coordinates
 * are an illustrative board, never a claimed policy or saved training result. */
const legacyVisuals:Record<import('./curriculum').LegacyLessonKind,VisualLesson>={
 rear:{title:'Сохранить артиллерию',objective:'Сменить обстреливаемую позицию и сохранить прикрытие орудия.',criterion:'В испытании проверяются сохранность орудия, успешные уходы из-под огня и потери.',intent:[[5,16],[8,16],[8,14]],units:[...base,unit('Р',7,17),unit('З',4,12)],steps:[
  {title:'Обнаружить угрозу',why:'Орудие находится под повторным обстрелом. Сначала оцениваем доступный выход.',condition:'Обстрел или наблюдаемая угроза орудию.',alternative:'Если безопасного выхода нет — сначала обеспечить прикрытие.',orders:[]},
  {title:'Отвести орудие',why:'Приказ меняет позицию орудия; жёлтая линия показывает общий замысел.',condition:'Выбран доступный участок вне зоны повторного попадания.',alternative:'При перекрытом пути выбрать другую доступную позицию.',orders:[{unit:'А',to:[8,16]}]},
  {title:'Подтянуть прикрытие',why:'Резерв закрывает подход к новой позиции.',condition:'Резерв способен подойти без потери основной обороны.',alternative:'Если резерв связан боем — пересмотреть место развёртывания.',orders:[{unit:'Р',to:[8,14]}]},
  {title:'Проверить результат',why:'Смена позиции полезна, если орудие сохранилось и может продолжать работу.',condition:'Орудие развёрнуто, подход прикрыт.',alternative:'При новой угрозе повторно оценить позицию, а не ждать прежнюю команду.',orders:[]},
 ]},
 flank:{title:'Остановить обход фланга',objective:'Перехватить наблюдаемый обход, продолжая основной игровой приказ.',criterion:'Проверяются время присутствия противника в тылу, сохранность орудия и потери.',intent:[[7,15],[8,15],[8,10]],units:[...base,unit('Р',7,15),unit('Ц',5,11),['Ф','red','unit',9,7,30]],steps:[
  {title:'Заметить обход',why:'Противник идёт по краю поля. Перевод всей группы с центра открыл бы другой участок.',condition:'Обход обнаружен наблюдением.',alternative:'Если контакт потерян — уточнить положение, не считать его уничтоженным.',orders:[]},
  {title:'Выдвинуть резерв',why:'Свободная группа занимает участок перехвата.',condition:'Резерв свободен и маршрут доступен.',alternative:'Если резерв связан — сократить основную задачу и освободить поддержку.',orders:[{unit:'Р',to:[8,11]}]},
  {title:'Согласовать прикрытие',why:'Соседняя группа поддерживает фланг, не бросая центр полностью.',condition:'Манёвр резерва подтверждён наблюдением.',alternative:'Если давление в центре растёт — удержать позицию и пересмотреть перехват.',orders:[{unit:'Ц',to:[6,11]}]},
  {title:'Проверить тыл',why:'Успех — предотвращённый проход к орудию. Сам факт движения резерва ещё не успех.',condition:'Нет наблюдаемого прохода в тыл.',alternative:'Если обход продолжается — сменить участок перехвата.',orders:[]},
 ]},
 concentration:{title:'Собрать и продвинуть ударную группу',objective:'Сосредоточить силы, согласовать подход и продвигаться с поддержкой.',criterion:'Проверяются продвижение группы, урон противнику и сохранность своих сил.',intent:[[3,16],[2,16],[2,8],[4,8]],units:[...base,unit('1',2,16),unit('2',6,15),unit('3',7,12)],steps:[
  {title:'Выбрать участок сосредоточения',why:'Две разрозненные группы должны получить согласованную задачу.',condition:'Выбран доступный подход; противник наблюдается.',alternative:'Если подход простреливается — выбрать другой участок сосредоточения.',orders:[]},
  {title:'Собрать поддержку',why:'Вторая группа подходит к первой до начала основного продвижения.',condition:'Соседняя группа может участвовать.',alternative:'Если подход задержан — не считать поддержку уже прибывшей.',orders:[{unit:'2',to:[3,16]}]},
  {title:'Продвинуть группу совместно',why:'Согласованные приказы сохраняют взаимную поддержку на подходе.',condition:'Силы собрались, направление остаётся доступным.',alternative:'Если поддержка отстала — остановить или скорректировать продвижение.',orders:[{unit:'1',to:[2,10]},{unit:'2',to:[3,11]}]},
  {title:'Изменить направление',why:'Манёвр продолжается по обстановке, а не по заранее неизменной линии.',condition:'Фланговый подход открыт, группа сохраняет боеспособность.',alternative:'Если противник усилил участок — перегруппироваться и оценить другой подход.',orders:[{unit:'1',to:[4,10]},{unit:'2',to:[4,11]}]},
 ]},
 recon:{title:'Разведать фланговый подход',objective:'Проверить неизвестный участок, сохранить разведку и выбрать путь обхода.',criterion:'Проверяются открытые клетки, продвижение и сохранность разведывательной группы.',intent:[[2,15],[1,15],[1,7],[4,7]],units:[...base,unit('Р',2,15,5),unit('Г',3,16,40)],steps:[
  {title:'Определить неизвестный участок',why:'Путь по флангу ещё не проверен. Отсутствие контакта не доказывает безопасность.',condition:'Для основного продвижения не хватает наблюдений.',alternative:'Если уже есть достоверное наблюдение — использовать его вместо повторного риска.',orders:[]},
  {title:'Выдвинуть разведку',why:'Малая группа проверяет подход прежде основной группы.',condition:'Доступен маршрут для разведки.',alternative:'Если путь закрыт — проверить соседний доступный подход.',orders:[{unit:'Р',to:[1,11]}]},
  {title:'Проверить следующий участок',why:'Приказ следует за новой информацией, а не только за истечением времени.',condition:'Разведка сохранилась, ближайший участок доступен.',alternative:'Обнаружен сильный противник — прекратить продвижение и изменить замысел.',orders:[{unit:'Р',to:[1,7]}]},
  {title:'Подвести основную группу',why:'Силы идут по проверенному подходу; дальнейший поворот требует новой оценки.',condition:'Проход подтверждён наблюдением.',alternative:'При новом контакте — остановиться, уточнить обстановку и выбрать другой путь.',orders:[{unit:'Г',to:[1,12]}]},
 ]},
}
function curriculumVisual(s:CurriculumSkill):VisualLesson{
 const n=Number(s.id.slice(6)),x=n%2?2:7,defensive=[6,8,10,11].includes(s.direction),goal:[number,number]=[x,defensive?14:7]
 const scout=[1,2,3,5,13,14].includes(s.direction),art=s.direction===7||s.direction===8
 const units:VisualUnit[]=[['А','blue','gun',5,18,9],['Г','blue','unit',x,15,32],['Р','blue','unit',x===2?4:5,16,18],['Н','blue','unit',x,13,5],['П','red','unit',x===2?4:5,defensive?12:8,24]]
 const actionUnit=art&&s.direction===8?'А':scout?'Н':'Г'
 const first:[number,number]=art&&s.direction===8?[8,18]:[x,defensive?15:11]
 return {title:s.title,objective:s.action,criterion:s.criterion,units,intent:[[x,16],goal],steps:[
  {title:'Оценить исходную обстановку',why:`На схеме показаны основная группа, наблюдатель, резерв и противник. Задача: ${s.action}`,condition:'Есть наблюдение, необходимое для решения; назначенные силы и ограничения известны.',alternative:'Если сведений недостаточно — сначала уточнить подход. Приказ комбрига сохраняет силу.',orders:[]},
  {title:art&&s.direction===8?'Сменить опасную позицию':scout?'Проверить подход':'Подготовить действие',why:s.action,condition:art&&s.direction===8?'Угроза подтверждена и орудие может двигаться.':'Первый этап выполним; прикрытие и назначенные резервы сохранены.',alternative:'Недоступный этап не выполнять автоматически. Освободить связанное орудие или выбрать другой подход.',orders:[{unit:actionUnit,to:first}]},
  {title:s.title,why:s.action,condition:scout?'Результат наблюдения позволяет ввести главную группу.':'Поддержка готова; обстановка допускает исполнение.',alternative:'При усилении противника дождаться поддержки или изменить следующий этап.',orders:[{unit:'Г',to:goal},{unit:'Р',to:[x===2?3:6,goal[1]+1]}]},
  {title:'Проверить достижение задачи',why:s.criterion,condition:'Результат устойчив и подтверждён реальным состоянием поля.',alternative:'Отданный приказ и совпадение со схемой сами по себе не доказывают освоение. Неудачный вариант возвращается на отработку.',orders:[]},
 ]}
}
export const VISUAL_LESSONS:Record<LessonKind,VisualLesson>=extendLessons(legacyVisuals,curriculumVisual)
export function lessonUnitsAt(lesson:VisualLesson,step:number,fraction=1):VisualUnit[]{
 const units=structuredClone(lesson.units)
 for(let i=0;i<=step;i++)for(const order of lesson.steps[i]?.orders??[]){
  const u=units.find(u=>u[0]===order.unit);if(!u)continue
  const f=i===step?Math.max(0,Math.min(1,fraction)):1,dx=order.to[0]-u[3],dy=order.to[1]-u[4],distance=Math.abs(dx)+Math.abs(dy),travel=distance*f
  u[3]+=Math.sign(dx)*Math.min(Math.abs(dx),travel);u[4]+=Math.sign(dy)*Math.max(0,travel-Math.abs(dx))
 }return units
}
