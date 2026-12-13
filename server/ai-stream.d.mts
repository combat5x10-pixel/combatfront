export function dialogueDraft(text: string): Array<{ officer: string; text: string }>
export function readAIResponse(response: Response, onDraft?: (draft: any) => void): Promise<any>
export function streamDialogue(run: (onDraft: (replies: unknown) => void) => Promise<unknown>, waitUntil?: (promise: Promise<unknown>) => void): Response
