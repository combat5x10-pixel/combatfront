// One global reset requested on 2 November 2026. Never use first-visit time:
// that would discard real messages delivered while a player was away.
export const INBOX_RESET_AT = Date.parse('2026-11-02T13:48:06Z');
export const playerMatchNoticeKey = (season, completed) => `player-match-ready:${season}:${completed}:inbox-v2`;
export function inboxReadFloor(receipt) {
 return receipt && receipt.at > INBOX_RESET_AT ? receipt : {at: INBOX_RESET_AT, id: '\uffff'};
}
