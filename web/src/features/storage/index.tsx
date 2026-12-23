// How much room the tracker takes (DECISIONS D103): a line under the sections of Settings with the size of
// the database; a click opens what takes it: each profile, each kind of thing, and the biggest files and
// projects. Server: src/modules/storage.ts.
import { useEffect, useState } from 'preact/hooks';
import { registerPanel } from '../../core/registry';
import { Dialog, Loading, useData } from '../../core/ui';
import { ProfileDot } from '../profiles/Dot';
import { addKinds, fmtShare, fmtSize, type KindSize } from './size';
import './storage.css';

const BIGGEST_SHOWN = 8;
/** Below 1 kB a share says nothing more, and a file is not a big one. */
const SMALL = 1000;
const EVERYTHING = 'all';
const TYPES: Record<string, string> = { note: 'Note', list: 'List', todo: 'To-do', whiteboard: 'Whiteboard', drawing: 'Drawing', resource: 'Resource', project: 'Project notes and cards' };

interface Profile {
  id: string;
  label: string;
  color: string | null;
  deleted: boolean;
  bytes: number;
  kinds: KindSize[];
}
interface Breakdown {
  used: number;
  limit: number;
  overhead: number;
  profiles: Profile[];
  biggest: { mode: string; type: string; id: string; name: string; folder: string | null; bytes: number }[];
}

function Bar({ part, whole }: { part: number; whole: number }) {
  return (
    <span class="st-bar" aria-hidden="true">
      <span style={{ width: `${whole ? Math.min(100, (part / whole) * 100) : 0}%` }} />
    </span>
  );
}

function Row({ name, hint, bytes, whole }: { name: string; hint?: string; bytes: number; whole: number }) {
  return (
    <li class="st-row">
      <span class="st-name">
        {name}
        {hint && <span class="muted small">{hint}</span>}
      </span>
      <span class="st-size">
        {fmtSize(bytes)} {bytes >= SMALL && <span class="muted">{fmtShare(bytes, whole)}</span>}
      </span>
      <Bar part={bytes} whole={whole} />
    </li>
  );
}

/** What this browser or app keeps for the tracker (the app itself and copies for use offline), where it can say. */
function useDeviceBytes(): number | null {
  const [bytes, setBytes] = useState<number | null>(null);
  useEffect(() => {
    navigator.storage?.estimate?.().then((e) => setBytes(e.usage ?? null), () => {});
  }, []);
  return bytes;
}

function StorageDetails() {
  const { data, error } = useData<Breakdown>('/storage/breakdown');
  const [picked, setPicked] = useState(EVERYTHING);
  const device = useDeviceBytes();
  if (!data) return <Loading error={error} />;

  const profile = data.profiles.find((p) => p.id === picked);
  const whole = profile ? profile.bytes : data.used;
  const kinds = profile ? profile.kinds : addKinds([...data.profiles.map((p) => p.kinds), [{ id: 'overhead', label: 'Database upkeep', hint: 'Indexes and free space', bytes: data.overhead }]]);
  const biggest = data.biggest.filter((b) => b.bytes >= SMALL && (!profile || b.mode === profile.id)).slice(0, BIGGEST_SHOWN);
  const labelOf = (mode: string) => data.profiles.find((p) => p.id === mode)?.label;
  const choices = [{ id: EVERYTHING, label: 'Everything', color: null, deleted: false, bytes: data.used }, ...data.profiles.filter((p) => p.bytes > 0)];

  return (
    <div class="storage">
      <div>
        <p class="st-total">
          <strong>{fmtSize(data.used)}</strong> of {fmtSize(data.limit)}
        </p>
        <Bar part={data.used} whole={data.limit} />
        <p class="muted small">{fmtShare(data.used, data.limit)} of what Cloudflare’s free plan allows for the database.</p>
        {device !== null && <p class="muted small">This device also keeps {fmtSize(device)}: the app itself and copies for use offline.</p>}
      </div>

      <section>
        <h3>Profiles</h3>
        <p class="muted small">Tap one to see only what is in it.</p>
        <ul class="st-rows">
          {choices.map((p) => (
            <li key={p.id}>
              <button class="st-row st-pick" aria-pressed={picked === p.id} onClick={() => setPicked(p.id)}>
                <span class="st-name">
                  <span>
                    {p.id && p.id !== EVERYTHING ? <ProfileDot p={p} /> : null} {p.id ? p.label : 'Shared by every profile'}
                  </span>
                  {p.deleted && <span class="muted small">Deleted; gone for good within a week</span>}
                </span>
                <span class="st-size">
                  {fmtSize(p.bytes)} <span class="muted">{fmtShare(p.bytes, data.used)}</span>
                </span>
                <Bar part={p.bytes} whole={data.used} />
              </button>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3>What takes the space{profile ? ` in ${profile.id ? profile.label : 'every profile'}` : ''}</h3>
        <ul class="st-rows st-kinds">
          {kinds.map((k) => (
            <Row key={k.id} name={k.label} hint={k.hint} bytes={k.bytes} whole={whole} />
          ))}
        </ul>
      </section>

      {biggest.length > 0 && (
        <section>
          <h3>Biggest files and projects</h3>
          <ul class="st-rows st-biggest">
            {biggest.map((b) => (
              <Row key={`${b.mode}|${b.type}|${b.id}`} name={b.name} hint={[TYPES[b.type] ?? b.type, b.folder && b.folder !== b.name ? `in ${b.folder}` : '', profile ? '' : labelOf(b.mode)].filter(Boolean).join(' · ')} bytes={b.bytes} whole={whole} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function StorageLine() {
  const { data } = useData<{ used: number; limit: number }>('/storage');
  const [open, setOpen] = useState(false);
  if (!data) return null;
  return (
    <>
      <button class="ghost storage-line" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        {fmtSize(data.used)} of storage used
      </button>
      {open && (
        <Dialog title="Storage" onClose={() => setOpen(false)}>
          <StorageDetails />
        </Dialog>
      )}
    </>
  );
}

registerPanel('settings-nav', { id: 'storage', order: 10, render: () => <StorageLine /> });
