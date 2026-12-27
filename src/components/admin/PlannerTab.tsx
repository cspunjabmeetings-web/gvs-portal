// spec: F35-AC12..AC15 — admin "Planner" tab: har student ka apna planner (E44). Purani Quizzes/Students screens (AC1..AC4) R-2 mein hatengi
import { useEffect, useRef } from 'preact/hooks';
import PlannerPlans from './PlannerPlans';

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
  return (
    <div data-planner>
      <PlannerPlans />
    </div>
  );
}
