// spec: F35-AC6 — ek quiz ki koshishein (student, har score, behtar, final) aur reset (E43)
import { useEffect, useState } from 'preact/hooks';
import { adminJson } from '../../lib/admin-fetch';
import { PLANNER_LIMITS as L, type QuizAttempts } from '../../lib/planner-rules';

const URL_ = '/api/admin/planner/attempts';

export default function PlannerAttempts(p: { quizId: number; onChange: () => void }) {
  const [items, setItems] = useState<QuizAttempts[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const r = await adminJson<{ items: QuizAttempts[] }>(`${URL_}?quiz=${p.quizId}`);
    if (r.ok) setItems(r.data.items);
    else setError(r.message);
  }
  useEffect(() => {
    void load();
  }, []);

  async function reset(s: QuizAttempts) {
    if (!confirm(`${s.name} ki is din ki saari koshishein mitayen? Student quiz naye sire se de sake ga.`)) return;
    setBusy(true);
    setError('');
    const r = await adminJson(URL_, { body: { quizId: p.quizId, studentId: s.studentId } });
    if (!r.ok) setError(r.message);
    await load();
    setBusy(false);
    p.onChange();
  }

  return (
    <div class="flex flex-col gap-2 border-t border-border pt-2" data-attempts>
      {error && (
        <p class="text-sm text-wrong" role="alert">
          {error}
        </p>
      )}
      {!items ? (
        !error && <p class="text-sm text-muted">Load ho raha hai…</p>
      ) : items.length === 0 ? (
        <p class="text-sm text-muted">Abhi kisi ne yeh quiz shuru nahin kiya.</p>
      ) : (
        <ul class="flex flex-col divide-y divide-border">
          {items.map((s) => (
            <li key={s.studentId} class="flex items-center justify-between gap-2 py-2" data-attempt-student={s.studentId}>
              <div class="min-w-0">
                <p class="break-words text-sm font-semibold">{s.name}</p>
                <p class="tabular text-xs text-muted">
                  {s.attempts.map((a) => a.score ?? '—').join(' · ')} | Behtar: <strong class="text-text">{s.best === null ? '—' : `${s.best}/${L.mcqs}`}</strong>
                  {s.final && ' · Final'}
                </p>
              </div>
              <button type="button" disabled={busy} onClick={() => void reset(s)} class="min-h-[44px] shrink-0 rounded-lg border border-border px-3 text-sm font-semibold text-wrong" data-reset>
                Reset
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
