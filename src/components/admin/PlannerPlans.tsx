// spec: F35-AC12..AC15 — har student ka planner: kai JSON files ek sath, save se pehle jaanch, list, din, badalna, mitana (E44)
import { useEffect, useRef, useState } from 'preact/hooks';
import { adminJson } from '../../lib/admin-fetch';
import { toDisplay } from '../../lib/phone';
import { pkDate } from '../../lib/pkdate';
import { checkPlan, PLAN_BODY_LIMIT, PLAN_LIMITS as L, splitPlans, type AdminPlan, type AdminPlanDay, type Plan, type PlanQuestion } from '../../lib/planner-plan';
import { ErrorList, Notice } from './PlannerTab';

const btn = 'min-h-[44px] rounded-lg px-3 text-sm font-semibold disabled:opacity-60';
const field = 'min-h-[44px] w-full rounded-lg border border-border bg-surface px-3';
const URL_ = '/api/admin/planner/plans';
const LETTERS = 'ABCDE';
const SAMPLE = `{
  "roll_number": "GVS-101",
  "name": "Ali Khan",
  "phone": "03001234567",
  "exam_date": "2027-02-15",
  "days": [
    {
      "date": "2027-01-01",
      "work": "Biology Chapter 1, Physics Chapter 2",
      "mcqs": [
        {
          "subject": "Biology",
          "question": "…?",
          "options": ["…", "…", "…", "…"],
          "correct": "A",
          "explanation": "…"
        }
      ]
    }
  ]
}`;

/** Ek student ka planner jo file se nikla: ya to theek (plan), ya ghaltiyan */
interface Entry {
  from: string;
  raw: unknown;
  plan?: Plan;
  errors: string[];
  saved?: string;
}
type Imported = { roll: string; name: string; created: boolean; added: number; updated: number; kept: number; pruned: number; extra: number };

function readText(from: string, text: string): Entry[] {
  const s = splitPlans(text);
  if (!s.ok) return [{ from, raw: null, errors: [s.message] }];
  return s.items.map((raw, i) => {
    const c = checkPlan(raw);
    const at = s.items.length > 1 ? `${from}, student ${i + 1}` : from;
    return c.ok ? { from: at, raw, plan: c.plan, errors: [] } : { from: at, raw, errors: c.errors };
  });
}

const savedText = (d: Imported) =>
  [
    `${d.created ? 'Naya student' : 'Planner badal diya'}. Roll number: ${d.roll}. ${d.added} naye din`,
    d.updated ? `${d.updated} badle` : '',
    d.kept ? `${d.kept} waise hi (student shuru kar chuka)` : '',
    d.pruned ? `${d.pruned} hataye` : '',
    d.extra ? `${d.extra} purane din file mein nahin the, woh rahe` : '',
  ]
    .filter(Boolean)
    .join(', ') + '.';

function Days(p: { student: AdminPlan; onChange: () => void }) {
  const [days, setDays] = useState<AdminPlanDay[] | null>(null);
  const [open, setOpen] = useState<{ id: number; questions: PlanQuestion[] } | null>(null);
  const [error, setError] = useState('');
  const today = pkDate();

  async function load() {
    const r = await adminJson<{ days: AdminPlanDay[] }>(`${URL_}?student=${p.student.id}`);
    if (r.ok) setDays(r.data.days);
    else setError(r.message);
  }
  useEffect(() => {
    void load();
  }, []);

  async function show(d: AdminPlanDay) {
    if (open?.id === d.id) return setOpen(null);
    setError('');
    const r = await adminJson<{ questions: PlanQuestion[] }>(`${URL_}?day=${d.id}`);
    if (r.ok) setOpen({ id: d.id, questions: r.data.questions });
    else setError(r.message);
  }
  async function remove(d: AdminPlanDay) {
    if (!confirm(`${p.student.name} ka ${d.date} ka quiz mitayen?`)) return;
    setError('');
    const r = await adminJson(URL_, { body: { action: 'delete-day', id: d.id } });
    if (!r.ok) setError(r.message);
    await load();
    p.onChange();
  }
  async function reset(d: AdminPlanDay) {
    if (!confirm(`${p.student.name} ki ${d.date} ki saari koshishein mitayen? Student yeh quiz naye sire se de sake ga.`)) return;
    setError('');
    const r = await adminJson(URL_, { body: { action: 'reset-day', id: d.id } });
    if (!r.ok) setError(r.message);
    await load();
    p.onChange();
  }
  const state = (d: AdminPlanDay) =>
    d.best !== null ? `✓ ${d.best}/${d.count}` : d.used ? 'Shuru kiya, jama nahin' : d.date === today ? 'Aaj' : d.date > today ? 'Aane wala' : 'Nahin diya';

  return (
    <div class="flex flex-col gap-2 border-t border-border pt-2" data-days>
      <ErrorList message={error} />
      {!days && !error && <p class="text-sm text-muted">Load ho raha hai…</p>}
      <ul class="flex flex-col divide-y divide-border">
        {days?.map((d) => (
          <li key={d.id} class="flex flex-col gap-2 py-2" data-day={d.date}>
            <div class="flex items-start justify-between gap-2 text-sm">
              <p class="tabular font-semibold">{d.date}</p>
              <p class={`shrink-0 text-xs font-semibold ${d.best !== null ? 'text-correct' : !d.used && d.date < today ? 'text-warn' : 'text-muted'}`}>{state(d)}</p>
            </div>
            <p class="break-words text-sm">{d.work}</p>
            {d.used && (
              <p class="tabular text-xs text-muted" data-scores>
                Koshishein: {d.scores}
              </p>
            )}
            <div class="flex flex-wrap gap-2">
              <button type="button" onClick={() => void show(d)} aria-expanded={open?.id === d.id} class={`${btn} border border-border`} data-show-questions>
                {open?.id === d.id ? 'Sawal chhupayen' : `${d.count} sawal dekhein`}
              </button>
              {d.used && (
                <button type="button" onClick={() => void reset(d)} class={`${btn} border border-border text-wrong`} data-reset-day>
                  Reset
                </button>
              )}
              {!d.used && (
                <button type="button" onClick={() => void remove(d)} class={`${btn} border border-border text-wrong`} data-delete-day>
                  Din mitayen
                </button>
              )}
            </div>
            {open?.id === d.id && (
              <ol class="flex list-decimal flex-col gap-3 pl-6 text-sm">
                {open.questions.map((x, i) => (
                  <li key={i} class="break-words">
                    {x.subject && <p class="text-xs font-semibold text-muted">{x.subject}</p>}
                    <p class="font-medium">{x.question}</p>
                    <ul>
                      {x.options.map((o, j) => (
                        <li key={j} class={j === x.correctIndex ? 'font-semibold text-correct' : ''}>
                          {LETTERS[j]}. {o} {j === x.correctIndex && '✓'}
                        </li>
                      ))}
                    </ul>
                    {x.explanation && <p class="text-muted">{x.explanation}</p>}
                  </li>
                ))}
              </ol>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function PlannerPlans() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [text, setText] = useState('');
  const [prune, setPrune] = useState(false);
  const [items, setItems] = useState<AdminPlan[] | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<number | null>(null);
  const [edit, setEdit] = useState<{ id: number; roll: string; name: string; phone: string; examDate: string; seconds: string } | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = useRef(0);

  async function load(offset = 0) {
    const n = ++latest.current;
    const r = await adminJson<{ items: AdminPlan[]; hasMore: boolean }>(`${URL_}?q=${encodeURIComponent(q.trim())}&offset=${offset}`);
    if (n !== latest.current) return; // is dauran nayi search ho gayi
    if (!r.ok) return setError(r.message);
    setItems((old) => (offset ? [...(old ?? []), ...r.data.items] : r.data.items));
    setHasMore(r.data.hasMore);
  }
  useEffect(() => {
    const t = setTimeout(() => void load(), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [q]);

  function preview(list: Entry[]) {
    setNotice('');
    setError('');
    if (list.length > L.files) {
      setEntries([]);
      return setError(`Ek dafa mein ${L.files} students tak (${list.length} hain).`);
    }
    // Do files mein ek hi roll number: doosri pehli ko badal deti
    const seen = new Map<string, string>();
    for (const e of list) {
      const roll = e.plan?.roll;
      if (!roll) continue;
      const before = seen.get(roll);
      if (before) {
        e.errors = [`Roll number ${roll} "${before}" mein bhi hai.`];
        e.plan = undefined;
      } else seen.set(roll, e.from);
    }
    setEntries(list);
  }
  async function onFiles(e: Event) {
    const input = e.target as HTMLInputElement;
    const files = [...(input.files ?? [])];
    input.value = '';
    if (!files.length) return;
    const out: Entry[] = [];
    for (const f of files) {
      if (!/\.(json|txt)$/i.test(f.name)) out.push({ from: f.name, raw: null, errors: ['Sirf .json file chalti hai.'] });
      else if (f.size > PLAN_BODY_LIMIT * 5) out.push({ from: f.name, raw: null, errors: ['File bohat bari hai (10 MB tak).'] });
      else out.push(...readText(f.name, await f.text()));
    }
    preview(out);
  }

  const bad = entries.filter((e) => e.errors.length).length;
  const ready = entries.filter((e) => e.plan && !e.saved);

  async function saveAll() {
    setBusy(true);
    setNotice('');
    setError('');
    const next = entries.map((e) => ({ ...e }));
    let done = 0;
    for (const e of next) {
      if (!e.plan || e.saved) continue;
      const r = await adminJson<Imported>(URL_, { body: { action: 'import', plan: e.raw, prune } });
      if (r.ok) {
        e.saved = savedText(r.data);
        done++;
      } else {
        // Plan rehta hai: internet ka masla ho to "Save karein" dobara dabayen
        e.errors = r.message.split('\n');
      }
      setEntries([...next]);
      if (!r.ok && (r.status === 0 || r.status >= 500)) break;
      if (r.ok) e.errors = [];
    }
    setBusy(false);
    setNotice(`${done} student save.`);
    setText('');
    await load();
  }

  async function run(body: unknown, done: string, id?: number): Promise<boolean> {
    setBusy(true);
    setNotice('');
    setError('');
    const r = id ? await adminJson(`${URL_}/${id}`, { method: 'DELETE' }) : await adminJson(URL_, { body });
    setBusy(false);
    if (!r.ok) {
      setError(r.message);
      return false;
    }
    setNotice(done);
    await load();
    return true;
  }
  const setE = (k: 'roll' | 'name' | 'phone' | 'examDate' | 'seconds') => (e: Event) => {
    const value = (e.target as HTMLInputElement).value;
    setEdit((x) => x && { ...x, [k]: value });
  };

  return (
    <div class="flex flex-col gap-4" data-plans>
      <section class="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
        <h2 class="text-lg">Students ke planner daalein (JSON)</h2>
        <label class="flex flex-col gap-1 text-sm">
          <span class="font-medium">.json files chunein (kai ek sath bhi)</span>
          <input type="file" accept=".json,.txt,application/json" multiple onChange={onFiles} disabled={busy} class="min-h-[44px] w-full text-sm" data-plan-files />
        </label>
        <details class="text-sm">
          <summary class="flex min-h-[44px] cursor-pointer items-center font-medium">Ya JSON paste karein ▾</summary>
          <div class="flex flex-col gap-2">
            <textarea
              rows={7}
              value={text}
              disabled={busy}
              onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
              class="rounded-lg border border-border bg-surface p-2 font-mono text-sm"
              aria-label="Planner ka JSON"
              spellcheck={false}
              data-plan-text
            />
            <button type="button" disabled={busy || !text.trim()} onClick={() => preview(readText('Paste', text))} class={`${btn} border border-border`} data-plan-check>
              Jaanch karein
            </button>
          </div>
        </details>

        {entries.length > 0 && (
          <div class="flex flex-col gap-3" data-preview>
            <ul class="flex flex-col gap-2">
              {entries.map((e, i) => (
                <li key={i} class={`flex flex-col gap-1 rounded-lg border p-3 text-sm ${e.errors.length ? 'border-wrong' : 'border-border'}`} data-entry={e.saved ? 'saved' : e.errors.length ? 'bad' : 'ok'}>
                  <p class="break-words text-xs text-muted">{e.from}</p>
                  {e.plan && (
                    <>
                      <p class="break-words font-semibold">
                        {e.plan.name} · {e.plan.roll ?? 'roll number khud banega'}
                      </p>
                      <p class="tabular text-muted">
                        {e.plan.days.length} din, {e.plan.days.reduce((n, d) => n + d.questions.length, 0)} sawal · {e.plan.days[0].date} se {e.plan.days[e.plan.days.length - 1].date} · Exam {e.plan.examDate}
                      </p>
                    </>
                  )}
                  {e.saved && <p class="font-medium text-correct">✓ {e.saved}</p>}
                  {e.errors.length > 0 && (
                    <ul class="flex flex-col gap-1 break-words text-wrong">
                      {e.errors.map((x, j) => (
                        <li key={j}>{x}</li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
            {ready.length > 0 && (
              <>
                {bad > 0 && <p class="text-sm font-medium text-warn">{bad} mein ghalti hai. Laal wale theek karke dobara daalein.</p>}
                <label class="flex min-h-[44px] items-center gap-3 text-sm">
                  <input type="checkbox" checked={prune} onChange={(e) => setPrune((e.target as HTMLInputElement).checked)} class="h-5 w-5 shrink-0" data-prune />
                  Purane planner ke jo din nayi file mein nahin, unhein hata dein (jo student de chuka woh rahenge)
                </label>
                <button type="button" onClick={() => void saveAll()} disabled={busy} class={`${btn} bg-primary text-on-primary`} data-plan-save>
                  {busy ? 'Save ho raha hai…' : `${ready.length} student save karein`}
                </button>
              </>
            )}
          </div>
        )}
        <Notice text={notice} />
        <ErrorList message={error} />
        <details class="text-sm">
          <summary class="flex min-h-[44px] cursor-pointer items-center font-medium">JSON ki shakal aur qaide ▾</summary>
          <pre class="overflow-x-auto rounded-lg bg-surface-2 p-3 text-xs">{SAMPLE}</pre>
          <ul class="mt-2 flex list-disc flex-col gap-1 pl-5 text-muted">
            <li>
              Har din {L.minMcqs} se {L.maxMcqs} sawal, har sawal ke {L.minOptions} se {L.maxOptions} options. "correct": sahih option ka harf.
            </li>
            <li>Har student ki alag file, ya ek file mein kai students: [ … , … ].</li>
            <li>roll_number na likhein to system khud banata hai. subject aur explanation ikhtiyari hain.</li>
            <li>Ikhtiyari: "seconds_per_question" (warna 15) aur "max_attempts" (warna 3).</li>
            <li>Wohi roll number dobara daalein to planner badal jata hai. Jo din student shuru kar chuka woh nahin badalta.</li>
          </ul>
        </details>
      </section>

      <input type="search" aria-label="Student dhoondein" placeholder="Naam, roll number ya phone se dhoondein" value={q} onInput={(e) => setQ((e.target as HTMLInputElement).value)} class={field} data-plan-search />
      {!items ? (
        !error && <p class="text-muted">Load ho raha hai…</p>
      ) : items.length === 0 ? (
        <p class="text-muted">{q.trim() ? 'Koi student nahin mila.' : 'Abhi koi student nahin.'}</p>
      ) : (
        <ul class="flex flex-col gap-3">
          {items.map((s) => (
            <li key={s.id} class={`flex flex-col gap-2 rounded-xl border bg-surface p-3 ${s.active ? 'border-border' : 'border-warn'}`} data-plan={s.roll}>
              <div class="flex items-start justify-between gap-2">
                <h3 class="break-words text-base">{s.name}</h3>
                <span class={`shrink-0 text-xs font-semibold ${s.active ? 'text-correct' : 'text-warn'}`}>● {s.active ? 'Active' : 'Band'}</span>
              </div>
              {edit?.id === s.id ? (
                <form
                  class="grid gap-2 sm:grid-cols-2"
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const { seconds, ...rest } = edit;
                    if (await run({ action: 'update', ...rest, seconds: Number(seconds) }, `${edit.name.trim()} ki maloomat badal di.`)) setEdit(null);
                  }}
                >
                  <label class="flex flex-col gap-1 text-sm">
                    Naam
                    <input value={edit.name} maxLength={60} onInput={setE('name')} class={field} data-e-name />
                  </label>
                  <label class="flex flex-col gap-1 text-sm">
                    Roll number
                    <input value={edit.roll} maxLength={20} onInput={setE('roll')} class={field} data-e-roll />
                  </label>
                  <label class="flex flex-col gap-1 text-sm">
                    Phone number
                    <input type="tel" value={edit.phone} onInput={setE('phone')} class={field} />
                  </label>
                  <label class="flex flex-col gap-1 text-sm">
                    Exam ki tareekh
                    <input type="date" value={edit.examDate} onInput={setE('examDate')} class={field} />
                  </label>
                  <label class="flex flex-col gap-1 text-sm">
                    Har sawal ke second
                    <input type="number" inputMode="numeric" min={5} max={120} value={edit.seconds} onInput={setE('seconds')} class={field} />
                  </label>
                  <div class="flex items-end gap-2">
                    <button type="submit" disabled={busy} class={`${btn} bg-primary text-on-primary`} data-e-save>
                      Save karein
                    </button>
                    <button type="button" onClick={() => setEdit(null)} class={`${btn} border border-border`}>
                      Wapas
                    </button>
                  </div>
                </form>
              ) : (
                <>
                  <p class="tabular text-sm">
                    Roll number: <strong data-roll>{s.roll}</strong> · {toDisplay(s.phone)}
                  </p>
                  <p class="tabular text-xs text-muted">
                    Exam {s.examDate} · {s.days} din · aaj tak {s.due} mein se <span data-done>{s.done}</span> diye · {s.seconds} second · {s.maxAttempts} koshishein
                  </p>
                  <div class="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setOpen(open === s.id ? null : s.id)} aria-expanded={open === s.id} class={`${btn} border border-border`} data-show-days>
                      {open === s.id ? 'Din chhupayen' : 'Din dekhein'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEdit({ id: s.id, roll: s.roll, name: s.name, phone: s.phone, examDate: s.examDate, seconds: String(s.seconds) })}
                      class={`${btn} border border-border`}
                      data-edit
                    >
                      Badlein
                    </button>
                    <button type="button" disabled={busy} onClick={() => void run({ action: 'active', id: s.id, active: !s.active }, `${s.name}: ${s.active ? 'band' : 'active'} kar diya.`)} class={`${btn} border border-border`} data-toggle>
                      {s.active ? 'Band karein' : 'Active karein'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => confirm(`${s.name}, us ka poora planner aur saare nateeje hamesha ke liye mitayen?`) && void run(null, `${s.name} mita diya.`, s.id)}
                      class={`${btn} border border-border text-wrong`}
                      data-delete
                    >
                      Mitayen
                    </button>
                  </div>
                </>
              )}
              {open === s.id && <Days student={s} onChange={() => void load()} />}
            </li>
          ))}
        </ul>
      )}
      {hasMore && (
        <button type="button" onClick={() => void load(items?.length ?? 0)} class={`${btn} border border-border`}>
          Aur dikhayen
        </button>
      )}
    </div>
  );
}
