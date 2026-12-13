-- Keep completed battle snapshots/replays untouched while bounding the active
-- room lookup by owner and time instead of scanning the growing archive.
CREATE INDEX IF NOT EXISTS `brigade_rooms_active_owner_time`
ON `brigade_rooms` (`host_uid`, `updated_at`)
WHERE `status` != 'finished';
