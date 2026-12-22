import { useRef, useState } from 'preact/hooks';
import { useMenuPress, type MenuSpot } from '../../core/item-menu';
import { Menu, MenuItem } from '../../core/menu';
import { Linkify } from '../../core/ui';
import { useRemembered } from '../board/memory';
import { outlineActions, type SetStore } from './actions';
import { useOutlineDrag, type Held, type OutlineRow } from './drag';
import { DriveDialog } from './DriveDialog';
import { MoveToDialog } from './GroupField';
import { KindIcon } from './icons';
import { copyText, hrefOf, kindLabel, kindOf, ownerKey, subtitle, type Owner, type Resource } from './model';
import { ResourceDialog } from './ResourceDialog';
import type { Spot } from './spot';
import { outlineOf, withInner, type GroupNode, type Node, type Store } from './tree';

const isCopyable = (r: Resource) => r.type === 'phone' || r.type === 'email' || r.type === 'text';
const isWeb = (r: Resource) => r.type === 'link' || r.type === 'drive';
const copied = (r: Resource) => copyText(r.value, r.type === 'phone' ? 'Copied number' : r.type === 'email' ? 'Copied email' : r.type === 'text' ? 'Copied' : 'Copied address');

type OpenMenu = (anchor: HTMLElement, what: Held, at?: MenuSpot) => void;
/** A right click or a hold on a row opens its ⋯ menu there, also on its link (D96). */
const PRESS = { onLinks: true };

function MoreButton({ name, what, onMenu }: { name: string; what: Held; onMenu: OpenMenu }) {
  return (
    <button class="icon small res-more" aria-label={`Options for ${name}`} aria-haspopup="menu" onClick={(e) => onMenu(e.currentTarget as HTMLElement, what)}>
      ⋯
    </button>
  );
}

const Handle = () => (
  <span class="res-drag" aria-hidden="true" title="Drag to move" data-no-swipe data-no-menu>
    ⋮⋮
  </span>
);

function Row({ r, onMenu }: { r: Resource; onMenu: OpenMenu }) {
  const href = hrefOf(r);
  const press = useMenuPress();
  return (
    <li class="res-row" data-res={r.id} {...press((at) => onMenu(at.el, { kind: 'item', id: r.id }, at), PRESS)}>
      <Handle />
      <KindIcon kind={kindOf(r)} size={26} />
      <div class="res-main">
        {href ? (
          <a class="res-title" href={href} {...(isWeb(r) ? { target: '_blank', rel: 'noopener noreferrer' } : {})}>
            {r.title}
          </a>
        ) : (
          <span class="res-title">{r.title}</span>
        )}
        <span class="res-sub muted small" title={kindLabel(r)}>
          {r.type === 'text' ? <span class="res-text">{r.value}</span> : subtitle(r)}
          {r.note && (
            <>
              {' · '}
              <Linkify text={r.note} />
            </>
          )}
        </span>
      </div>
      {isCopyable(r) && (
        <button class="ghost small" aria-label={`Copy ${r.title}`} onClick={() => copied(r)}>
          Copy
        </button>
      )}
      <MoreButton name={r.title} what={{ kind: 'item', id: r.id }} onMenu={onMenu} />
    </li>
  );
}

/** Typing a group's name: Enter or leaving the box keeps it, Escape or an empty name does not. */
function NameInput({ value = '', onDone }: { value?: string; onDone: (name: string | null) => void }) {
  const finished = useRef(false);
  const finish = (name: string | null) => {
    if (finished.current) return;
    finished.current = true;
    onDone(name?.trim() || null);
  };
  return (
    <input
      class="res-name-input"
      aria-label="Group name"
      placeholder="Group name"
      defaultValue={value}
      ref={(el) => {
        if (!el || el.dataset.ready) return;
        el.dataset.ready = '1';
        el.focus();
        el.select();
      }}
      onBlur={(e) => finish((e.target as HTMLInputElement).value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish((e.target as HTMLInputElement).value);
        if (e.key !== 'Escape') return;
        e.preventDefault();
        e.stopPropagation();
        finish(null);
      }}
    />
  );
}

type Naming = { group: string } | { newIn: string | null };

type OutlineProps = {
  folded: Set<string>;
  naming: Naming | null;
  onFold: (id: string, fold: boolean) => void;
  onMenu: OpenMenu;
  onNamed: (name: string | null) => void;
};

function GroupRow({ node, ...props }: { node: GroupNode } & OutlineProps) {
  const { folded, naming, onFold, onMenu, onNamed } = props;
  const { group, count } = node;
  const isFolded = folded.has(group.id);
  const isEmpty = !node.children.length;
  const press = useMenuPress();
  const isAdding = !!naming && 'newIn' in naming && naming.newIn === group.id;
  return (
    <li class="res-group">
      <div class="res-ghead" data-res-group={group.id} {...press((at) => onMenu(at.el, { kind: 'group', id: group.id }, at), PRESS)}>
        <Handle />
        {naming && 'group' in naming && naming.group === group.id ? (
          <NameInput value={group.name} onDone={onNamed} />
        ) : (
          <button type="button" class="res-fold" aria-expanded={!isFolded} onClick={() => onFold(group.id, !isFolded)}>
            <span class="res-chevron" aria-hidden="true">
              {isFolded ? '▸' : '▾'}
            </span>
            <span class="res-gname">{group.name}</span>
            <span class="tag">{count}</span>
          </button>
        )}
        <MoreButton name={group.name} what={{ kind: 'group', id: group.id }} onMenu={onMenu} />
      </div>
      {!isFolded && (
        <div class="res-inside">
          <Level nodes={node.children} parentId={group.id} {...props} />
          {isEmpty && !isAdding && <p class="muted small res-empty">Empty. Drag something here.</p>}
        </div>
      )}
    </li>
  );
}

/** One level of the outline. */
function Level({ nodes, parentId, ...props }: { nodes: Node[]; parentId: string | null } & OutlineProps) {
  const { naming, onMenu, onNamed } = props;
  return (
    <ul class="plain res-list">
      {nodes.map((node) => (node.kind === 'item' ? <Row key={node.item.id} r={node.item} onMenu={onMenu} /> : <GroupRow key={node.group.id} node={node} {...props} />))}
      {naming && 'newIn' in naming && naming.newIn === parentId && (
        <li key="new-group" class="res-ghead">
          <NameInput onDone={onNamed} />
        </li>
      )}
    </ul>
  );
}

/** The rows on screen from top to bottom, for dragging; `without` leaves a row out, with what is in it. */
function drawnRows(nodes: Node[], folded: Set<string>, without?: string, parentId: string | null = null, depth = 0): OutlineRow[] {
  return nodes.flatMap((node): OutlineRow[] => {
    if (node.kind === 'item') return node.item.id === without ? [] : [{ id: node.item.id, kind: 'item', parentId, depth, inside: 'closed' }];
    const { id } = node.group;
    if (id === without) return [];
    const group = { id, kind: 'group' as const, parentId, depth };
    if (folded.has(id)) return [{ ...group, inside: 'closed' }];
    const rows = drawnRows(node.children, folded, without, id, depth + 1);
    return [{ ...group, inside: rows.length ? 'rows' : node.children.length ? 'held' : 'nothing' }, ...rows];
  });
}

type Dialogs = { kind: 'add'; groupId: string | null } | { kind: 'edit'; item: Resource } | { kind: 'drive' } | { kind: 'move'; what: Held } | null;

/**
 * One owner's resources as an outline (D90): groups that fold, groups inside groups, drag by the
 * handle, and a ⋯ menu on every row that does the same without dragging.
 */
export function ResourceBlock({ store, setStore, owner, empty }: { store: Store; setStore: SetStore; owner: Owner; empty?: string }) {
  const { items, groups } = store;
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; what: Held; at?: MenuSpot } | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [savedFolds, saveFolds] = useRemembered<string>(`ft.res-fold.${ownerKey(owner)}`, '', (v) => v);
  const folded = new Set(savedFolds.split(',').filter((id) => groups.some((g) => g.id === id)));
  const act = outlineActions(store, setStore, owner);
  const outline = outlineOf(store);
  const allFolded = groups.every((g) => folded.has(g.id));
  const groupOf = (id: string) => groups.find((g) => g.id === id);
  const itemOf = (id: string) => items.find((r) => r.id === id);

  const fold = (id: string, on: boolean) => {
    const next = new Set(folded);
    if (on) next.add(id);
    else next.delete(id);
    saveFolds([...next].join(','));
  };
  const nameNewGroup = (parentId: string | null) => {
    if (parentId) fold(parentId, false);
    setNaming({ newIn: parentId });
  };
  const onNamed = (name: string | null) => {
    const what = naming;
    setNaming(null);
    if (!what || !name) return;
    if ('newIn' in what) act.addGroup(name, what.newIn);
    else if (name !== groupOf(what.group)?.name) act.renameGroup(what.group, name);
  };

  const root = useRef<HTMLDivElement>(null);
  useOutlineDrag(root, {
    rows: (held) => drawnRows(outline, folded, held.id),
    depthOf: (held) => drawnRows(outline, folded).find((r) => r.id === held.id)?.depth ?? 0,
    onDrop: (held: Held, { groupId, place }: Spot) => act.move(held, groupId, place),
    onRest: (id) => folded.has(id) && fold(id, false),
  });

  const menuItem = menu?.what.kind === 'item' ? itemOf(menu.what.id) : undefined;
  const menuGroup = menu?.what.kind === 'group' ? groupOf(menu.what.id) : undefined;
  const moving = dialog?.kind === 'move' ? { what: dialog.what, group: groupOf(dialog.what.id), item: itemOf(dialog.what.id) } : null;

  return (
    <div class="res-block" ref={root}>
      <div class="res-buttons">
        <button class="ghost small" onClick={() => setDialog({ kind: 'add', groupId: null })}>
          + Add
        </button>
        <button class="ghost small" onClick={() => nameNewGroup(null)}>
          + Group
        </button>
        <button class="ghost small" onClick={() => setDialog({ kind: 'drive' })}>
          Add from Drive
        </button>
        {groups.length > 0 && (
          <button class="ghost small" onClick={() => saveFolds(allFolded ? '' : groups.map((g) => g.id).join(','))}>
            {allFolded ? 'Open all' : 'Close all'}
          </button>
        )}
      </div>
      <Level nodes={outline} parentId={null} folded={folded} naming={naming} onFold={fold} onMenu={(anchor, what, at) => setMenu({ anchor, what, at })} onNamed={onNamed} />
      {!items.length && !groups.length && !naming && <p class="muted small">{empty ?? 'Nothing here yet.'}</p>}

      {menu && menuItem && (
        <Menu anchor={menu.anchor} at={menu.at} label={`Options for ${menuItem.title}`} onClose={() => setMenu(null)}>
          {hrefOf(menuItem) && (
            <MenuItem icon="↗" href={hrefOf(menuItem)!} external={isWeb(menuItem)}>
              Open
            </MenuItem>
          )}
          <MenuItem icon="✎" onClick={() => setDialog({ kind: 'edit', item: menuItem })}>
            Edit…
          </MenuItem>
          <MenuItem icon="→" onClick={() => setDialog({ kind: 'move', what: menu.what })}>
            Move to…
          </MenuItem>
          <MenuItem icon="⧉" onClick={() => copied(menuItem)}>
            Copy
          </MenuItem>
        </Menu>
      )}
      {menu && menuGroup && (
        <Menu anchor={menu.anchor} at={menu.at} label={`Options for ${menuGroup.name}`} onClose={() => setMenu(null)}>
          <MenuItem icon="✎" onClick={() => setNaming({ group: menuGroup.id })}>
            Rename
          </MenuItem>
          <MenuItem icon="+" onClick={() => setDialog({ kind: 'add', groupId: menuGroup.id })}>
            Add a resource here
          </MenuItem>
          <MenuItem icon="+" onClick={() => nameNewGroup(menuGroup.id)}>
            New group inside
          </MenuItem>
          <MenuItem icon="→" onClick={() => setDialog({ kind: 'move', what: menu.what })}>
            Move to…
          </MenuItem>
          <MenuItem icon="✕" danger onClick={() => act.removeGroup(menuGroup)}>
            Remove group, keep contents
          </MenuItem>
        </Menu>
      )}

      {dialog?.kind === 'add' && <ResourceDialog owner={owner} store={store} groupId={dialog.groupId} setStore={setStore} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && <ResourceDialog initial={dialog.item} owner={owner} store={store} setStore={setStore} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'drive' && <DriveDialog owner={owner} existing={items} groups={groups} onClose={() => setDialog(null)} />}
      {moving && (moving.group || moving.item) && (
        <MoveToDialog
          title={`Move “${moving.group?.name ?? moving.item!.title}” to`}
          groups={groups}
          here={(moving.group ? moving.group.parent_id : moving.item!.group_id) ?? null}
          without={moving.group && withInner(groups, moving.group.id)}
          onPick={(groupId) => act.move(moving.what, groupId)}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
