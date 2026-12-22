// A project's menu on the Projects tab (D95): a right click or a hold on its row.
import { useState } from 'preact/hooks';
import { change, optimistic, patch, put } from '../../core/api';
import type { MenuSpot } from '../../core/item-menu';
import { Menu, MenuItem, SubMenu } from '../../core/menu';
import { NameDialog } from '../../core/name-dialog';

type MenuProject = { id: string; name: string; category_id: string | null; status: string };

export const STATUSES = ['active', 'paused', 'done', 'dropped'];

export function useProjectMenu(cats: { id: string; label: string }[], show: (id: string, fields: Partial<MenuProject>) => void) {
  const [spot, setSpot] = useState<{ at: MenuSpot; project: MenuProject } | null>(null);
  const [renaming, setRenaming] = useState<MenuProject | null>(null);
  const save = (project: MenuProject, fields: Partial<MenuProject>, said: string) =>
    void optimistic(
      () => {
        show(project.id, fields);
        return () => show(project.id, project);
      },
      () => patch(`/projects/${project.id}`, fields),
      said,
    );
  const project = spot?.project;
  const menu = (
    <>
      {spot && project && (
        <Menu anchor={spot.at.el} at={spot.at} label={`Options for ${project.name}`} onClose={() => setSpot(null)}>
          <MenuItem icon="↗" href={`#/p/${project.id}`}>
            Open
          </MenuItem>
          {project.status === 'active' && (
            <MenuItem icon="◎" onClick={() => void change(() => put('/focus', { project_id: project.id }), `Focus: ${project.name}`)}>
              Make today’s focus
            </MenuItem>
          )}
          <MenuItem icon="✎" onClick={() => setRenaming(project)}>
            Rename
          </MenuItem>
          <SubMenu icon="◐" label="Status…">
            {STATUSES.map((status) => (
              <MenuItem key={status} checked={project.status === status} onClick={() => project.status !== status && save(project, { status }, `${project.name}: ${status}`)}>
                {status}
              </MenuItem>
            ))}
          </SubMenu>
          <SubMenu icon="▦" label="Category…">
            {[{ id: null, label: 'No category' }, ...cats].map((c) => (
              <MenuItem key={c.id ?? ''} checked={(project.category_id ?? null) === c.id} onClick={() => project.category_id !== c.id && save(project, { category_id: c.id }, `${project.name}: ${c.label}`)}>
                {c.label}
              </MenuItem>
            ))}
          </SubMenu>
        </Menu>
      )}
      {renaming && <NameDialog title="Rename project" initial={renaming.name} action="Save" onSave={(name) => save(renaming, { name }, 'Project renamed')} onClose={() => setRenaming(null)} />}
    </>
  );
  return { menu, openFor: (project: MenuProject) => (at: MenuSpot) => setSpot({ at, project }) };
}
