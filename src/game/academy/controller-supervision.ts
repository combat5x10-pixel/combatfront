import type {BotCtx} from '../../core/mechanics/mechanic1/bot'

/** Small read-only receipt for the Academy, distinct from a learned-policy
 * certificate or match result. Never expose the controller's position memory. */
export function controllerSupervision(bot:BotCtx,seconds:number){
 const memory=bot.endgameRecovery
 if(!memory)return null
 return {
  lastProgressAt:memory.lastProgressAt,
  idleSeconds:Math.max(0,seconds-memory.lastProgressAt),
  detectedAt:memory.firstDetectedAt??null,
  attempts:memory.attempts,
  acceptedOrders:memory.acceptedOrders,
  lastAttemptAt:memory.lastAttemptAt??null,
  lastOrderAt:memory.lastOrderAt??null,
  lastMovementAt:memory.lastMovementAt??null,
  movementAfterOrder:memory.lastOrderAt!==undefined&&memory.lastMovementAt!==undefined&&memory.lastMovementAt>memory.lastOrderAt,
  reason:memory.reason??null,
 }
}
export type ControllerSupervision=NonNullable<ReturnType<typeof controllerSupervision>>
