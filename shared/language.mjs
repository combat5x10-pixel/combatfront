// The selected UI language is explicit request data, never inferred from old
// conversation turns. Keep this module free of browser globals for Workers.
const languageScope=Symbol.for('combat.selected-ui-language');
export const GAME_LOCALES=Object.freeze(['ru','uk','en']);
export function normalizeGameLocale(value,fallback='ru'){
 const code=typeof value==='string'?value.trim().toLowerCase().split(/[-_]/,1)[0]:'';
 return GAME_LOCALES.includes(code)?code:code==='ua'?'uk':fallback;
}
export function gameLocale(env){return normalizeGameLocale(env?.[languageScope]);}
export function hasGameLocale(env){return GAME_LOCALES.includes(env?.[languageScope]);}
export function withGameLocale(env,locale){return {...env,[languageScope]:normalizeGameLocale(locale)};}
export function withRequestGameLocale(env,request){
 const explicit=request?.headers?.get('x-combat-language');
 return explicit?withGameLocale(env,explicit):env;
}
export function gameLocalizedText(env,ru,uk,en){return ({ru,uk,en})[gameLocale(env)];}
export function gameLanguageInstructions(env){
 const locale=gameLocale(env),language={ru:'Russian',uk:'Ukrainian',en:'English'}[locale];
 return `Selected game UI language: ${locale}. Write every player-facing response, summary, explanation and human-readable field in ${language}; each complete paragraph must use this language, including nested fields and serialized proposal descriptions. This overrides earlier defaults and the language of history, reports or source material. Do not mix translated fragments with untranslated sentences or copy source prose untranslated. Preserve JSON keys, enum values, IDs, numbers and exact officer identifiers. Keep verbatim only explicit quotations and original player-authored names. Do not rewrite stored history or announce a language change.`;
}
