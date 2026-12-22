import { useRef, useState } from 'preact/hooks';
import { Menu, MenuItem } from '../../core/menu';
import { Linkify } from '../../core/ui';
import { useRemembered } from '../board/memory';
import { outlineActions, type SetStore, type Store } from './actions';
import { useOutlineDrag, type Held, type Target } from './drag';
import { DriveDialog } from './DriveDialog';
import { MoveToDialog } from './GroupField';
import { KindIcon } from './icons';
import { copyText, hrefOf, kindLabel, kindOf, ownerKey, subtitle, type Owner, type Resource } from './model';
import { ResourceDialog } from './ResourceDialog';
import { outlineOf, withInner, type Group, type Node } from './tree';

const isCopyable = (r: Resource) => r.type === 'phone' || r.type === 'email' || r.type === 'text';
const isWeb = (r: Resource) => r.type === 'link' || r.type === 'drive';
const copied = (r: Resource) => copyText(r.value, r.type === 'phone' ? 'Copied number' : r.type === 'email' ? 'Copied email' : r.type === 'text' ? 'Copied' : 'Copied address');

type OpenMenu = (anchor: HTMLElement, what: Held) => void;

function MoreButton({ name, what, onMenu }: { name: string; what: Held; onMenu: OpenMenu }) {
  return (
    <button class="icon small res-more" aria-label={`Options for ${name}`} aria-haspopup="menu" onClick={(e) => onMenu(e.currentTarget as HTMLElement, what)}>
      ⋯
    </button>
  );
}

const Handle = () => (
  <span class="res-drag" aria-hidden="true" title="Drag to move">
    ⋮⋮
  </span>
);

function Row({ r, onMenu }: { r: Resource; onMenu: OpenMenu }) {
  const href = hrefOf(r);
  return (
    <li class="res-row" data-res={r.id}>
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

function GroupRow({ node, ...props }: { node: Node } & OutlineProps) {
  const { folded, naming, onFold, onMenu, onNamed } = props;
  const { group, count } = node;
  const isFolded = folded.has(group.id);
  const isEmpty = !node.items.length && !node.groups.length;
  const isAdding = !!naming && 'newIn' in naming && naming.newIn === group.id;
  return (
    <li class="res-group">
      <div class="res-ghead" data-res-group={group.id}>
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
          <Level items={node.items} groups={node.groups} parentId={group.id} {...props} />
          {isEmpty && !isAdding && <p class="muted small res-empty">Empty. Drag something onto the name.</p>}
        </div>
      )}
    </li>
  );
}

/** One level of the outline: its resources, then its groups. */
function Level({ items, groups, parentId, ...props }: { items: Resource[]; groups: Node[]; parentId: string | null } & OutlineProps) {
  const { naming, onMenu, onNamed } = props;
  return (
    <ul class="plain res-list">
      {items.map((r) => (
        <Row key={r.id} r={r} onMenu={onMenu} />
      ))}
      {groups.map((node) => (
        <GroupRow key={node.group.id} node={node} {...props} />
      ))}
      {naming && 'newIn' in naming && naming.newIn === parentId && (
        <li key="new-group" class="res-ghead">
          <NameInput onDone={onNamed} />
        </li>
      )}
    </ul>
  );
}

/** Where a drop on a row goes: near a row's edge beside it, on a group's name into it. */
function dropTarget(store: Store, folded: Set<string>, held: Held, over: Held, from: number): Target | null {
  const inHeld = held.kind === 'group' ? withInner(store.groups, held.id) : null;
  if (over.kind === 'item') {
    if (held.kind === 'item') return over.id === held.id ? null : { ...over, where: from < 0.5 ? 'before' : 'after' };
    const groupId = store.items.find((r) => r.id === over.id)?.group_id;
    return groupId && !inHeld!.has(groupId) ? { kind: 'group', id: groupId, where: 'into' } : null;
  }
  if (inHeld?.has(over.id)) return null;
  const siblings = store.groups.filter((g) => g.parent_id === store.groups.find((x) => x.id === over.id)?.parent_id);
  if (from < 0.3 && (held.kind === 'group' || siblings[0]?.id === over.id)) return { ...over, where: 'before' };
  const looksClosed = folded.has(over.id) || !(store.items.some((r) => r.group_id === over.id) || store.groups.some((g) => g.parent_id === over.id));
  if (from > 0.75 && held.kind === 'group' && looksClosed) return { ...over, where: 'after' };
  return { ...over, where: 'into' };
}

type Dialogs = { kind: 'add'; groupId: string | null } | { kind: 'edit'; item: Resource } | { kind: 'drive' } | { kind: 'move'; what: Held } | null;

/**
 * One owner's resources as an outline (D90): groups that fold, groups inside groups, drag by the
 * handle, and a ⋯ menu on every row that does the same without dragging.
 */
export function ResourceBlock({ store, setStore, owner, empty }: { store: Store; setStore: SetStore; owner: Owner; empty?: string }) {
  const { items, groups } = store;
  const [dialog, setDialog] = useState<Dialogs>(null);
  const [menu, setMenu] = useState<{ anchor: HTMLElement; what: Held } | null>(null);
  const [naming, setNaming] = useState<Naming | null>(null);
  const [savedFolds, saveFolds] = useRemembered<string>(`ft.res-fold.${ownerKey(owner)}`, '', (v) => v);
  const folded = new Set(savedFolds.split(',').filter((id) => groups.some((g) => g.id === id)));
  const act = outlineActions(store, setStore, owner);
  const outline = outlineOf(groups, items);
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
  const moveInto = (what: Held, groupId: string | null) => (what.kind === 'item' ? act.moveItem(what.id, groupId) : act.moveGroup(what.id, groupId));

  function onDrop(held: Held, target: Target) {
    if (target.where === 'into') return moveInto(held, target.id);
    const place = target.where === 'before' ? { before_id: target.id } : { after_id: target.id };
    if (held.kind === 'group') return act.moveGroup(held.id, groupOf(target.id)?.parent_id ?? null, place);
    if (target.kind === 'group') return act.moveItem(held.id, groupOf(target.id)?.parent_id ?? null);
    return act.moveItem(held.id, itemOf(target.id)?.group_id ?? null, place);
  }

  const root = useRef<HTMLDivElement>(null);
  useOutlineDrag(root, { target: (held, over, from) => dropTarget(store, folded, held, over, from), onDrop, onRest: (id) => folded.has(id) && fold(id, false) });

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
      <Level items={outline.items} groups={outline.groups} parentId={null} folded={folded} naming={naming} onFold={fold} onMenu={(anchor, what) => setMenu({ anchor, what })} onNamed={onNamed} />
      {!items.length && !groups.length && !naming && <p class="muted small">{empty ?? 'Nothing here yet.'}</p>}

      {menu && menuItem && (
        <Menu anchor={menu.anchor} label={`Options for ${menuItem.title}`} onClose={() => setMenu(null)}>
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
        <Menu anchor={menu.anchor} label={`Options for ${menuGroup.name}`} onClose={() => setMenu(null)}>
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

      {dialog?.kind === 'add' && <ResourceDialog owner={owner} groups={groups} groupId={dialog.groupId} setStore={setStore} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'edit' && <ResourceDialog initial={dialog.item} owner={owner} groups={groups} setStore={setStore} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'drive' && <DriveDialog owner={owner} existing={items} groups={groups} onClose={() => setDialog(null)} />}
      {moving && (moving.group || moving.item) && (
        <MoveToDialog
          title={`Move “${moving.group?.name ?? moving.item!.title}” to`}
          groups={groups}
          here={(moving.group ? moving.group.parent_id : moving.item!.group_id) ?? null}
          without={moving.group && withInner(groups, moving.group.id)}
          onPick={(groupId) => moveInto(moving.what, groupId)}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}
