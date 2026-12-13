CREATE TABLE IF NOT EXISTS messenger_read_receipts (
  uid TEXT NOT NULL,
  thread TEXT NOT NULL,
  at INTEGER NOT NULL,
  message_id TEXT NOT NULL,
  PRIMARY KEY (uid, thread)
);
