-- Acceptance criteria go (owner, 2026-12-15: "remove acceptance criteria panel. If any exist in my
-- data convert to a list"; chose a to-do list, so a ticked criterion stays ticked, and removing the
-- whole feature). Each project with criteria gets a to-do list "Acceptance criteria" on its page
-- (project_id, in the project's folder), with a General group and a Done column; each criterion
-- becomes a card with the same id, text, place number and times. A ticked one is in Done (done on
-- the day it last changed), remembering General. The criteria table goes. Undo history is cleared:
-- its older steps name the criteria table and could not be undone safely any more.

INSERT INTO folders (id, mode, name, parent_id, project_id, created, updated_at)
SELECT substr('pf-' || p.id, 1, 40), p.mode, p.name, NULL, p.id,
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM projects p
WHERE EXISTS (SELECT 1 FROM criteria c WHERE c.project_id = p.id)
  AND NOT EXISTS (SELECT 1 FROM folders f WHERE f.project_id = p.id);

INSERT INTO lists (id, mode, name, kind, project_id, folder_id, show_today, color, ord, created, updated_at)
SELECT substr('ac-' || p.id, 1, 40), p.mode, 'Acceptance criteria', 'todo', p.id,
       (SELECT f.id FROM folders f WHERE f.project_id = p.id LIMIT 1), 0, NULL,
       COALESCE((SELECT MAX(l.ord) FROM lists l WHERE l.mode = p.mode), 0) + 1,
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
FROM projects p
WHERE EXISTS (SELECT 1 FROM criteria c WHERE c.project_id = p.id);

INSERT INTO columns (id, mode, project_id, list_id, name, ord, created, updated_at, is_done)
SELECT substr('acg-' || p.id, 1, 40), p.mode, NULL, substr('ac-' || p.id, 1, 40), 'General', 1,
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 0
FROM projects p
WHERE EXISTS (SELECT 1 FROM criteria c WHERE c.project_id = p.id);

INSERT INTO columns (id, mode, project_id, list_id, name, ord, created, updated_at, is_done)
SELECT substr('acd-' || p.id, 1, 40), p.mode, NULL, substr('ac-' || p.id, 1, 40), 'Done', 2,
       strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), 1
FROM projects p
WHERE EXISTS (SELECT 1 FROM criteria c WHERE c.project_id = p.id);

INSERT INTO tasks (id, mode, project_id, list_id, column_id, title, ord, created, updated_at, done, from_column_id)
SELECT c.id, c.mode, NULL, substr('ac-' || c.project_id, 1, 40),
       substr(CASE WHEN c.done THEN 'acd-' ELSE 'acg-' END || c.project_id, 1, 40),
       c.text, c.ord, c.created, c.updated_at,
       CASE WHEN c.done THEN substr(c.updated_at, 1, 10) ELSE NULL END,
       CASE WHEN c.done THEN substr('acg-' || c.project_id, 1, 40) ELSE NULL END
FROM criteria c
WHERE EXISTS (SELECT 1 FROM projects p WHERE p.id = c.project_id);

DELETE FROM links WHERE from_kind = 'criteria' OR to_kind = 'criteria';

DROP TABLE criteria;

DELETE FROM undo;
