import {GAME_LOCALES,normalizeGameLocale,withGameLocale,hasGameLocale} from '../shared/language.mjs';

// One small preference row per authenticated player. Never rewrite the game
// profile, conversation, battle archive or another player's settings.
export async function readPlayerLanguage(db,uid){
 const row=await db.prepare('SELECT locale FROM player_language_preferences WHERE uid=?').bind(uid).first();
 return normalizeGameLocale(row?.locale);
}
export async function savePlayerLanguage(db,uid,locale,now=Date.now()){
 if(!GAME_LOCALES.includes(locale))throw Object.assign(Error('Choose a supported game language.'),{status:400});
 await db.prepare('INSERT INTO player_language_preferences(uid,locale,updated_at) VALUES (?,?,?) ON CONFLICT(uid) DO UPDATE SET locale=excluded.locale,updated_at=excluded.updated_at').bind(uid,locale,now).run();
 return locale;
}
export async function withPlayerLanguage(env,db,uid){
 // An active browser's explicit selection wins immediately. Background jobs
 // have no browser header and load the persisted owner preference instead.
 if(hasGameLocale(env))return env;
 return withGameLocale(env,await readPlayerLanguage(db,uid));
}
