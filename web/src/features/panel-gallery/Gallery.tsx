// The Panel gallery page (D72, #/panels): every type of panel (one card per piece of code that draws
// panels, listing every place it is used), grouped by what it is for (By concept: every note panel
// side by side, say, to spot two that do the same) or by page, each card with where it lives, the code
// that draws it and its versions side by side, drawn by the panels' own code with example data. Desktop
// first; on a phone the rail goes and the cards stack. `?embed` draws Add panel's Browse panel types
// instead (Browse.tsx).

import { useEffect, useMemo, useState } from 'preact/hooks';
import { useFlags } from '../../core/features';
import { useSignal } from '../../core/signal';
import { cardId, CONCEPTS, drawnByLabel, matches, pageOf, pageRank, useLabel, VERSION_CHIPS, whereOf, type PanelType, type VersionKind } from './catalogue';
import { galleryTypes } from './entries';
import { embedParams } from './browse-link';
import { BrowseEmbed } from './Browse';
import { blocked, fixtures, galleryMode, misses } from './sandbox';
import { Specimen } from './Specimen';


/** Open at first: the concepts (and pages) a desktop draws at once (the rest unfold on a tap, to keep the page light). */
const OPEN_FIRST = new Set(['notes', 'lists', 'todos', 'page-today']);

type Section = { id: string; label: string; about?: string; entries: PanelType[] };

/** The top of a concept: each type of panel for it in one line (name · where · code · used as), so two that do the same show at a glance. */
function Compare({ entries, onPick }: { entries: PanelType[]; onPick: (e: PanelType) => void }) {
  if (entries.length < 2) return null;
  return (
    <table class="pg-compare">
      <thead>
        <tr>
          <th>Panel</th>
          <th>Where</th>
          <th>Drawn by</th>
          <th>Used as</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((e) => (
          <tr key={e.key}>
            <td>
              <a
                href="#/panels"
                onClick={(ev) => {
                  ev.preventDefault();
                  onPick(e);
                }}
              >
                {e.title}
              </a>
            </td>
            <td>{whereOf(e.places).join(' · ')}</td>
            <td>
              <code>{drawnByLabel(e.drawnBy) ?? '—'}</code>
            </td>
            <td>{e.uses.map(useLabel).join(' · ')}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function GalleryPage() {
  // Reached without loading the page again (the hash changed under a running app): index.tsx reloads.
  if (!galleryMode()) return <p class="empty">Opening the Panel gallery…</p>;
  const f = useSignal(fixtures);
  if (!f) return <p class="empty">Loading the example data…</p>;
  const embed = embedParams();
  return embed ? <BrowseEmbed p={embed} /> : <Gallery />;
}

function Gallery() {
  const f = useSignal(fixtures)!;
  const flags = useFlags();
  const missed = useSignal(misses);
  const stopped = useSignal(blocked);
  const entries = useMemo(galleryTypes, []);
  const [q, setQ] = useState('');
  const [by, setBy] = useState<'concept' | 'page'>('concept');
  const [only, setOnly] = useState<VersionKind | 'all'>('all');
  const [showOff, setShowOff] = useState(true);
  const [open, setOpen] = useState<Set<string>>(() => new Set(OPEN_FIRST));
  useEffect(() => {
    document.title = 'Panel gallery · Focus Tracker';
  }, []);

  // A type is shown by its first use, the one its card draws; a search finds any of its uses.
  const shown = entries.filter((t) => t.uses.some((e) => matches(e, q)) && (showOff || !t.uses[0].feature || flags[t.uses[0].feature]) && (only === 'all' || t.uses[0].versions.includes(only)));
  const sections: Section[] =
    by === 'concept'
      ? CONCEPTS.map((g) => ({ id: g.id, label: g.label, about: g.about, entries: shown.filter((e) => e.concept === g.id) }))
      : [...new Set(entries.flatMap((e) => e.places))]
          .sort((a, b) => pageRank(a) - pageRank(b) || a.localeCompare(b))
          .map((place) => ({ id: `page-${place}`, label: pageOf(place), about: `Place “${place}”.`, entries: shown.filter((e) => e.places.includes(place)) }));
  const visible = sections.filter((s) => s.entries.length);
  const versions = shown.reduce((n, t) => n + t.uses[0].versions.length, 0);
  const searching = !!q.trim();
  const isOpen = (id: string) => searching || open.has(id);
  const toggle = (id: string) => setOpen((s) => (s.has(id) ? new Set([...s].filter((x) => x !== id)) : new Set([...s, id])));
  const jump = (id: string) => {
    setOpen((s) => new Set([...s, id]));
    requestAnimationFrame(() => document.getElementById(`pg-group-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const pick = (e: PanelType) => document.getElementById(cardId(e))?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div class="pg-page">
      <nav class="pg-rail" aria-label="Groups">
        <div class="pg-brand">Panel gallery</div>
        <span class="pg-lbl">{by === 'concept' ? 'Concepts' : 'Pages'}</span>
        {visible.map((s) => (
          <a
            key={s.id}
            href={`#/panels`}
            class={isOpen(s.id) ? 'on' : ''}
            onClick={(ev) => {
              ev.preventDefault();
              jump(s.id);
            }}
          >
            {s.label} <span>{s.entries.length}</span>
          </a>
        ))}
        <div class="pg-sep" />
        <span class="pg-lbl">Show</span>
        <label class="pg-check">
          <input type="checkbox" checked={showOff} onChange={(ev) => setShowOff((ev.target as HTMLInputElement).checked)} /> Panels switched off
        </label>
        <button class="ghost small" onClick={() => setOpen(new Set(visible.map((s) => s.id)))}>
          Unfold every group
        </button>
        <div class="pg-sep" />
        <a href="#/today">‹ Back to the app</a>
      </nav>

      <div class="pg-main">
        <a class="pg-back" href="#/today">
          ‹ Back to the app
        </a>
        <div class="pg-top">
          <h1>
            All panels{' '}
            <span class="muted">
              · {shown.length} types of panel, {versions} versions
            </span>
          </h1>
          <input class="pg-search" type="search" placeholder="Search panels…" aria-label="Search panels" value={q} onInput={(ev) => setQ((ev.target as HTMLInputElement).value)} />
          <div class="pg-seg" role="group" aria-label="Group">
            <button class={by === 'concept' ? 'on' : ''} aria-pressed={by === 'concept'} onClick={() => setBy('concept')}>
              By concept
            </button>
            <button class={by === 'page' ? 'on' : ''} aria-pressed={by === 'page'} onClick={() => setBy('page')}>
              By page
            </button>
          </div>
        </div>
        <div class="pg-chips" role="group" aria-label="Versions">
          {VERSION_CHIPS.map((c) => (
            <button key={c.id} class={`pg-chip${only === c.id ? ' on' : ''}`} aria-pressed={only === c.id} onClick={() => setOnly(c.id)}>
              {c.label}
            </button>
          ))}
        </div>
        <p class="pg-note">
          Example data only: the Kitchen renovation story, never your own. You can tick, fold and switch views; nothing is saved{stopped ? ` (${stopped} change${stopped === 1 ? '' : 's'} kept on this page only)` : ''}.
          {missed.length > 0 && (
            <span class="pg-miss" title={missed.join('\n')}>
              {' '}
              {missed.length} address{missed.length === 1 ? '' : 'es'} with no example data yet.
            </span>
          )}
        </p>
        {!visible.length && <p class="empty">No panel matches.</p>}
        {visible.map((s) => (
          <section key={s.id} class={`pg-group${isOpen(s.id) ? '' : ' folded'}`} id={`pg-group-${s.id}`}>
            <header>
              <button class="pg-fold" aria-expanded={isOpen(s.id)} onClick={() => toggle(s.id)}>
                <span aria-hidden="true">{isOpen(s.id) ? '▾' : '▸'}</span>
                <h2>{s.label}</h2>
                <span class="muted">
                  · {s.entries.length}
                  {isOpen(s.id) ? '' : ' · folded'}
                </span>
              </button>
            </header>
            {s.about && <p class="pg-gabout">{s.about}</p>}
            {by === 'concept' && <Compare entries={s.entries} onPick={(e) => (isOpen(s.id) ? pick(e) : jump(s.id))} />}
            {isOpen(s.id) ? (
              <div class="pg-specs">
                {s.entries.map((e) => (
                  <Specimen key={e.key} t={e} f={f} only={only} />
                ))}
              </div>
            ) : (
              <div class="pg-folded">
                {s.entries.map((e) => (
                  <button key={e.key} class="pg-chip" onClick={() => jump(s.id)}>
                    {e.title}
                  </button>
                ))}
              </div>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
