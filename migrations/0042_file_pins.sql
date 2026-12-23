-- Pinned files (docs/DECISIONS.md D101): one row per pinned file of a profile. Additive only.
--   kind       the kind of row the file is, as in tag_links (lists, whiteboards, drawings,
--              resources, project-notes)
--   target_id  its id (a project's notes: the project's)
CREATE TABLE file_pins (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  kind TEXT NOT NULL,
  target_id TEXT NOT NULL,
  created TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX file_pins_target ON file_pins(mode, kind, target_id);
