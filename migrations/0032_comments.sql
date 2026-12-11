-- Comments (DECISIONS D73): a to-do can have a thread of dated comments, beside its one note.
-- A table of their own, so nothing that reads cards ever sees them. Additive: nothing existing changes.
CREATE TABLE comments (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  task_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX comments_task ON comments(task_id, created);
CREATE INDEX comments_mode ON comments(mode);
