// spec: F35-AC12, AC13 — ek student ka planner (JSON) ki jaanch. Pure, browser + server dono yahi chalate hain; Valibot nahin
import { normalizeLocal, phoneProblem } from './phone';
import { isDateStr } from './pkdate';

export const PLAN_LIMITS = {
  minMcqs: 5,
  maxMcqs: 30,
  minOptions: 2,
  maxOptions: 5,
  work: 300,
  subject: 60,
  question: 500,
  option: 200,
  explanation: 1000,
  days: 200,
  students: 500,
  name: 60,
  maxAttempts: 3,
  minSeconds: 5,
  maxSeconds: 120,
  /** Ek dafa ek browser se itne students (files) */
  files: 50,
} as const;

/** Ek student ki file (JSON) ki had */
export const PLAN_BODY_LIMIT = 2 * 1024 * 1024;

export const isSeconds = (n: number) => Number.isInteger(n) && n >= PLAN_LIMITS.minSeconds && n <= PLAN_LIMITS.maxSeconds;
export const SECONDS_MSG = `Har sawal ka waqt ${PLAN_LIMITS.minSeconds} se ${PLAN_LIMITS.maxSeconds} second tak.`;

export interface PlanQuestion {
  subject: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}
export interface PlanDay {
  date: string;
  work: string;
  questions: PlanQuestion[];
}
export interface Plan {
  /** null = system khud banaye */
  roll: string | null;
  name: string;
  phone: string;
  examDate: string;
  /** undefined = file mein nahin likha */
  seconds?: number;
  maxAttempts?: number;
  days: PlanDay[];
}

export interface AdminPlan {
  id: number;
  roll: string;
  name: string;
  phone: string;
  examDate: string;
  seconds: number;
  maxAttempts: number;
  active: boolean;
  days: number;
  /** Aaj tak ke quiz, aur un mein se jo jama kiye */
  due: number;
  done: number;
}
export interface AdminPlanDay {
  id: number;
  date: string;
  work: string;
  count: number;
  /** Student ne shuru kiya: ab sawal na badlen, na mite */
  used: boolean;
  best: number | null;
  /** Har koshish ka score, maslan "4 · — · 7" (— = jama nahin hui) */
  scores: string;
}

/** F35-AC16: student ka planner (E42). Sirf khule hue din; naam, phone, roll nahin */
export interface OverviewDay {
  id: number;
  date: string;
  work: string;
  total: number;
  best: number | null;
  left: number;
  final: boolean;
}
export interface Overview {
  today: string;
  examDate: string;
  /** Exam ki tareekh guzar gayi: naya quiz nahin, nateeje dikhte hain */
  over: boolean;
  next: string | null;
  done: number;
  days: OverviewDay[];
}
export interface AttemptScore {
  n: number;
  /** null = shuru ki lekin jama nahin hui */
  score: number | null;
}
/** Ek din ki halat. `review` sirf final par aata hai */
export interface DayState {
  id: number;
  date: string;
  work: string;
  total: number;
  seconds: number;
  maxAttempts: number;
  attempts: AttemptScore[];
  left: number;
  best: number | null;
  final: boolean;
  over: boolean;
  review?: (PlanQuestion & { picked: number | null })[];
}

export const normalizeRoll = (s: string) => s.trim().toUpperCase().replace(/\s+/g, '-');
export const isRoll = (s: string) => /^[A-Z0-9](?:[A-Z0-9-]{1,18})[A-Z0-9]$/.test(s);
export const ROLL_MSG = 'Roll number 3 se 20 harf: sirf A-Z, 0-9 aur dash (maslan GVS-101).';

const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const LETTERS = 'ABCDE';

export type PlanCheck = { ok: true; plan: Plan } | { ok: false; errors: string[] };

/** Naam, phone, roll, exam ki tareekh: import aur admin ka "Badlein" dono */
export function checkIdentity(o: { roll: string; name: string; phone: string; examDate: string }): { errors: string[]; name: string; phone: string; roll: string } {
  const errors: string[] = [];
  const name = o.name.replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > PLAN_LIMITS.name) errors.push(`name: 2 se ${PLAN_LIMITS.name} harf ka ho.`);
  const phone = normalizeLocal(o.phone);
  if (!phone) errors.push(`phone: ${phoneProblem(o.phone) ?? 'number sahih nahin.'}`);
  const roll = normalizeRoll(o.roll);
  if (roll && !isRoll(roll)) errors.push(`roll_number: ${ROLL_MSG}`);
  if (!isDateStr(o.examDate)) errors.push('exam_date: tareekh YYYY-MM-DD ho (maslan 2027-02-15).');
  return { errors, name, phone: phone ?? '', roll };
}

/** Poore planner ki jaanch; ghaltiyan jagah ke sath (≤ 20). */
export function checkPlan(data: unknown): PlanCheck {
  const errors: string[] = [];
  const err = (where: string, m: string) => void errors.push(where ? `${where}: ${m}` : m);
  const known = (o: Record<string, unknown>, keys: string[], where: string) => {
    for (const k of Object.keys(o)) if (!keys.includes(k)) err(where, `"${k.slice(0, 40)}" yeh khana nahin chalta, hata dein ya naam theek karein.`);
  };
  const text = (o: Record<string, unknown>, k: string, max: number, where: string, need = true): string => {
    const x = o[k];
    if (x === undefined || x === null || x === '') {
      if (need) err(where, `"${k}" nahin likha.`);
      return '';
    }
    if (typeof x !== 'string') {
      err(where, `"${k}" matn (text) hona chahiye.`);
      return '';
    }
    const t = x.trim();
    if (need && !t) err(where, `"${k}" khali hai.`);
    if (t.length > max) err(where, `"${k}" ${max} harf se lamba hai.`);
    return t;
  };
  if (!isObj(data)) return { ok: false, errors: ['Student ka planner { ... } ki shakal mein hona chahiye.'] };
  known(data, ['roll_number', 'name', 'phone', 'exam_date', 'seconds_per_question', 'max_attempts', 'days'], '');
  const raw = (k: string) => (typeof data[k] === 'string' ? data[k] : typeof data[k] === 'number' ? String(data[k]) : '');
  const examDate = raw('exam_date').trim();
  const who = checkIdentity({ roll: raw('roll_number'), name: raw('name'), phone: raw('phone'), examDate });
  errors.push(...who.errors);
  const seconds = data.seconds_per_question;
  if (seconds !== undefined && !(typeof seconds === 'number' && isSeconds(seconds))) err('seconds_per_question', SECONDS_MSG);
  const max = data.max_attempts;
  if (max !== undefined && max !== 1 && max !== 2 && max !== 3) err('max_attempts', `1 se ${PLAN_LIMITS.maxAttempts} tak ho.`);

  const days: PlanDay[] = [];
  const list = data.days;
  if (!Array.isArray(list) || !list.length) err('days', 'din ki list nahin mili.');
  else if (list.length > PLAN_LIMITS.days) err('days', `${PLAN_LIMITS.days} din tak (${list.length} hain).`);
  else {
    const dates = new Map<string, number>();
    list.forEach((d: unknown, i) => {
      if (!isObj(d)) return err(`Din ${i + 1}`, 'shakal sahih nahin.');
      const date = typeof d.date === 'string' ? d.date.trim() : '';
      const at = `Din ${i + 1}${isDateStr(date) ? ` (${date})` : ''}`;
      known(d, ['date', 'work', 'mcqs'], at);
      if (!isDateStr(date)) err(at, '"date" YYYY-MM-DD ho (maslan 2027-01-01).');
      else {
        if (dates.has(date)) err(at, `yeh tareekh din ${dates.get(date)} par bhi hai.`);
        else dates.set(date, i + 1);
        if (isDateStr(examDate) && date > examDate) err(at, `exam (${examDate}) ke baad ki tareekh hai.`);
      }
      const work = text(d, 'work', PLAN_LIMITS.work, at);
      const questions: PlanQuestion[] = [];
      if (!Array.isArray(d.mcqs)) return err(at, '"mcqs" ki list nahin mili.');
      if (d.mcqs.length < PLAN_LIMITS.minMcqs || d.mcqs.length > PLAN_LIMITS.maxMcqs) err(at, `${PLAN_LIMITS.minMcqs} se ${PLAN_LIMITS.maxMcqs} sawal hon (${d.mcqs.length} hain).`);
      const seen = new Set<string>();
      d.mcqs.slice(0, PLAN_LIMITS.maxMcqs).forEach((q: unknown, j) => {
        const w = `${at}, sawal ${j + 1}`;
        if (!isObj(q)) return err(w, 'shakal sahih nahin.');
        known(q, ['subject', 'question', 'options', 'correct', 'explanation'], w);
        const question = text(q, 'question', PLAN_LIMITS.question, w);
        if (question) {
          if (seen.has(question.toLowerCase())) err(w, 'yeh sawal isi din mein do dafa hai.');
          seen.add(question.toLowerCase());
        }
        const opts = Array.isArray(q.options) ? q.options : [];
        const options = opts.map((o: unknown) => (typeof o === 'string' ? o.trim() : typeof o === 'number' ? String(o) : ''));
        if (options.length < PLAN_LIMITS.minOptions || options.length > PLAN_LIMITS.maxOptions) err(w, `"options" ${PLAN_LIMITS.minOptions} se ${PLAN_LIMITS.maxOptions} hon.`);
        else if (options.some((o) => !o || o.length > PLAN_LIMITS.option)) err(w, `har option 1 se ${PLAN_LIMITS.option} harf ka ho.`);
        else if (new Set(options.map((o) => o.toLowerCase())).size !== options.length) err(w, 'do options ek jaise hain.');
        const letter = typeof q.correct === 'string' ? q.correct.trim().toUpperCase() : '';
        const correctIndex = letter.length === 1 ? LETTERS.indexOf(letter) : -1;
        if (correctIndex < 0 || correctIndex >= Math.max(options.length, 1)) err(w, '"correct" sahih option ka harf ho: "A", "B", "C" …');
        questions.push({
          subject: text(q, 'subject', PLAN_LIMITS.subject, w, false),
          question,
          options,
          correctIndex,
          explanation: text(q, 'explanation', PLAN_LIMITS.explanation, w, false),
        });
      });
      days.push({ date, work, questions });
    });
  }
  if (errors.length) return { ok: false, errors: errors.length > 20 ? [...errors.slice(0, 20), `… aur ${errors.length - 20} ghaltiyan`] : errors };
  days.sort((a, b) => (a.date < b.date ? -1 : 1));
  return {
    ok: true,
    plan: { roll: who.roll || null, name: who.name, phone: who.phone, examDate, ...(typeof seconds === 'number' ? { seconds } : {}), ...(typeof max === 'number' ? { maxAttempts: max } : {}), days },
  };
}

/** Ek file mein ek student {…}, ya kai students […] */
export function splitPlans(text: string): { ok: true; items: unknown[] } | { ok: false; message: string } {
  try {
    const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
    const items: unknown[] = Array.isArray(data) ? data : [data];
    return items.length ? { ok: true, items } : { ok: false, message: 'File khali hai.' };
  } catch {
    return { ok: false, message: 'JSON sahih nahin (koi comma, quote ya bracket reh gaya hai).' };
  }
}
