-- Notebook page layers (DECISIONS D79): what is drawn and stuck on a page (pen and highlighter
-- strokes, sticky notes, photos), one row per file. file_type is the kind of row the file is
-- (lists, whiteboards, resources: the same for a note, list or to-do whatever its kind), file_id
-- its id. data is the layer JSON, at most 1.8 MB. Saving a layer is not undoable; deleting the
-- file deletes its layer in the same undo step. Additive.
CREATE TABLE page_layers (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  file_type TEXT NOT NULL,
  file_id TEXT NOT NULL,
  data TEXT NOT NULL,
  created TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX page_layers_file ON page_layers(mode, file_type, file_id);
