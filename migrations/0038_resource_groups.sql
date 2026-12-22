-- Groups of resources (docs/DECISIONS.md D90): a group is a row with a name and a place, and may
-- sit inside another group. Every name in resources.grp becomes a group at the top level of its
-- project or category, in the order they showed. The old column keeps its values but is not read any more.

CREATE TABLE resource_groups (
  id TEXT PRIMARY KEY,
  mode TEXT NOT NULL,
  name TEXT NOT NULL,
  parent_id TEXT,                        -- NULL = top level
  project_id TEXT,                       -- the owner: a project, or
  category_id TEXT,                      -- a category (shared by its projects)
  ord REAL NOT NULL DEFAULT 0,
  created TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX resource_groups_project ON resource_groups(project_id);
CREATE INDEX resource_groups_category ON resource_groups(category_id);

ALTER TABLE resources ADD COLUMN group_id TEXT;
CREATE INDEX resources_group ON resources(group_id);

INSERT INTO resource_groups (id, mode, name, parent_id, project_id, category_id, ord, created, updated_at)
  SELECT 'rg-' || MIN(id), mode, TRIM(grp), NULL, project_id, CASE WHEN project_id IS NULL THEN category_id END, MIN(ord), MIN(created), MIN(created)
  FROM resources
  WHERE TRIM(COALESCE(grp, '')) <> '' AND (project_id IS NOT NULL OR category_id IS NOT NULL)
  GROUP BY mode, TRIM(grp), project_id, CASE WHEN project_id IS NULL THEN category_id END;

UPDATE resources SET group_id = (
    SELECT g.id FROM resource_groups g
    WHERE g.mode = resources.mode AND g.name = TRIM(resources.grp) AND g.project_id IS resources.project_id
      AND g.category_id IS CASE WHEN resources.project_id IS NULL THEN resources.category_id END)
  WHERE TRIM(COALESCE(grp, '')) <> '';
