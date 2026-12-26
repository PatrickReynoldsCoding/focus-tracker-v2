// On a list's page: how it shows on Today (full list, or one at a time) and which project it
// is linked to. On a project's page: each list linked to it, as a panel of its own.

import type { VNode } from 'preact';
import { useState } from 'preact/hooks';
import { change, patch, say } from '../../core/api';
import { useFlag } from '../../core/features';
import { FileFieldAddons, type PanelDef, type PanelVariant, type ProjectPanelProps } from '../../core/registry';
import { useData } from '../../core/ui';
import { ListPanel, listVariant, type FullList, type SetList } from './ListBody';
import { NotePanel } from './OnToday';

type ListPage = { id: string; name: string; kind: 'list' | 'todo' | 'note'; project_id: string | null; display: 'full' | 'one'; seconds: number };

export function ListSettings({ list, setList }: { list: ListPage; setList: (fn: (l: any) => any) => void }) {
  const oneFlag = useFlag('list-one-at-a-time');
  const { data: projects } = useData<{ id: string; name: string; status: string }[]>('/projects');
  const [secs, setSecs] = useState<string | null>(null);
  const save = (f: Partial<ListPage>) => {
    setList((d) => ({ ...d, ...f }));
    change(() => patch(`/lists/${list.id}`, f));
  };
  const commitSeconds = () => {
    const n = Number(secs);
    setSecs(null);
    if (!Number.isInteger(n) || n < 5 || n > 3600) return say('Seconds must be a whole number from 5 to 3600', 'error');
    if (n !== list.seconds) save({ seconds: n });
  };
  const oneAtATime = oneFlag && list.kind !== 'note';
  const linked = projects?.find((p) => p.id === list.project_id);
  const linkedSelect = (
    <div class="tp-linked">
      <label>
        Linked project
        <select value={list.project_id ?? ''} onChange={(e) => save({ project_id: (e.target as HTMLSelectElement).value || null })}>
          <option value="">None</option>
          {(projects ?? [])
            .filter((p) => p.status === 'active' || p.id === list.project_id)
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
        </select>
        <span class="muted small">A linked {list.kind === 'note' ? 'note' : 'list'} also shows on that project’s page.</span>
      </label>
      <FileFieldAddons file={{ type: list.kind, id: list.id, name: list.name }} />
    </div>
  );
  // Only the project link applies (a note, or one-at-a-time is off): show it as a plain card, not a collapsed one that looks empty.
  if (!oneAtATime) return <section class="card tp-settings">{linkedSelect}</section>;
  return (
    <details class="card tp-settings">
      <summary>
        List settings <span class="muted small">{[linked && `linked to ${linked.name}`, list.display === 'one' && 'one at a time'].filter(Boolean).join(' · ')}</span>
      </summary>
      <div class="stack">
        {linkedSelect}
        {oneAtATime && (
          <>
            <label>
              Display
              <select value={list.display} onChange={(e) => save({ display: (e.target as HTMLSelectElement).value as 'full' | 'one' })}>
                <option value="full">Full list</option>
                <option value="one">One at a time</option>
              </select>
            </label>
            {list.display === 'one' && (
              <label>
                Seconds before the next one (5 to 3600)
                <input
                  type="number"
                  min={5}
                  max={3600}
                  step={1}
                  inputMode="numeric"
                  value={secs ?? String(list.seconds)}
                  onInput={(e) => setSecs((e.target as HTMLInputElement).value)}
                  onBlur={() => secs !== null && commitSeconds()}
                  onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                />
                <span class="muted small">Shows a random item as a quote card, with its note under it. No repeats until all were shown.</span>
              </label>
            )}
          </>
        )}
      </div>
    </details>
  );
}

/** The project's ✎ Notes panel (the project page's `notes`): the same NotePanel as a project's notes on Today. */
export function ProjectNotes({ project, setProject }: ProjectPanelProps) {
  return (
    <NotePanel
      here
      n={{ type: 'note', key: `project:${project.id}`, name: project.name, kind: 'project', project_id: project.id, color: null, body: project.notes }}
      setBody={(notes) => setProject((p: any) => ({ ...p, notes }))}
    />
  );
}

/** A linked list on its project's page: the same panel as on Today. A note linked to the project is no
 *  longer a panel of its own (D72); a saved window or place naming one shows the project's ✎ Notes. */
function LinkedList({ id, props }: { id: string; props: ProjectPanelProps }) {
  const { data, setData } = useData<Omit<FullList, 'kind'> & { kind: string }>(`/lists/${id}/full`);
  if (!data) return null;
  if (data.kind === 'note') return <ProjectNotes {...props} />;
  return <ListPanel l={data as unknown as FullList} setList={setData as SetList} />;
}

const LINKED_LIST_ID = /^list-([A-Za-z0-9_-]+)$/;

/** Every kind of panel the linked-lists source makes, for the Panel gallery (D72). A linked note is not
 *  one: "A note linked to the project" was removed, and the project's ✎ Notes panel shows its notes. */
export const LINKED_LIST_VARIANTS: PanelVariant[] = [
  { id: 'list', title: 'A list linked to the project', kind: 'list', fileTypes: ['list'], small: true, drawnBy: 'today-panels/ListBody.tsx#ListPanel', description: 'A plain list linked to the project: the same panel as on Today, without ✕.' },
  { id: 'todo', title: 'A to-do list linked to the project', kind: 'todo', fileTypes: ['todo'], small: true, drawnBy: 'today-panels/ListBody.tsx#ListPanel', description: 'A to-do list linked to the project: the same panel as on Today, without ✕.' },
  { id: 'one-at-a-time', title: 'A list one at a time, linked to the project', kind: 'list', feature: 'list-one-at-a-time', fileTypes: ['list'], drawnBy: 'today-panels/OneAtATime.tsx#OneAtATime', description: 'A linked list set to “One at a time”.' },
];

/** No `kind` or `onRemove`: a removed one must stay on offer in Add panel. */
function linkedListPanel(listId: string, title: string, variant?: string): PanelDef<ProjectPanelProps> {
  return {
    id: `list-${listId}`,
    icon: '≡',
    title,
    description: 'A list linked to this project.',
    variant,
    order: 0,
    render: (props) => <LinkedList key={listId} id={listId} props={props} />,
  };
}

export function LinkedListSource({ props, children }: { props: ProjectPanelProps; children: (panels: PanelDef<ProjectPanelProps>[]) => VNode | null }) {
  const lists: { id: string; name: string; kind: string; display?: string }[] = props.project.lists.filter((l: { kind: string }) => l.kind !== 'note');
  return children(lists.map((l) => linkedListPanel(l.id, l.name, listVariant(l))));
}

export function resolveLinkedList(panelId: string): PanelDef<ProjectPanelProps> | null {
  const match = LINKED_LIST_ID.exec(panelId);
  return match ? linkedListPanel(match[1], 'List') : null;
}
