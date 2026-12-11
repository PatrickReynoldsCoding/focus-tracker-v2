// A habit's icon (stored as "e:<emoji>", "s:<symbol>" or "l:<language>"), the picker that sets it,
// and the small button in a habit's settings that opens the picker in a pop-up (D77).
import { useEffect, useRef, useState } from 'preact/hooks';
import { ICON_EMOJI, ICON_LANGS, ICON_SYMBOLS, ICON_SYMBOL_SECTIONS } from './icons-data';

export function HabitIcon({ icon, size = 20 }: { icon: string | null | undefined; size?: number }) {
  if (!icon) return null;
  const kind = icon.slice(0, 2);
  const value = icon.slice(2);
  if (kind === 'e:') return <span style={{ fontSize: `${size}px`, lineHeight: 1 }}>{value}</span>;
  const path = kind === 's:' ? ICON_SYMBOLS[value] : kind === 'l:' ? ICON_LANGS[value]?.[1] : undefined;
  if (!path) return null;
  return (
    <svg width={size} height={size} viewBox={kind === 's:' ? '0 -960 960 960' : '0 0 24 24'} fill="currentColor" aria-hidden="true">
      <path d={path} />
    </svg>
  );
}

type Tab = 'e:' | 's:' | 'l:';
const TABS: [Tab, string][] = [
  ['e:', 'Emoji'],
  ['s:', 'Symbols'],
  ['l:', 'Languages'],
];

export function IconPicker({ value, onPick }: { value: string | null; onPick: (icon: string | null) => void }) {
  const [tab, setTab] = useState<Tab>((value?.slice(0, 2) as Tab) || 'e:');
  const [q, setQ] = useState('');
  const find = q.trim().toLowerCase();
  const has = (...words: string[]) => !find || words.some((w) => w.toLowerCase().includes(find));
  const choice = (icon: string, title: string) => (
    <button type="button" key={icon} class={`icon-choice${value === icon ? ' on' : ''}`} title={title} aria-label={title} aria-pressed={value === icon} onClick={() => onPick(icon)}>
      <HabitIcon icon={icon} size={22} />
    </button>
  );
  const sections =
    tab === 'e:'
      ? Object.entries(ICON_EMOJI)
          .filter(([section]) => has(section))
          .map(([section, list]) => [section, list.map((e) => choice(`e:${e}`, e))] as const)
      : tab === 's:'
        ? Object.entries(ICON_SYMBOL_SECTIONS)
            .map(([section, list]) => [section, list.filter((n) => has(section, n.replace(/_/g, ' ')))] as const)
            .filter(([, list]) => list.length)
            .map(([section, list]) => [section, list.map((n) => choice(`s:${n}`, n.replace(/_/g, ' ')))] as const)
        : ([['Programming languages and tools', Object.entries(ICON_LANGS).filter(([k, [name]]) => has(k, name)).map(([k, [name]]) => choice(`l:${k}`, name))]] as const);
  const shown = sections.filter(([, list]) => list.length);
  return (
    <div class="icon-picker">
      <input type="search" class="icon-search" placeholder="Search: music, sleep, rust…" aria-label="Search icons" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} />
      <div class="row">
        {TABS.map(([t, label]) => (
          <button type="button" key={t} class={`chip${tab === t ? ' on' : ''}`} aria-pressed={tab === t} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
      </div>
      <div class="icon-scroll">
        {shown.map(([section, list]) => (
          <IconSection key={section} title={section}>
            {list}
          </IconSection>
        ))}
        {!shown.length && <p class="muted small">Nothing matches. Try another word or tab.</p>}
      </div>
    </div>
  );
}

/** The icon in a habit's settings: a small button that opens the picker in a pop-up. Escape or a
 *  tap outside closes it without closing the dialog or panel around it. */
export function IconButton({ value, onPick }: { value: string | null; onPick: (icon: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);
  const pick = (icon: string | null) => {
    onPick(icon);
    setOpen(false);
  };
  return (
    <div
      class="icon-field"
      ref={box}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
        }
      }}
    >
      <span>Icon</span>
      <div class="row tight">
        <button type="button" class="icon-btn" aria-haspopup="dialog" aria-expanded={open} aria-label={value ? 'Change the icon' : 'Choose an icon'} onClick={() => setOpen(!open)}>
          {value ? <HabitIcon icon={value} size={24} /> : <span aria-hidden="true">+</span>}
        </button>
        <span class="muted small">{value ? 'Tap to change' : 'No icon'}</span>
        {value && (
          <button type="button" class="link" onClick={() => pick(null)}>
            Remove
          </button>
        )}
      </div>
      {open && (
        <div class="icon-pop" role="dialog" aria-label="Choose an icon">
          <IconPicker value={value} onPick={pick} />
        </div>
      )}
    </div>
  );
}

function IconSection({ title, children }: { title: string; children: preact.ComponentChildren }) {
  return (
    <div class="icon-section">
      <div class="muted small">{title}</div>
      <div class="icon-grid">{children}</div>
    </div>
  );
}
