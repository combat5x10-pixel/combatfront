CREATE TABLE tactical_map_publications (
  uid TEXT NOT NULL,
  map_id TEXT NOT NULL,
  name TEXT NOT NULL,
  recipe TEXT NOT NULL,
  PRIMARY KEY (uid, map_id)
);
