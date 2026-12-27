// spec: F35-AC5..AC8 — planner quiz: phone + key, shuru, ek waqt mein ek sawal (ulti ginti), Dobara / Final submit, jawab aur tashreeh
import { useEffect, useRef, useState } from 'preact/hooks';
import type { AttemptScore, PlannerState } from '../../lib/planner-rules';

const PHONE_KEY = 'gvs.planner.v1';
const NET = 'Internet ya server ka masla. Dobara koshish karein.';
const LETTERS = 'ABCDE';
const btn = 'inline-flex min-h-[48px] w-full items-center justify-center rounded-lg px-4 font-semibold disabled:opacity-60';
const field = 'min-h-[48px] w-full rounded-lg border border-border bg-surface px-3 text-lg';

interface Attempt {
  id: number;
  n: number;
  questions: { question: string; options: string[] }[];
}
interface Reply {
  state: PlannerState;
  attempt?: Attempt;
  message?: string;
}
type Answers = (number | null)[];
type Phase = { k: 'gate' } | { k: 'ready' } | { k: 'test'; attempt: Attempt } | { k: 'send'; attempt: Attempt; answers: Answers; stuck: boolean };

async function post(path: string, body: unknown): Promise<{ ok: true; data: Reply } | { ok: false; message: string; /** dobara bhejne se faida ho sakta hai */ retry: boolean }> {
  try {
    const res = await fetch(`/api/daily-quiz/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
    const data = (await res.json()) as Reply & { ok?: boolean; error?: { message?: string } };
    if (res.ok && data.ok) return { ok: true, data };
    return { ok: false, message: data.error?.message ?? NET, retry: res.status >= 500 || res.status === 429 };
  } catch {
    return { ok: false, message: NET, retry: true };
  }
}

function savedPhone(): string {
  try {
    return localStorage.getItem(PHONE_KEY) ?? '';
  } catch {
    return '';
  }
}
function savePhone(p: string) {
  try {
    if (p) localStorage.setItem(PHONE_KEY, p);
    else localStorage.removeItem(PHONE_KEY);
  } catch {
    /* storage band: har dafa likhna pare ga */
  }
}

const scoreText = (a: AttemptScore, total: number) => (a.score === null ? 'jama nahin hui' : `${a.score}/${total}`);

function Test(p: { attempt: Attempt; seconds: number; onDone: (a: Answers) => void }) {
  const { questions } = p.attempt;
  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [left, setLeft] = useState(p.seconds);
  const at = useRef(0);
  const answers = useRef<Answers>(questions.map(() => null));
  const endAt = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);

  function next(from: number) {
    if (from !== at.current) return; // dohra tap, ya tap aur waqt ek sath
    at.current = from + 1;
    if (at.current >= questions.length) return p.onDone(answers.current);
    endAt.current = Date.now() + p.seconds * 1000;
    setLeft(p.seconds);
    setPicked(null);
    setIndex(at.current);
  }

  useEffect(() => {
    endAt.current = Date.now() + p.seconds * 1000;
    // Chhupi tab mein bhi asal ghari se
    const t = setInterval(() => {
      const ms = endAt.current - Date.now();
      if (ms <= 0) next(at.current);
      else setLeft(Math.ceil(ms / 1000));
    }, 100);
    return () => clearInterval(t);
  }, []);
  useEffect(() => heading.current?.focus({ preventScroll: true }), [index]);

  const q = questions[index];
  const hurry = left <= 5;
  return (
    <section class="flex flex-col gap-4" data-planner-test>
      <div class="flex items-center justify-between gap-2">
        <p class="tabular text-sm text-muted">
          Sawal <strong class="text-text" data-q-index>{index + 1}</strong> / {questions.length}
        </p>
        <p class={`tabular text-xl font-bold ${hurry ? 'text-warn' : ''}`} role="timer" aria-live="off" data-left>
          <span class="sr-only">Baqi second: </span>
          {left}
          <span aria-hidden="true">s</span>
        </p>
      </div>
      <div class="h-2 overflow-hidden rounded-full bg-surface-2" aria-hidden="true">
        <div class={`h-full ${hurry ? 'bg-warn' : 'bg-primary'}`} style={{ width: `${(left / p.seconds) * 100}%` }} />
      </div>
      <h2 ref={heading} tabIndex={-1} class="break-words text-lg font-semibold leading-snug outline-none">
        {q.question}
      </h2>
      <ul class="flex flex-col gap-2">
        {q.options.map((o, i) => (
          <li key={`${index}-${i}`}>
            <button
              type="button"
              aria-pressed={picked === i}
              onClick={() => {
                if (at.current !== index) return;
                answers.current[index] = i;
                setPicked(i);
              }}
              class={`flex min-h-[56px] w-full items-center gap-3 rounded-xl border-2 px-3 py-2 text-left ${picked === i ? 'border-primary bg-primary-soft font-semibold' : 'border-border bg-surface'}`}
              data-option={i}
            >
              <span class={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-bold ${picked === i ? 'border-primary bg-primary text-on-primary' : 'border-border'}`} aria-hidden="true">
                {LETTERS[i]}
              </span>
              <span class="min-w-0 flex-1 break-words">{o}</span>
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={() => next(index)} disabled={picked === null} class={`${btn} bg-primary text-on-primary`} data-next>
        {index + 1 === questions.length ? 'Jama karein' : 'Agla sawal'}
      </button>
    </section>
  );
}

function Review(p: { state: PlannerState }) {
  const { state: s } = p;
  return (
    <section class="flex flex-col gap-3" aria-labelledby="planner-review">
      <h2 id="planner-review" class="text-lg">
        Sahih jawab aur tashreeh
      </h2>
      {s.best !== null && s.attempts.length > 1 && <p class="text-sm text-muted">Neeche aap ki sab se behtar koshish ke jawab hain.</p>}
      <ol class="flex flex-col gap-3" data-review>
        {s.review?.map((r, i) => (
          <li key={i} class="flex flex-col gap-2 rounded-xl border border-border bg-surface p-3">
            <p class="break-words font-semibold">
              <span class="tabular text-muted">{i + 1}.</span> {r.question}
            </p>
            <ul class="flex flex-col gap-1 text-sm">
              {r.options.map((o, j) => {
                const right = j === r.correctIndex;
                const mine = j === r.picked;
                return (
                  <li key={j} class={`break-words ${right ? 'font-semibold text-correct' : mine ? 'font-semibold text-wrong' : ''}`}>
                    {LETTERS[j]}) {o}
                    {right && (mine ? ' ✓ aap ka jawab, sahih' : ' ✓ sahih jawab')}
                    {mine && !right && ' ✕ aap ka jawab'}
                  </li>
                );
              })}
            </ul>
            {r.picked === null && <p class="text-sm text-muted">Is sawal ka jawab nahin diya gaya.</p>}
            {r.explanation && <p class="break-words rounded-lg bg-surface-2 p-2 text-sm">Tashreeh: {r.explanation}</p>}
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function PlannerQuiz() {
  const [phone, setPhone] = useState('');
  const [key, setKey] = useState('');
  const [remembered, setRemembered] = useState(false);
  const [phase, setPhase] = useState<Phase>({ k: 'gate' });
  const [state, setState] = useState<PlannerState | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [note, setNote] = useState('');

  useEffect(() => {
    const s = savedPhone();
    setPhone(s);
    setRemembered(!!s);
  }, []);

  // Chalte test ya na-bheje jawab par ghalti se page band na ho
  const risky = phase.k === 'test' || phase.k === 'send';
  useEffect(() => {
    if (!risky) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', stop);
    return () => removeEventListener('beforeunload', stop);
  }, [risky]);

  function show(d: Reply) {
    setState(d.state);
    setNote(d.message ?? '');
    setPhase(d.attempt ? { k: 'test', attempt: d.attempt } : { k: 'ready' });
  }

  async function start(begin: boolean) {
    setBusy(true);
    setError('');
    const r = await post('start', { phone, key, begin });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    savePhone(phone.trim());
    setRemembered(true);
    show(r.data);
    scrollTo({ top: 0 });
  }

  async function send(attempt: Attempt, answers: Answers) {
    setPhase({ k: 'send', attempt, answers, stuck: false });
    setError('');
    const r = await post('submit', { phone, key, attemptId: attempt.id, answers });
    if (r.ok) return show(r.data);
    setError(r.message);
    if (r.retry) setPhase({ k: 'send', attempt, answers, stuck: true });
    else setPhase({ k: 'gate' });
  }

  async function finalize() {
    if (!state || !confirm('Final submit karein? Is ke baad aaj ka quiz dobara nahin de sakte.')) return;
    setBusy(true);
    setError('');
    const r = await post('finalize', { phone, key, quizId: state.quiz.id });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    show(r.data);
    scrollTo({ top: 0 });
  }

  const err = error && (
    <p class="rounded-lg bg-wrong-bg p-3 text-sm font-medium text-wrong" role="alert" data-error>
      {error}
    </p>
  );

  if (phase.k === 'gate' || !state) {
    return (
      <form
        class="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-4"
        onSubmit={(e) => {
          e.preventDefault();
          void start(false);
        }}
        data-gate
      >
        <label class="flex flex-col gap-1 font-medium">
          Aap ka phone number
          <input type="tel" name="phone" autocomplete="tel" value={phone} maxLength={40} placeholder="03001234567" onInput={(e) => setPhone((e.target as HTMLInputElement).value)} class={field} />
        </label>
        <label class="flex flex-col gap-1 font-medium">
          Access key (4 hindse)
          <input type="text" name="access-key" inputMode="numeric" autocomplete="off" value={key} maxLength={4} onInput={(e) => setKey((e.target as HTMLInputElement).value)} class={`${field} tabular tracking-widest`} />
        </label>
        {err}
        <button type="submit" disabled={busy || !phone.trim() || key.trim().length < 4} class={`${btn} bg-primary text-on-primary`} data-enter>
          {busy ? 'Dekh rahe hain…' : 'Aaj ka quiz kholein'}
        </button>
        <p class="text-sm text-muted">Key nahin mili? GVS Academy admin se WhatsApp par rabta karein. Aap ka number is browser mein yaad rahe ga, key nahin.</p>
        {remembered && (
          <button
            type="button"
            class="min-h-[44px] self-start text-sm font-semibold underline"
            onClick={() => {
              savePhone('');
              setPhone('');
              setRemembered(false);
            }}
            data-forget
          >
            Mera number is browser se hatayen
          </button>
        )}
      </form>
    );
  }

  if (phase.k === 'test') return <Test key={phase.attempt.id} attempt={phase.attempt} seconds={state.quiz.seconds} onDone={(a) => void send(phase.attempt, a)} />;

  if (phase.k === 'send') {
    return (
      <section class="flex flex-col gap-4 rounded-2xl border border-border bg-surface p-4" data-sending>
        {phase.stuck ? (
          <>
            {err}
            <p>Aap ke jawab mehfooz hain. Page band na karein, internet theek hote hi dobara bhejein.</p>
            <button type="button" onClick={() => void send(phase.attempt, phase.answers)} class={`${btn} bg-primary text-on-primary`} data-resend>
              Dobara bhejein
            </button>
          </>
        ) : (
          <p role="status">Jawab jama ho rahe hain…</p>
        )}
      </section>
    );
  }

  const { quiz, attempts, final, best, left } = state;
  const last = attempts.at(-1);
  return (
    <div class="flex flex-col gap-5" data-ready>
      <section class="flex flex-col gap-3 rounded-2xl border border-border bg-surface p-4">
        <p class="text-sm text-muted">
          Day {quiz.day} · <span class="tabular">{quiz.date}</span>
        </p>
        <h2 class="break-words text-xl">{quiz.topic}</h2>
        {note && <p class="font-medium">{note}</p>}

        {attempts.length > 0 && (
          <div class="flex flex-col items-center gap-1 rounded-xl bg-surface-2 p-4 text-center" role="status">
            <p class="text-sm text-muted">{final ? 'Aap ka final score' : `Koshish ${last!.n} / ${quiz.maxAttempts}`}</p>
            <p class="tabular text-4xl font-bold" data-score>
              {final ? `${best ?? 0}/${quiz.total}` : last!.score === null ? '—' : `${last!.score}/${quiz.total}`}
            </p>
            {!final && last!.score === null && <p class="text-sm">Pichhli koshish jama nahin hui.</p>}
            {attempts.length > 1 && (
              <p class="tabular text-sm text-muted" data-history>
                {attempts.map((a) => `${a.n}: ${scoreText(a, quiz.total)}`).join(' · ')}
              </p>
            )}
            {!final && best !== null && attempts.length > 1 && <p class="text-sm">Sab se behtar: {best}/{quiz.total}</p>}
          </div>
        )}

        {final ? (
          <p class="font-medium" data-locked>
            Aaj ka quiz mukammal ho gaya. Kal naye quiz ke liye phir aayein.
          </p>
        ) : (
          <>
            {left > 0 ? (
              <>
                <ul class="flex list-disc flex-col gap-1 pl-5 text-sm">
                  <li>
                    {quiz.total} sawal, har sawal ke liye <strong>{quiz.seconds} second</strong>. Waqt khatam to agla sawal khud aa jata hai.
                  </li>
                  <li>
                    <strong data-left-count>{left}</strong> {left === 1 ? 'koshish baqi hai' : 'koshishein baqi hain'}. Sab se behtar score gina jata hai.
                  </li>
                  <li>Button dabate hi koshish gin li jati hai. Test ke beech mein page band ya refresh na karein.</li>
                </ul>
                <button type="button" disabled={busy} onClick={() => void start(true)} class={`${btn} ${best === null ? 'bg-primary text-on-primary' : 'border border-border'}`} data-begin>
                  {busy ? 'Ruk jayen…' : attempts.length ? 'Dobara dein' : 'Shuru karein'}
                </button>
              </>
            ) : (
              <p>Aap ki aakhri koshish doosri jagah khuli hai. Usay wahan mukammal karein.</p>
            )}
            {best !== null && (
              <>
                <button type="button" disabled={busy} onClick={() => void finalize()} class={`${btn} bg-primary text-on-primary`} data-final>
                  Final submit
                </button>
                <p class="text-sm text-muted">Sahih jawab aur tashreeh Final submit ke baad dikhte hain.</p>
              </>
            )}
          </>
        )}
        {err}
      </section>
      {final && <Review state={state} />}
    </div>
  );
}
