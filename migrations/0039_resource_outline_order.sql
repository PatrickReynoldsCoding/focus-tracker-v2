-- Resources and groups of a level now share one order (docs/DECISIONS.md D91). Groups were drawn
-- below the resources: put their numbers after the resources' so that nothing moves on screen.
UPDATE resource_groups SET ord = ord + 1000 + COALESCE((
    SELECT MAX(r.ord) FROM resources r
    WHERE r.mode = resource_groups.mode AND r.group_id IS resource_groups.parent_id AND r.project_id IS resource_groups.project_id
      AND (r.project_id IS NOT NULL OR r.category_id IS resource_groups.category_id)), 0);
