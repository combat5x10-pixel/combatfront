import presets from '../src/core/enemy-presets.json' with {type:'json'};
/** One catalog for chat validation and runtime doctrine. Explicit values beat learned weights. */
export const doctrineFields={...presets.fields,decisionMs:{...presets.fields.decisionMs,max:10000},attackPercent:{label:'Доля атаки',min:25,max:75,values:[25,50,75],unit:'%'}};
export function validDoctrineValue(field,value){const f=doctrineFields[field];return !!f&&Number.isInteger(value)&&value>=f.min&&value<=f.max&&(!f.values||f.values.includes(value))}
export function validDoctrine(value){return !!value&&typeof value==='object'&&!Array.isArray(value)&&Object.entries(value).every(([k,v])=>validDoctrineValue(k,v))}
export function applyDoctrineTuning(base,doctrine){const next={...base};for(const key of Object.keys(presets.fields))if(validDoctrineValue(key,doctrine?.[key]))next[key]=doctrine[key];return next}
export function formatDoctrineValue(field,value){const f=doctrineFields[field];return `${Number((value/(f?.scale??1)).toFixed(3))}${f?.unit?' '+f.unit:''}`}

/** Legacy full staff objects contain defaults too; only actual overrides imply an explicit instruction. */
export function explicitEnemyFields(level,difficulty){
 if(level?.explicit)return {staff:[...level.explicit.staff],officers:Object.fromEntries(Object.entries(level.explicit.officers).map(([id,fields])=>[id,[...fields]]))};
 return {staff:Object.keys(level?.staff??{}).filter(k=>presets.fields[k]&&level.staff[k]!==presets.levels[difficulty][k]),officers:Object.fromEntries(Object.entries(level?.officers??{}).map(([id,values])=>[id,Object.keys(values).filter(k=>presets.fields[k])]))};
}

/** Unambiguous artillery safety directives remain executable even if the dialogue proposes no order. */
export function directArtilleryEarlyMove(text){
 const t=String(text).toLowerCase().replace(/ё/g,'е');
 if(/что\s+(?:если|будет)|гипотетич|(?:только|просто)\s+(?:обсуд|разбер)/u.test(t))return null;
 if(!/(артилл|(?<!\p{L})арт[ауы](?!\p{L})|оруди)/u.test(t)||!/(уход|уйти|уходи|смен|меня|перемещ|отход|отвод|увод)/u.test(t))return null;
 if(/(?:только|лишь|исключительно)\s+после\s+(?:первого\s+)?попадани|не\s+(?:уход\w*|перемещ\w*|меня\w*|смен\w*)[^.!?]{0,50}до\s+попадани/u.test(t))return 0;
 if(/до\s+(?:первого\s+)?попадани|не\s+жд(?:ать|и|ите|ем|ут|ет)[^.!?]{0,35}попадани|замеченн[^.!?]{0,25}(?:выстрел|снаряд)|при[^.!?]{0,35}обнаружени/u.test(t))return 1;
 return null;
}
