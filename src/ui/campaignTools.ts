import { ALL_MISSION_IDS, isMissionId } from '../game/campaign/catalog'
interface PageTool {
  name: string
  description: string
  inputSchema: object
  annotations: { readOnlyHint: boolean; untrustedContentHint: boolean }
  execute: (input: unknown) => unknown
}

export function registerCampaignTools(actions: { overview: () => unknown; openBriefing: (id: string) => void; isPlayable?: (id:string) => boolean }): () => void {
  const context = (document as Document & { modelContext?: {
    registerTool: (tool: PageTool, options: { signal: AbortSignal }) => void | Promise<void>
  } }).modelContext
  if (!context?.registerTool) return () => {}
  const lifecycle = new AbortController()
  const tools: PageTool[] = [
    { name: 'get_campaign_progress', description: 'Read the visible campaign progress, selected mission and which mission can be resumed. Does not reveal hidden enemy plans.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, untrustedContentHint: false },
      execute(input) {
        if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length) throw new Error('Expected an empty object')
        return actions.overview()
      } },
    { name: 'open_campaign_briefing', description: 'Select a campaign mission and open its visible briefing. Missions unlock sequentially; each chapter has ten visible briefings. Does not start a battle.',
      inputSchema: { type: 'object', properties: { missionId: { type: 'string', enum: ALL_MISSION_IDS } }, required: ['missionId'], additionalProperties: false },
      annotations: { readOnlyHint: false, untrustedContentHint: false },
      execute(input) {
        const value = input as { missionId?: unknown } | null
        if (!value || typeof value.missionId !== 'string' || !isMissionId(value.missionId) || Object.keys(value).length !== 1) throw new Error('Expected missionId 01–10')
        actions.openBriefing(value.missionId)
        return { selectedMission: value.missionId, briefingOpen: true, playable: actions.isPlayable?.(value.missionId) ?? value.missionId === '01' }
      } },
  ]
  for (const tool of tools) {
    try { void Promise.resolve(context.registerTool(tool, { signal: lifecycle.signal })).catch(error => console.warn('[campaign] Tool registration unavailable', error)) }
    catch (error) { console.warn('[campaign] Tool registration unavailable', error) }
  }
  return () => lifecycle.abort()
}
