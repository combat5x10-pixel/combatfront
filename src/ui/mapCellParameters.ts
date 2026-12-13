import { setTileOverrides, tileParameters, TILE_PARAMETER_LIMITS, type EditorMap, type TileOverrides } from '../core/maps/mapWorkshop'
import { escapeHtml } from './commandUi'

type Part = 'layers' | 'effects' | 'composition' | 'knowledge'
type Field = {
  key:string; label:string; part?:Part; choices?:Record<string,string>
  range?:readonly number[]; scale?:number
}
type Group = {name:string; fields:Field[]}
const protection = {none:'Нет',light:'Лёгкая',strong:'Сильная'}
const stage = {briefing:'На брифинге',observed:'После наблюдения',entered:'После входа',debrief:'После боя'}
const knowledgeNames = {
  elevation:'Высота',surface:'Грунт',vegetation:'Растительность',structures:'Строения',water:'Вода',road:'Дорога',
  passability:'Проходимость',cover:'Укрытие',concealment:'Маскировка',movement:'Скорость',observation:'Обзор',communications:'Связь',
}
const groups:Group[] = [
  {name:'Местность', fields:[
    {key:'label',label:'Название клетки'},
    {key:'elevationM',label:'Высота, м',range:TILE_PARAMETER_LIMITS.elevationM},
    {key:'relief',label:'Рельеф',choices:{plain:'Равнина',slope:'Склон',ridge:'Гребень',gully:'Овраг','spoil-tip':'Террикон',pit:'Котловина',floodplain:'Пойма',water:'Водоём',undetermined:'Не определён'}},
    {part:'layers',key:'passable',label:'Проходимость',choices:{true:'Открыта',false:'Закрыта'}},
    {part:'layers',key:'surface',label:'Грунт',choices:{firm:'Твёрдый',soft:'Мягкий',waterlogged:'Переувлажнённый',rough:'Неровный'}},
    {part:'layers',key:'vegetation',label:'Растительность',choices:{none:'Нет',sparse:'Редкая',forest:'Лес'}},
    {part:'layers',key:'structures',label:'Строения',choices:{none:'Нет',ruins:'Руины',buildings:'Застройка',industrial:'Промышленные'}},
    {part:'layers',key:'road',label:'Дорога',choices:{none:'Нет',road:'Есть'}},
    {part:'layers',key:'water',label:'Вода',choices:{none:'Нет',wetland:'Болото',river:'Река',pond:'Озеро или пруд'}},
  ]},
  {name:'Игровые показатели',fields:[
    {part:'layers',key:'cover',label:'Укрытие',choices:protection},
    {part:'layers',key:'concealment',label:'Маскировка',choices:protection},
    {part:'layers',key:'observation',label:'Обзор',choices:{restricted:'Ограничен',normal:'Обычный',extended:'Расширен'}},
    {part:'layers',key:'communications',label:'Связь',choices:{restricted:'Ограничена',normal:'Обычная',advantaged:'Улучшена'}},
    {part:'effects',key:'movement',label:'Скорость движения, %',range:TILE_PARAMETER_LIMITS.movement,scale:100},
    {part:'effects',key:'directDamage',label:'Получаемый прямой урон, %',range:TILE_PARAMETER_LIMITS.directDamage,scale:100},
    {part:'effects',key:'artilleryDamage',label:'Получаемый артиллерийский урон, %',range:TILE_PARAMETER_LIMITS.artilleryDamage,scale:100},
    {part:'effects',key:'obstructionM',label:'Высота препятствия, м',range:TILE_PARAMETER_LIMITS.obstructionM},
    {part:'effects',key:'construction',label:'Время строительства, %',range:TILE_PARAMETER_LIMITS.construction,scale:100},
  ]},
  {name:'Состав клетки',fields:Object.entries({forest:'Лес',buildings:'Застройка',wet:'Влажные участки',rough:'Неровный грунт',road:'Дорога'})
    .map(([key,label])=>({part:'composition',key,label:label+', %',range:TILE_PARAMETER_LIMITS.composition,scale:100}))},
  {name:'Когда игрок узнаёт свойства',fields:Object.entries(knowledgeNames)
    .map(([key,label])=>({part:'knowledge',key,label,choices:stage}))},
]

const fieldId=(f:Field)=>f.part?f.part+'-'+f.key:f.key
const fields=new Map(groups.flatMap(group=>group.fields).map(f=>[fieldId(f),f]))
function value(settings:TileOverrides|undefined,field:Field):unknown {
  const section=field.part?settings?.[field.part]:settings
  return section && Object.prototype.hasOwnProperty.call(section,field.key)?Reflect.get(section,field.key):undefined
}
function printed(field:Field,raw:unknown) {
  if(typeof raw==='number')return String(Number((raw*(field.scale??1)).toFixed(5)))
  return String(raw??'')
}

export function cellParameterForm(map:EditorMap,indices:readonly number[],storedAt=(i:number)=>map.cells[i].overrides) {
  const effective=indices.map(i=>tileParameters(map,i))
  function row(field:Field) {
    const id=fieldId(field),settings=indices.map(i=>value(storedAt(i),field))
    const same=settings.every(v=>v===settings[0])
    const stored=same?printed(field,settings[0]):''
    const calculated=effective.map(record=>value(record,field))
    const display=printed(field,calculated[0])
    const auto=calculated.every(v=>v===calculated[0])?(field.choices?.[display]??display):'разные значения'
    const placeholder=same?'Авто · '+auto:'Разные значения'
    const inputId='me-param-'+id,attrs=' id="'+inputId+'" class="me-input" data-param="'+id+'"'
    let control:string
    if(field.choices){
      // A mixed selection is left untouched unless the player chooses a value.
      control='<select'+attrs+'>'+(!same?'<option value="@mixed" selected disabled>Разные значения</option>':'')+
        '<option value=""'+(same&&!stored?' selected':'')+'>'+escapeHtml(same&&!stored?placeholder:'Авто')+'</option>'+
        Object.entries(field.choices).map(([k,name])=>'<option value="'+k+'"'+(same&&stored===k?' selected':'')+'>'+name+'</option>').join('')+'</select>'
    }else{
      const scale=field.scale??1
      const constraints=field.range?' type="number" step="any" min="'+field.range[0]*scale+'" max="'+field.range[1]*scale+'"':' type="text" maxlength="100"'
      control='<input'+attrs+constraints+' value="'+escapeHtml(stored)+'" placeholder="'+escapeHtml(placeholder)+'">'
      if(settings.some(v=>v!==undefined))control+='<button type="button" class="me-secondary" data-me="auto-param" data-param-id="'+id+'" aria-label="Авто · '+field.label+'">Авто</button>'
    }
    return '<div class="me-param-row"><label for="'+inputId+'">'+field.label+'</label><div>'+control+'</div></div>'
  }
  return groups.map((group,i)=>'<details class="me-param-group"'+(!i?' open':'')+'><summary>'+group.name+'</summary>'+group.fields.map(row).join('')+'</details>').join('')
}

/** Merge only the fields touched in this form, independently for each cell. */
export function applyCellParameters(map:EditorMap,indices:readonly number[],edits:ReadonlyMap<string,string>) {
  let next=map
  for(const index of indices) {
    next=setTileOverrides(next,[index],editedCellOverrides(map.cells[index].overrides,edits))
  }
  return next
}

export function editedCellOverrides(original:TileOverrides|undefined, edits:ReadonlyMap<string,string>):TileOverrides {
  const settings:TileOverrides=structuredClone(original??{})
  for(const [id,raw] of edits){
    const f=fields.get(id)
    if(!f || raw==='@mixed')continue
    const section=f.part?(settings[f.part]??={}):settings
    if(raw.trim()===''){
      Reflect.deleteProperty(section,f.key)
      if(f.part&&!Object.keys(section).length)delete settings[f.part]
    }else{
      const parsed=f.range?Number(raw)/(f.scale??1):f.key==='passable'?raw==='true':raw.trim()
      Reflect.set(section,f.key,parsed)
    }
  }
  return settings
}
