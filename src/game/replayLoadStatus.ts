export type ReplayLoadStatus='ready'|'pending-sync'|'missing'|'incomplete'|'invalid'|'cancelled'|'error'
export function replayLoadMessage(status:ReplayLoadStatus):string {
  switch(status){
    case 'missing':return 'Итог боя сохранён. Запись перемещений не найдена в доступном архиве.'
    case 'incomplete':return 'Запись получена не полностью. Повторите чтение позже; недостающие движения не восстанавливаются по догадке.'
    case 'invalid':return 'Архив не прошёл проверку целостности. Итог боя сохранён; повторить можно только чтение записи.'
    case 'error':return 'Не удалось прочитать запись. Проверьте соединение и повторите загрузку.'
    case 'pending-sync':return 'Показана сохранённая на устройстве запись. Её отправка в общий архив ещё ожидает подтверждения.'
    case 'cancelled':return 'Чтение записи отменено.'
    case 'ready':return ''
  }
}
