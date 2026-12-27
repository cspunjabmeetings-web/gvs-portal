// spec: F35-AC1..AC4 — admin "Planner" tab: Quizzes | Students (E40, E41). Report P-3 mein
import { useEffect, useRef, useState } from 'preact/hooks';
import PlannerKeys from './PlannerKeys';
import PlannerQuizzes from './PlannerQuizzes';

type Sub = 'quizzes' | 'students';
const SUBS: { id: Sub; label: string }[] = [
  { id: 'quizzes', label: 'Quizzes' },
  { id: 'students', label: 'Students' },
];

/** Server ki kai line wali ghaltiyan. List ke neeche ka button dabaya ho to bhi paigham screen par aaye */
export function ErrorList(p: { message: string }) {
  const box = useRef<HTMLUListElement>(null);
  useEffect(() => box.current?.scrollIntoView({ block: 'nearest' }), [p.message]);
  if (!p.message) return null;
  return (
    <ul ref={box} class="flex flex-col gap-1 break-words rounded-lg bg-wrong-bg p-3 text-sm text-wrong" role="alert" data-planner-errors>
      {p.message.split('\n').map((e, i) => (
        <li key={i}>{e}</li>
      ))}
    </ul>
  );
}

export function Notice(p: { text: string }) {
  return (
    <p class="text-sm font-medium text-correct empty:hidden" role="status" data-planner-notice>
      {p.text}
    </p>
  );
}

export default function PlannerTab() {
  const [sub, setSub] = useState<Sub>('quizzes');
  return (
    <div class="flex flex-col gap-4" data-planner>
      <nav aria-label="Planner ke hisse">
        <ul class="flex gap-2">
          {SUBS.map((t) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => setSub(t.id)}
                aria-pressed={sub === t.id}
                class={`min-h-[44px] whitespace-nowrap rounded-lg px-4 text-sm font-semibold ${sub === t.id ? 'bg-primary text-on-primary' : 'border border-border'}`}
                data-planner-sub={t.id}
              >
                {t.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>
      {sub === 'quizzes' ? <PlannerQuizzes /> : <PlannerKeys />}
    </div>
  );
}
