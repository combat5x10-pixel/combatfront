export const brigadeSpeedChoices = [1, .75, .5] as const
export type BrigadeSpeedChoice = typeof brigadeSpeedChoices[number]
/** Quarter speed remains readable only in historical battles and recordings. */
export type BrigadeGameSpeed = BrigadeSpeedChoice | .25
export interface BrigadeSpeedConfig { gameSpeed?: BrigadeGameSpeed; speedRules?: 2 }

export function validBrigadeSpeedConfig(config: { gameSpeed?: unknown; speedRules?: unknown }): boolean {
 const speed = config.gameSpeed === undefined ? 1 : config.gameSpeed
 return config.speedRules === 2 ? speed === 1 || speed === .75 || speed === .5
  : config.speedRules === undefined && (speed === 1 || speed === .5 || speed === .25)
}

/** Old battles omit the setting and retain their original simulation pace. */
export function brigadeGameSpeed(config: { gameSpeed?: unknown; speedRules?: unknown }): BrigadeGameSpeed {
 const speed = config.gameSpeed === undefined ? 1 : config.gameSpeed
 if (!validBrigadeSpeedConfig(config)) throw new Error('Неверная скорость игры')
 return speed as BrigadeGameSpeed
}

/** Off-field reserves slow less than tactical action, in real-time proportions. */
export function brigadeReserveSpeed(config: { gameSpeed?: unknown; speedRules?: unknown }): number {
 const speed = brigadeGameSpeed(config)
 return speed === .25 ? .5 : speed === .5 ? .75 : speed === .75 ? .9 : 1
}
