-- Drawings (DECISIONS D99): a file type of its own for a notebook's full spreads, which were notes,
-- lists, to-dos or whiteboards with a look. What is drawn stays in page_layers.
-- Every full spread that is a note with nothing written in it, not on Today and not linked to
-- anything, becomes a drawing with the same id, name (but "Page 3" is now "Drawing 3", as a drawing
-- has no page number), place, paper, tags and ink. A full spread with
-- writing on it stays what it is. The undo steps that name a note that went are dropped: undoing
-- one would bring the note back beside its drawing.
CREATE TABLE drawings (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  name TEXT NOT NULL,
  project_id TEXT,
  folder_id TEXT,
  ord REAL NOT NULL DEFAULT 0,
  created TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX drawings_mode ON drawings(mode, ord);
CREATE INDEX drawings_folder ON drawings(folder_id);

INSERT INTO drawings (id, mode, name, project_id, folder_id, ord, created, updated_at)
SELECT l.id, l.mode,
       CASE WHEN l.name GLOB 'Page [0-9]*' AND substr(l.name, 6) NOT GLOB '*[^0-9]*' THEN 'Drawing ' || substr(l.name, 6) ELSE l.name END,
       l.project_id, l.folder_id, l.ord, l.created, l.updated_at
FROM lists l JOIN folders f ON f.id = l.folder_id AND f.mode = l.mode AND f.kind = 'notebook'
WHERE l.kind = 'note' AND l.show_today = 0
  AND json_valid(f.meta) AND json_extract(f.meta, '$.looks."note:' || l.id || '".spread') = 1
  AND NOT EXISTS (SELECT 1 FROM notes n WHERE n.list_id = l.id AND trim(n.body, ' ' || char(9) || char(10) || char(13)) != '')
  AND NOT EXISTS (SELECT 1 FROM links k WHERE k.from_id = l.id OR k.to_id = l.id);

UPDATE page_layers SET file_type = 'drawings' WHERE file_type = 'lists' AND file_id IN (SELECT id FROM drawings);

UPDATE tag_links SET kind = 'drawings' WHERE kind = 'lists' AND target_id IN (SELECT id FROM drawings);

-- "note:<id>" becomes "drawing:<id>" in the notebook's order, looks and ribbon, one drawing at a time.
WITH RECURSIVE
  numbered AS (SELECT id, folder_id, row_number() OVER (PARTITION BY folder_id ORDER BY id) AS n FROM drawings),
  renamed(folder_id, n, meta) AS (
    SELECT f.id, 0, f.meta FROM folders f WHERE f.id IN (SELECT folder_id FROM drawings)
    UNION ALL
    SELECT r.folder_id, d.n, replace(r.meta, '"note:' || d.id || '"', '"drawing:' || d.id || '"')
    FROM renamed r JOIN numbered d ON d.folder_id = r.folder_id AND d.n = r.n + 1
  )
UPDATE folders SET meta = (SELECT r.meta FROM renamed r WHERE r.folder_id = folders.id ORDER BY r.n DESC LIMIT 1)
WHERE id IN (SELECT folder_id FROM drawings);

DELETE FROM undo WHERE batch IN (SELECT batch FROM undo WHERE row_id IN (SELECT id FROM drawings));

DELETE FROM notes WHERE list_id IN (SELECT id FROM drawings);

DELETE FROM lists WHERE id IN (SELECT id FROM drawings);
