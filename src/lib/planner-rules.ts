// spec: F35-AC1, AC3, AC4 — Study Planner Quiz ke qaide (pure, browser + server; yahan Valibot nahin)
import { last4, normalizeLocal, phoneProblem } from './phone';

export const PLANNER_LIMITS = {
  mcqs: 10,
  minOptions: 2,
  maxOptions: 5,
  topic: 150,
  question: 500,
  option: 200,
  explanation: 1000,
  minSeconds: 5,
  maxSeconds: 120,
  defaultSeconds: 15,
  maxAttempts: 3,
  day: 1000,
  /** Ek dafa mein */
  importQuizzes: 100,
  importStudents: 500,
  /** Kul */
  quizzes: 400,
  students: 2000,
  name: 60,
} as const;

/** Import ki body (JSON) ki had; 60 din × 10 sawal taqreeban 300 KB */
export const PLANNER_BODY_LIMIT = 600 * 1024;

export interface PlannerQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface AdminQuiz {
  id: number;
  day: number;
  date: string;
  topic: string;
  seconds: number;
  maxAttempts: number;
  active: boolean;
  /** Kisi student ne shuru kiya: ab sawal badalna/mitana band */
  hasAttempts: boolean;
}

export interface AdminStudent {
  id: number;
  name: string;
  phone: string;
  key: string;
  active: boolean;
}

export interface AttemptScore {
  n: number;
  /** null = shuru ki lekin jama nahin hui */
  score: number | null;
}

/** F35-AC5..AC8: student ko dikhne wali halat (E42). `review` sirf final par aata hai */
export interface PlannerState {
  quiz: { id: number; day: number; date: string; topic: string; seconds: number; total: number; maxAttempts: number };
  attempts: AttemptScore[];
  left: number;
  best: number | null;
  final: boolean;
  review?: (PlannerQuestion & { picked: number | null })[];
}

/** E43: admin ko ek quiz par ek student */
export interface QuizAttempts {
  studentId: number;
  name: string;
  attempts: AttemptScore[];
  best: number | null;
  final: boolean;
}

export const isKey = (s: string) => /^[0-9]{4}$/.test(s);
export const KEY_MSG = 'Access key poore 4 hindson ki ho (maslan 4567).';
export const isSeconds = (n: number) => Number.isInteger(n) && n >= PLANNER_LIMITS.minSeconds && n <= PLANNER_LIMITS.maxSeconds;
export const SECONDS_MSG = `Har sawal ka waqt ${PLANNER_LIMITS.minSeconds} se ${PLANNER_LIMITS.maxSeconds} second tak.`;

/** F35-AC3: default key = number ke aakhri 4 hindse; number adhoora ho to khali */
export const defaultKey = (phone: string) => (normalizeLocal(phone) ? last4(phone) : '');

export interface StudentRow {
  name: string;
  phone: string;
  key: string;
}

export function checkStudent(r: StudentRow): { ok: true; value: StudentRow } | { ok: false; message: string } {
  const name = r.name.replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > PLANNER_LIMITS.name) return { ok: false, message: `Student ka naam 2 se ${PLANNER_LIMITS.name} harf ka ho.` };
  const phone = normalizeLocal(r.phone);
  if (!phone) return { ok: false, message: phoneProblem(r.phone) ?? 'Number sahih nahin.' };
  const key = r.key.trim() || last4(phone);
  if (!isKey(key)) return { ok: false, message: KEY_MSG };
  return { ok: true, value: { name, phone, key } };
}

/** Ek CSV line → khane ("Ali, Khan" quotes ke andar comma theek) */
function csvCells(line: string): string[] {
  const sep = line.includes('\t') ? '\t' : line.includes(',') ? ',' : ';';
  const out: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (c === sep) {
      out.push(cell.trim());
      cell = '';
    } else cell += c;
  }
  out.push(cell.trim());
  return out;
}

const HEADERS: Record<keyof StudentRow, string[]> = {
  name: ['student_name', 'name', 'naam'],
  phone: ['student_phone', 'phone', 'number', 'whatsapp'],
  key: ['access_key', 'key'],
};
const text = (x: unknown) => (typeof x === 'string' ? x : typeof x === 'number' ? String(x) : '');

export interface StudentParse {
  rows: StudentRow[];
  errors: string[];
}

/**
 * F35-AC4: CSV (naam, number, key ikhtiyari; Excel se copy bhi), ya JSON array.
 * CSV mein pehli line khano ke naam ho sakti hai. Ek bhi ghalti ho to bulane wala kuch save na kare.
 */
export function parseStudents(input: string): StudentParse {
  const src = input.replace(/^\uFEFF/, '').trim();
  const rows: StudentRow[] = [];
  const errors: string[] = [];
  const raw: { at: string; row: StudentRow }[] = [];

  if (src.startsWith('[') || src.startsWith('{')) {
    let data: unknown;
    try {
      data = JSON.parse(src);
    } catch {
      return { rows, errors: ['JSON sahih nahin (koi comma ya bracket reh gaya hai).'] };
    }
    (Array.isArray(data) ? data : [data]).forEach((item: unknown, i) => {
      const o = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const pick = (k: keyof StudentRow) => text(HEADERS[k].map((h) => o[h]).find((x) => x !== undefined && x !== null));
      raw.push({ at: `Student ${i + 1}`, row: { name: pick('name'), phone: pick('phone'), key: pick('key') } });
    });
  } else {
    let cols = { name: 0, phone: 1, key: 2 };
    let first = true;
    src.split(/\r?\n/).forEach((line, i) => {
      if (!line.trim()) return;
      const cells = csvCells(line);
      if (first) {
        first = false;
        const low = cells.map((c) => c.toLowerCase().replace(/\s+/g, '_'));
        const find = (k: keyof StudentRow) => low.findIndex((c) => HEADERS[k].includes(c));
        if (find('name') >= 0 && find('phone') >= 0) {
          cols = { name: find('name'), phone: find('phone'), key: find('key') };
          return;
        }
      }
      raw.push({ at: `Line ${i + 1}`, row: { name: cells[cols.name] ?? '', phone: cells[cols.phone] ?? '', key: cells[cols.key] ?? '' } });
    });
  }

  if (!raw.length) return { rows, errors: ['Koi student nahin mila.'] };
  if (raw.length > PLANNER_LIMITS.importStudents) return { rows, errors: [`Ek dafa mein ${PLANNER_LIMITS.importStudents} students tak.`] };
  const seen = new Map<string, string>();
  for (const { at, row } of raw) {
    const c = checkStudent(row);
    if (!c.ok) {
      errors.push(`${at}: ${c.message}`);
      continue;
    }
    const before = seen.get(c.value.phone);
    if (before) errors.push(`${at}: yeh number ${before} par bhi hai.`);
    else {
      seen.set(c.value.phone, at);
      rows.push(c.value);
    }
  }
  return { rows, errors };
}
