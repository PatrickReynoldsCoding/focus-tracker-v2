// Notebooks (DECISIONS D79): what the server answers (src/modules/notebooks.ts) and small helpers.
import type { FileItem, FilesFolder } from '../../core/registry';

export const FLAG = 'notebooks';
export const KIND = 'notebook';
export const COLORS = ['green', 'red', 'blue', 'teal', 'mustard', 'plum', 'orange', 'brown', 'charcoal'] as const;
export const MATERIALS = [
  { id: 'cloth', label: 'Cloth' },
  { id: 'leather', label: 'Leather' },
  { id: 'kraft', label: 'Kraft' },
] as const;

export type Notebook = {
  id: string;
  name: string;
  parent_id: string | null;
  project_id: string | null;
  color: string;
  material: string;
  stack_id: string | null;
  order: string[];
  pages: number;
  created: string;
  updated_at: string;
  /** Put on this project's shelf, not the project's own. */
  extra?: true;
};
export type Stack = { id: string; name: string };
export type Notebooks = { notebooks: Notebook[]; stacks: Stack[] };
export type Book = { notebook: Notebook; stack: Stack | null; pages: FileItem[] };

/** The cover a folder of kind notebook keeps in its meta (JSON text from the Files listing). */
export function coverOf(f: FilesFolder): { color: string; material: string } {
  let m: Record<string, unknown> = {};
  if (f.meta && typeof f.meta === 'object') m = f.meta as Record<string, unknown>;
  else if (typeof f.meta === 'string') {
    try {
      m = JSON.parse(f.meta) ?? {};
    } catch {
      m = {};
    }
  }
  return { color: String(m.color ?? 'green'), material: String(m.material ?? 'cloth') };
}

export const pagesLabel = (n: number) => `${n} page${n === 1 ? '' : 's'}`;
/** Where a notebook opens (a path for go(); the open book comes in a later step: its folder until then). */
export const openNotebook = (id: string) => `/files/${id}`;

/** Notebooks grouped for a shelf or desk: loose ones and stacks, in name order, a stack where its first notebook is. */
export type ShelfItem = { kind: 'notebook'; nb: Notebook } | { kind: 'stack'; stack: Stack; items: Notebook[] };
export function shelfItems(notebooks: Notebook[], stacks: Stack[]): ShelfItem[] {
  const byStack = new Map<string, Notebook[]>();
  const out: ShelfItem[] = [];
  const known = new Map(stacks.map((s) => [s.id, s]));
  for (const nb of notebooks) {
    const s = nb.stack_id ? known.get(nb.stack_id) : undefined;
    if (!s) {
      out.push({ kind: 'notebook', nb });
      continue;
    }
    let items = byStack.get(s.id);
    if (!items) {
      byStack.set(s.id, (items = []));
      out.push({ kind: 'stack', stack: s, items });
    }
    items.push(nb);
  }
  return out;
}
