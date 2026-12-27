// spec: F35-AC3, AC4 — planner ke students: ek ek ya CSV/JSON se, access key (default number ke aakhri 4), on/off, mitana (E41)
import { useEffect, useState } from 'preact/hooks';
import { adminJson } from '../../lib/admin-fetch';
import { toDisplay } from '../../lib/phone';
import { defaultKey, type AdminStudent } from '../../lib/planner-rules';
import { ErrorList, Notice } from './PlannerTab';

const btn = 'min-h-[44px] rounded-lg px-3 text-sm font-semibold';
const field = 'min-h-[44px] w-full rounded-lg border border-border bg-surface px-3';
const URL_ = '/api/admin/planner/students';
const PAGE = 50;

export default function PlannerKeys() {
  const [items, setItems] = useState<AdminStudent[] | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', key: '' });
  /** Admin ne key khud likhi: ab number badalne se nahin badalti */
  const [ownKey, setOwnKey] = useState(false);
  const [bulk, setBulk] = useState('');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState(PAGE);
  const [edit, setEdit] = useState<{ id: number; name: string; key: string } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const r = await adminJson<{ items: AdminStudent[] }>(URL_);
    if (r.ok) setItems(r.data.items);
    else setError(r.message);
  }
  useEffect(() => {
    void load();
  }, []);

  async function run<T>(url: string, init: { method?: string; body?: unknown }, done: (d: T) => string): Promise<boolean> {
    setBusy(true);
    setNotice('');
    setError('');
    const r = await adminJson<T>(url, init);
    setBusy(false);
    if (!r.ok) {
      setError(r.message);
      return false;
    }
    setNotice(done(r.data));
    await load();
    return true;
  }

  const add = (text: string) =>
    run<{ added: number; existing: string[] }>(URL_, { body: { action: 'add', text } }, (d) => {
      const old = d.existing;
      return `${d.added} student save.${old.length ? ` ${old.length} ka number pehle se hai (chhor diye): ${old.slice(0, 10).join(', ')}${old.length > 10 ? '…' : ''}` : ''}`;
    });

  async function addOne(e: Event) {
    e.preventDefault();
    if (await add(JSON.stringify([form]))) {
      setForm({ name: '', phone: '', key: '' });
      setOwnKey(false);
    }
  }

  async function onFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    setNotice('');
    setError('');
    if (!f) return;
    if (!/\.(csv|json|txt)$/i.test(f.name)) return setError('Sirf .csv ya .json file chunein (Excel mein: Save As → CSV).');
    if (f.size > 90_000) return setError('File bari hai. Ek dafa mein 500 students tak.');
    setBulk(await f.text());
    setNotice(`"${f.name}" khul gayi. Ab "Sab save karein" dabayen.`);
  }

  const k = q.trim().toLowerCase();
  const digits = k.replace(/\D/g, '');
  const list = (items ?? []).filter((s) => !k || s.name.toLowerCase().includes(k) || (digits.length > 0 && (s.phone.includes(digits) || s.key.includes(digits))));

  return (
    <div class="flex flex-col gap-4">
      <section class="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
        <h2 class="text-lg">Student daalein</h2>
        <form onSubmit={addOne} class="grid gap-3 sm:grid-cols-3" data-student-form>
          <label class="flex flex-col gap-1 text-sm font-medium">
            Naam
            <input value={form.name} maxLength={60} autocomplete="off" onInput={(e) => { const name = (e.target as HTMLInputElement).value; setForm((f) => ({ ...f, name })); }} class={field} data-f-name />
          </label>
          <label class="flex flex-col gap-1 text-sm font-medium">
            Phone number
            <input
              type="tel"
              value={form.phone}
              autocomplete="off"
              placeholder="03001234567"
              onInput={(e) => {
                const phone = (e.target as HTMLInputElement).value;
                setForm((f) => ({ ...f, phone, key: ownKey ? f.key : defaultKey(phone) }));
              }}
              class={field}
              data-f-phone
            />
          </label>
          <label class="flex flex-col gap-1 text-sm font-medium">
            Access key (4 hindse)
            <input
              inputMode="numeric"
              maxLength={4}
              value={form.key}
              autocomplete="off"
              placeholder="number ke aakhri 4"
              onInput={(e) => {
                const key = (e.target as HTMLInputElement).value;
                setOwnKey(key !== '');
                setForm((f) => ({ ...f, key }));
              }}
              class={`${field} tabular`}
              data-f-key
            />
          </label>
          <button type="submit" disabled={busy || !form.name.trim() || !form.phone.trim()} class={`${btn} bg-primary text-on-primary disabled:opacity-60 sm:col-span-3`} data-student-save>
            Student save karein
          </button>
        </form>
        <details class="text-sm">
          <summary class="flex min-h-[44px] cursor-pointer items-center font-medium" data-bulk-open>
            Bohat se students ek sath (CSV / JSON) ▾
          </summary>
          <div class="flex flex-col gap-3">
            <p class="text-muted">Har line: naam, number, aur chahein to key. Key na likhein to number ke aakhri 4 hindse. Excel se copy karke bhi paste kar sakte hain.</p>
            <input type="file" accept=".csv,.json,.txt" onChange={onFile} disabled={busy} class="min-h-[44px] w-full" aria-label="CSV ya JSON file" />
            <textarea
              rows={5}
              value={bulk}
              disabled={busy}
              onInput={(e) => setBulk((e.target as HTMLTextAreaElement).value)}
              placeholder={'student_name,student_phone\nAli Raza,03001234567'}
              class="rounded-lg border border-border bg-surface p-2 font-mono text-sm"
              aria-label="Students ki list"
              spellcheck={false}
              data-bulk
            />
            <button type="button" disabled={busy || !bulk.trim()} onClick={async () => (await add(bulk)) && setBulk('')} class={`${btn} bg-primary text-on-primary disabled:opacity-60`} data-bulk-save>
              Sab save karein
            </button>
          </div>
        </details>
        <Notice text={notice} />
        <ErrorList message={error} />
      </section>

      {!items ? (
        !error && <p class="text-muted">Load ho raha hai…</p>
      ) : (
        <>
          <input
            type="search"
            aria-label="Student dhoondein"
            placeholder="Naam, number ya key se dhoondein"
            value={q}
            onInput={(e) => {
              setQ((e.target as HTMLInputElement).value);
              setShown(PAGE);
            }}
            class={field}
          />
          <p class="text-sm text-muted">
            <span class="tabular font-semibold text-text">{list.length}</span> student{k ? ' mile' : ''}
          </p>
          <ul class="flex flex-col gap-3">
            {list.slice(0, shown).map((s) => (
              <li key={s.id} class={`flex flex-col gap-2 rounded-xl border bg-surface p-3 ${s.active ? 'border-border' : 'border-warn'}`} data-student={s.phone}>
                <div class="flex items-start justify-between gap-2">
                  <h3 class="break-words text-base">{s.name}</h3>
                  <span class={`shrink-0 text-xs font-semibold ${s.active ? 'text-correct' : 'text-warn'}`}>● {s.active ? 'Active' : 'Band'}</span>
                </div>
                {edit?.id === s.id ? (
                  <form
                    class="flex flex-wrap items-end gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (await run(URL_, { body: { action: 'update', id: s.id, name: edit.name, key: edit.key } }, () => `${edit.name.trim()} ki maloomat badal di.`)) setEdit(null);
                    }}
                  >
                    <label class="flex flex-1 flex-col gap-1 text-sm">
                      Naam
                      <input value={edit.name} maxLength={60} onInput={(e) => { const name = (e.target as HTMLInputElement).value; setEdit((x) => x && { ...x, name }); }} class={`${field} min-w-[9rem]`} />
                    </label>
                    <label class="flex flex-col gap-1 text-sm">
                      Key
                      <input inputMode="numeric" maxLength={4} value={edit.key} onInput={(e) => { const key = (e.target as HTMLInputElement).value; setEdit((x) => x && { ...x, key }); }} class="tabular min-h-[44px] w-20 rounded-lg border border-border bg-surface px-3" data-edit-key />
                    </label>
                    <button type="submit" disabled={busy} class={`${btn} bg-primary text-on-primary`} data-edit-save>
                      Save karein
                    </button>
                    <button type="button" onClick={() => setEdit(null)} class={`${btn} border border-border`}>
                      Wapas
                    </button>
                  </form>
                ) : (
                  <>
                    <p class="tabular text-sm">
                      {toDisplay(s.phone)} · Key: <strong data-key>{s.key}</strong>
                    </p>
                    <div class="flex flex-wrap gap-2">
                      <button type="button" onClick={() => setEdit({ id: s.id, name: s.name, key: s.key })} class={`${btn} border border-border`} data-edit>
                        Key badlein
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => run(URL_, { body: { action: 'active', id: s.id, active: !s.active } }, () => `${s.name}: ${s.active ? 'band' : 'active'} kar diya.`)}
                        class={`${btn} border border-border`}
                        data-toggle
                      >
                        {s.active ? 'Band karein' : 'Active karein'}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => confirm(`${s.name} aur us ke saare quiz nateeje hamesha ke liye mitayen?`) && run(`${URL_}/${s.id}`, { method: 'DELETE' }, () => `${s.name} mita diya.`)}
                        class={`${btn} border border-border text-wrong`}
                      >
                        Mitayen
                      </button>
                    </div>
                  </>
                )}
              </li>
            ))}
          </ul>
          {list.length === 0 && <p class="text-muted">{k ? 'Koi student nahin mila.' : 'Abhi koi student nahin.'}</p>}
          {list.length > shown && (
            <button type="button" onClick={() => setShown(shown + PAGE)} class={`${btn} border border-border`}>
              Aur dikhayen ({list.length - shown})
            </button>
          )}
        </>
      )}
    </div>
  );
}
