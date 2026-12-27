// spec: F35-AC1, AC2 — planner quizzes: JSON paste/.json file, list, on/off, har sawal ka waqt, sawal dekhna, mitana (E40)
import { useEffect, useState } from 'preact/hooks';
import { adminJson } from '../../lib/admin-fetch';
import { pkDate } from '../../lib/pkdate';
import { isSeconds, PLANNER_BODY_LIMIT, PLANNER_LIMITS as L, SECONDS_MSG, type AdminQuiz, type PlannerQuestion } from '../../lib/planner-rules';
import PlannerAttempts from './PlannerAttempts';
import { ErrorList, Notice } from './PlannerTab';

const btn = 'min-h-[44px] rounded-lg px-3 text-sm font-semibold';
const URL_ = '/api/admin/planner/quizzes';
const LETTERS = 'ABCDE';
const SAMPLE = `[
  {
    "day_number": 1,
    "quiz_date": "2027-01-01",
    "topic": "Aaj ke planner ka topic",
    "questions": [
      { "question": "…?", "options": ["…", "…", "…", "…"], "correctIndex": 0, "explanation": "…" }
    ]
  }
]`;

export default function PlannerQuizzes() {
  const [items, setItems] = useState<AdminQuiz[] | null>(null);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ id: number; questions: PlannerQuestion[] } | null>(null);
  const [attempts, setAttempts] = useState<number | null>(null);
  const [edit, setEdit] = useState<{ id: number; seconds: string } | null>(null);
  const today = pkDate();

  async function load() {
    const r = await adminJson<{ items: AdminQuiz[] }>(URL_);
    if (r.ok) setItems(r.data.items);
    else setError(r.message);
  }
  useEffect(() => {
    void load();
  }, []);

  async function onFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    setNotice('');
    setError('');
    if (!f) return;
    if (!/\.(json|txt)$/i.test(f.name)) return setError('Sirf .json file chunein.');
    if (f.size > PLANNER_BODY_LIMIT) return setError('File 600 KB se bari hai. Kam din ke quizzes bhejein.');
    setText(await f.text());
    setNotice(`"${f.name}" khul gayi. Ab "Jaanch kar save karein" dabayen.`);
  }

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

  async function save() {
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      setNotice('');
      return setError('JSON sahih nahin (koi comma, quote ya bracket reh gaya hai).');
    }
    const saved = await run<{ added: number; updated: number }>(URL_, { body: { action: 'import', data } }, (d) => `${d.added} naye quiz save, ${d.updated} purane badle.`);
    if (saved) {
      setText('');
      setOpen(null);
    }
  }

  async function show(q: AdminQuiz) {
    if (open?.id === q.id) return setOpen(null);
    setBusy(true);
    setError('');
    const r = await adminJson<{ questions: PlannerQuestion[] }>(`${URL_}?id=${q.id}`);
    setBusy(false);
    if (r.ok) setOpen({ id: q.id, questions: r.data.questions });
    else setError(r.message);
  }

  async function saveSeconds() {
    if (!edit) return;
    const n = Number(edit.seconds);
    if (!edit.seconds.trim() || !isSeconds(n)) return setError(SECONDS_MSG);
    if (await run(URL_, { body: { action: 'seconds', id: edit.id, seconds: n } }, () => 'Waqt badal diya.')) setEdit(null);
  }

  return (
    <div class="flex flex-col gap-4">
      <section class="flex flex-col gap-3 rounded-xl border border-border bg-surface p-4">
        <h2 class="text-lg">Quizzes daalein (JSON)</h2>
        <label class="flex flex-col gap-1 text-sm">
          <span class="font-medium">.json file chunein</span>
          <input type="file" accept=".json,.txt,application/json" onChange={onFile} disabled={busy} class="min-h-[44px] w-full text-sm" data-quiz-file />
        </label>
        <label for="planner-json" class="text-sm font-medium">
          Ya yahan paste karein
        </label>
        <textarea
          id="planner-json"
          rows={7}
          value={text}
          disabled={busy}
          onInput={(e) => setText((e.target as HTMLTextAreaElement).value)}
          placeholder={SAMPLE}
          class="rounded-lg border border-border bg-surface p-2 font-mono text-sm"
          spellcheck={false}
        />
        <button type="button" onClick={save} disabled={busy || !text.trim()} class={`${btn} bg-primary text-on-primary disabled:opacity-60`} data-quiz-save>
          {busy ? 'Ruk jayen…' : 'Jaanch kar save karein'}
        </button>
        <Notice text={notice} />
        <ErrorList message={error} />
        <details class="text-sm">
          <summary class="flex min-h-[44px] cursor-pointer items-center font-medium">JSON ki shakal aur qaide ▾</summary>
          <pre class="overflow-x-auto rounded-lg bg-surface-2 p-3 text-xs">{SAMPLE}</pre>
          <ul class="mt-2 flex list-disc flex-col gap-1 pl-5 text-muted">
            <li>Har quiz mein poore {L.mcqs} sawal; ek tareekh par ek quiz.</li>
            <li>correctIndex: pehla option 0, doosra 1, teesra 2, chautha 3.</li>
            <li>Ikhtiyari: "seconds_per_question" (warna {L.defaultSeconds}) aur "max_attempts" (warna {L.maxAttempts}).</li>
            <li>Ek bhi ghalti ho to kuch save nahin hota. Wohi tareekh dobara daalein to quiz badal jata hai.</li>
          </ul>
        </details>
      </section>

      {!items ? (
        !error && <p class="text-muted">Load ho raha hai…</p>
      ) : items.length === 0 ? (
        <p class="text-muted">Abhi koi quiz nahin.</p>
      ) : (
        <>
          <p class="text-sm text-muted">
            Kul <span class="tabular font-semibold text-text">{items.length}</span> quizzes
          </p>
          <ul class="flex flex-col gap-3">
            {items.map((q) => (
              <li key={q.id} class={`flex flex-col gap-2 rounded-xl border bg-surface p-3 ${q.date === today ? 'border-primary' : 'border-border'}`} data-quiz={q.date}>
                <div class="flex items-start justify-between gap-2">
                  <h3 class="text-base">
                    Day {q.day} <span class="tabular font-normal text-muted">· {q.date}</span>
                    {q.date === today && <span class="ml-2 rounded-full bg-primary px-2 py-0.5 text-xs text-on-primary">Aaj</span>}
                  </h3>
                  <span class={`shrink-0 text-xs font-semibold ${q.active ? 'text-correct' : 'text-warn'}`}>● {q.active ? 'Active' : 'Band'}</span>
                </div>
                <p class="break-words text-sm">{q.topic}</p>
                <p class="text-xs text-muted">
                  Har sawal {q.seconds} second · {q.maxAttempts} koshishein{q.hasAttempts ? ' · students shuru kar chuke' : ''}
                </p>
                {edit?.id === q.id ? (
                  <div class="flex flex-wrap items-end gap-2">
                    <label class="flex flex-col gap-1 text-sm">
                      Har sawal ke second
                      <input
                        type="number"
                        inputMode="numeric"
                        min={L.minSeconds}
                        max={L.maxSeconds}
                        value={edit.seconds}
                        onInput={(e) => setEdit({ id: q.id, seconds: (e.target as HTMLInputElement).value })}
                        class="min-h-[44px] w-28 rounded-lg border border-border bg-surface px-3"
                      />
                    </label>
                    <button type="button" disabled={busy} onClick={saveSeconds} class={`${btn} bg-primary text-on-primary`}>
                      Save karein
                    </button>
                    <button type="button" onClick={() => setEdit(null)} class={`${btn} border border-border`}>
                      Wapas
                    </button>
                  </div>
                ) : (
                  <div class="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => run(URL_, { body: { action: 'active', id: q.id, active: !q.active } }, () => `Day ${q.day} ${q.active ? 'band kar diya' : 'active kar diya'}.`)}
                      class={`${btn} border border-border`}
                      data-toggle
                    >
                      {q.active ? 'Band karein' : 'Active karein'}
                    </button>
                    <button type="button" disabled={busy} onClick={() => show(q)} aria-expanded={open?.id === q.id} class={`${btn} border border-border`}>
                      {open?.id === q.id ? 'Sawal chhupayen' : 'Sawal dekhein'}
                    </button>
                    {(q.hasAttempts || attempts === q.id) && (
                      <button type="button" onClick={() => setAttempts(attempts === q.id ? null : q.id)} aria-expanded={attempts === q.id} class={`${btn} border border-border`} data-show-attempts>
                        Koshishein
                      </button>
                    )}
                    <button type="button" onClick={() => setEdit({ id: q.id, seconds: String(q.seconds) })} class={`${btn} border border-border`}>
                      Waqt badlein
                    </button>
                    {!q.hasAttempts && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => confirm(`Day ${q.day} (${q.date}) ka quiz mitayen?`) && run(`${URL_}/${q.id}`, { method: 'DELETE' }, () => `Day ${q.day} mita diya.`)}
                        class={`${btn} border border-border text-wrong`}
                      >
                        Mitayen
                      </button>
                    )}
                  </div>
                )}
                {attempts === q.id && <PlannerAttempts quizId={q.id} onChange={load} />}
                {open?.id === q.id && (
                  <ol class="flex list-decimal flex-col gap-3 pl-6 text-sm">
                    {open.questions.map((x, i) => (
                      <li key={i}>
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
        </>
      )}
    </div>
  );
}
