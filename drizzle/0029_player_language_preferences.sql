CREATE TABLE player_language_preferences (
  uid TEXT PRIMARY KEY NOT NULL,
  locale TEXT NOT NULL CHECK (locale IN ('ru', 'uk', 'en')),
  updated_at INTEGER NOT NULL
);
