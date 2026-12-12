-- Notebooks (DECISIONS D75): a notebook is a folder of kind 'notebook'; its pages are the files in
-- it, so a file is in one notebook at most and a notebook in a project's folder belongs to that
-- project. folders.meta holds what a kind needs (a notebook's cover, stack and page order).
-- Stacks group notebooks; shelf rows put other notebooks on a project's shelf. Additive.
ALTER TABLE folders ADD COLUMN kind TEXT;
ALTER TABLE folders ADD COLUMN meta TEXT;
CREATE TABLE notebook_stacks (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  name TEXT NOT NULL,
  ord REAL NOT NULL DEFAULT 0,
  created TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX notebook_stacks_mode ON notebook_stacks(mode, ord);
CREATE TABLE notebook_shelves (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  project_id TEXT NOT NULL,
  notebook_id TEXT NOT NULL,
  ord REAL NOT NULL DEFAULT 0,
  created TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX notebook_shelves_project ON notebook_shelves(project_id, ord);
CREATE INDEX notebook_shelves_mode ON notebook_shelves(mode);
