// A habit's icon (stored as "e:<emoji>", "s:<symbol>" or "l:<language>") and the picker that sets it.
import { useState } from 'preact/hooks';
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
  const choice = (icon: string, title: string) => (
    <button type="button" key={icon} class={`icon-choice${value === icon ? ' on' : ''}`} title={title} aria-label={title} aria-pressed={value === icon} onClick={() => onPick(icon)}>
      <HabitIcon icon={icon} size={22} />
    </button>
  );
  return (
    <div class="icon-picker">
      <div class="row">
        <span class="icon-now">{value ? <HabitIcon icon={value} size={26} /> : <span class="muted small">No icon</span>}</span>
        {TABS.map(([t, label]) => (
          <button type="button" key={t} class={`chip${tab === t ? ' on' : ''}`} onClick={() => setTab(t)}>
            {label}
          </button>
        ))}
        {value && (
          <button type="button" class="chip" onClick={() => onPick(null)}>
            Clear
          </button>
        )}
      </div>
      {tab === 'e:' && Object.entries(ICON_EMOJI).map(([section, list]) => <IconSection key={section} title={section}>{list.map((e) => choice(`e:${e}`, e))}</IconSection>)}
      {tab === 's:' && Object.entries(ICON_SYMBOL_SECTIONS).map(([section, list]) => <IconSection key={section} title={section}>{list.map((n) => choice(`s:${n}`, n.replace(/_/g, ' ')))}</IconSection>)}
      {tab === 'l:' && <IconSection title="Programming languages and tools">{Object.entries(ICON_LANGS).map(([k, [name]]) => choice(`l:${k}`, name))}</IconSection>}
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
