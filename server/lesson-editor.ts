import {curriculumSkill} from '../src/game/academy/curriculum'
import {lessonContract,type LessonEdition} from '../src/game/academy/lesson-contract'
import type {AcademyState} from '../src/game/academy/domain'
export function validateLessonEdit(kind:unknown,patch:any){
 if(typeof kind!=='string'||!curriculumSkill(kind)||!patch||typeof patch!=='object'||Array.isArray(patch))throw Object.assign(Error('Укажите урок и изменения его содержания.'),{status:400})
 const clean:Partial<LessonEdition>={}
 for(const [key,value] of Object.entries(patch)){
  if(!['title','purpose','instructions'].includes(key))throw Object.assign(Error('Из чата редактируются название, объяснение и порядок действий. Проверяемые условия зачёта остаются видимыми и неизменными.'),{status:400})
  if(value===null||value===undefined)continue
  if(typeof value!=='string'||!value.trim()||value.length>(key==='title'?120:1800))throw Object.assign(Error('Проверьте длину и содержание правки урока.'),{status:400})
  clean[key as 'title'|'purpose'|'instructions']=value.trim()
 }
 if(!Object.keys(clean).length)throw Object.assign(Error('Правка урока пуста.'),{status:400})
 return {kind,patch:clean}
}
export function editLesson(state:AcademyState,kind:unknown,patch:unknown,now:number){
 const edit=validateLessonEdit(kind,patch),old=state.lessonEditions?.[edit.kind],base=lessonContract(edit.kind,old)
 const edition:LessonEdition={title:base.title,purpose:base.purpose,instructions:base.instructions,...edit.patch,revision:(old?.revision??0)+1,at:now}
 state.lessonEditions??={};state.lessonEditions[edit.kind]=edition
 return `Урок «${edition.title}» обновлён. Объяснение: ${edition.purpose}\nПорядок действий: ${edition.instructions}\nЗачёт по движку: ${base.criterion}\nНовые попытки получат это содержание; начатые попытки и их результаты сохранены.`
}
