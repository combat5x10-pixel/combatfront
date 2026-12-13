import {MapArtReviewError,type MapArtReviewProgress} from '../game/mapArt'

type ReviewState=MapArtReviewProgress|{state:'failed';error:unknown}|{state:'completed';message:string}
type Status=Pick<HTMLElement,'textContent'>
type Acceptance=Pick<HTMLButtonElement,'disabled'|'textContent'>

export function canRetryMapArtReview(error:unknown):boolean {
  return error instanceof MapArtReviewError && error.canRetryReview===true
}

// Completed quality reviews are advisory, including negative verdicts.
// Wait only for the actual cell data, never for a positive quality verdict.
export function updateMapArtReviewStatus(status:Status,accept:Acceptance,review:ReviewState):void {
  accept.disabled=review.state!=='completed'
  accept.textContent=review.state==='completed'?'Принять к бою':review.state==='failed'?'Проверка не завершена':'Ожидаем проверки'
  if(review.state!=='failed'){
    status.textContent=review.message
    return
  }
  const message=review.error instanceof Error?review.error.message:''
  status.textContent=review.error instanceof TypeError || /load failed|failed to fetch|network(?: request)? (?:failed|error)/i.test(message)
    ? 'Связь с проверкой прервалась. Проверьте состояние сохранённого снимка.'
    : 'Проверка не завершена.'+(message?' '+message:' Проверьте состояние сохранённого снимка.')
}
