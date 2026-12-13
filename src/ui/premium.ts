import { PLANNED_CHAPTERS } from '../game/campaign/chapters'
import { getAccessStatus } from '../core/access'
import { campaignDialog } from './campaignDialog'
import { escapeHtml } from './commandUi'
import './campaign.css'

export function showPremium(): void {
  campaignDialog({ title: 'Больше возможностей', eyebrow: 'КОМБАТ · PREMIUM',
    content: `<p>Играйте первые 10 миссий и на первых 5 картах бесплатно. Глава «Путь ротного» также открыта бесплатно на время тестирования. Во время тестирования все повторы и разборы доступны без ограничений и без Premium.</p><p>Просмотры повторов не учитываются и не расходуют квоту. Обычные результаты боя доступны всегда.</p><article class="campaign-chapter"><span>PREMIUM</span><h3>Дополнительные миссии и карты</h3><ul class="premium-access-rules"><li><strong>Миссии:</strong> первые 10 — бесплатно; с 11-й — Premium.</li><li><strong>Карты:</strong> первые 5 — бесплатно; с 6-й — Premium.</li></ul><p class="campaign-small">Новые миссии и карты будут доступны по мере выхода.</p></article><p class="campaign-small">Приём оплаты пока не подключён. Новые платные миссии и карты готовятся.</p><p class="campaign-small">Будущие главы по подписке:</p><ul>${PLANNED_CHAPTERS.map(chapter=>`<li>${chapter.title}</li>`).join('')}</ul>`,
    buttons: [{ text: 'Проверить мой доступ', action: () => {
      void getAccessStatus(true).then(status => campaignDialog({ title: status.premium ? 'Premium активен' : 'Бесплатный доступ', eyebrow: 'КОМБАТ · ДОСТУП', content: `<p>${escapeHtml('Повторы и разборы открыты без ограничений.')}</p>`, buttons: [{ text: 'Понятно', action: () => {} }] }))
        .catch(error => campaignDialog({ title: 'Проверка доступа', content: `<p>${escapeHtml(error.message)}</p>`, buttons: [{ text: 'Повторить', action: showPremium }] }))
    } }, { text: 'Вернуться в игру', secondary: true, action: () => {} }],
  })
}
