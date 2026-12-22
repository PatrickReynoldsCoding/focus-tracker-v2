// Resources: links, Google Drive items (with their icons), phone numbers, emails and text kept
// with a project, plus the resources a category shares with all its projects.
// Registers the project page's 'resources' panel (it replaces the plain list that used to sit in
// features/projects) and a panel on the Projects tab for the shared ones.
import './resources.css';
import { useEffect, useRef, useState } from 'preact/hooks';
import { registerPanel, type ProjectPanelProps, type ProjectsPanelProps } from '../../core/registry';
import { useData } from '../../core/ui';
import type { SetStore } from './actions';
import type { Resource } from './model';
import { ResourceBlock } from './ResourceBlock';
import type { Group } from './tree';

type Category = { id: string; label: string };

/** Resources shared by a category: loaded on their own, edited in place. */
function Shared({ category, empty }: { category: string; empty?: string }) {
  const { data, setData } = useData<Resource[]>(`/resources?category_id=${category}&project_id=&limit=2000`);
  const { data: groups, setData: setGroups, error } = useData<Group[]>(`/resource_groups?category_id=${category}&project_id=&limit=2000`);
  const store = { items: data ?? [], groups: groups ?? [] };
  const latest = useRef(store);
  latest.current = store;
  if (!data || (!groups && !error)) return <p class="muted small">Loading…</p>;
  const setStore: SetStore = (fn) => {
    const next = fn(latest.current);
    latest.current = next;
    setData(() => next.items);
    setGroups(() => next.groups);
  };
  return <ResourceBlock store={store} setStore={setStore} owner={{ category_id: category }} empty={empty} />;
}

function ProjectResources({ project, setProject }: ProjectPanelProps) {
  const { data: cats } = useData<Category[]>('/categories');
  const catName = cats?.find((c) => c.id === project.category_id)?.label;
  const items: Resource[] = project.resources;
  const setStore: SetStore = (fn) =>
    setProject((p: any) => {
      const next = fn({ items: p.resources, groups: p.resource_groups ?? [] });
      return { ...p, resources: next.items, resource_groups: next.groups };
    });
  return (
    <section class="card resources-card">
      <div class="card-head">
        <h2>Resources</h2>
        <span class="muted">{items.length || ''}</span>
      </div>
      <ResourceBlock
        store={{ items, groups: project.resource_groups ?? [] }}
        setStore={setStore}
        owner={{ project_id: project.id }}
        empty="Links, Google Docs, phone numbers and notes for this project."
      />
      {project.category_id && (
        <div class="res-shared">
          <h3 class="res-shared-head">Shared with {catName ? `all ${catName} projects` : 'this category'}</h3>
          <Shared category={project.category_id} empty="Nothing shared yet. Add shared resources on the Projects tab, or here." />
        </div>
      )}
    </section>
  );
}

function SharedPanel({ category }: ProjectsPanelProps) {
  const { data: cats } = useData<Category[]>('/categories');
  const [sel, setSel] = useState(category);
  useEffect(() => setSel(category), [category]);
  if (!cats?.length) return null;
  const chosen = cats.find((c) => c.id === sel)?.id ?? cats[0].id;
  return (
    <section class="card resources-card">
      <div class="card-head">
        <h2>Shared resources</h2>
        <select class="res-cat" value={chosen} onChange={(e) => setSel((e.target as HTMLSelectElement).value)} aria-label="Category">
          {cats.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
      <p class="muted small">Shown on every project in this category, under its own resources.</p>
      <Shared key={chosen} category={chosen} empty="No shared resources for this category yet." />
    </section>
  );
}

registerPanel('project', { id: 'resources', icon: '📎', title: 'Resources', description: 'Links and files for this project.', drawnBy: 'resources/index.tsx#ProjectResources', order: 40, render: (p) => <ProjectResources {...p} /> });
registerPanel('projects', { id: 'shared-resources', order: 10, render: (p) => <SharedPanel {...p} /> });
