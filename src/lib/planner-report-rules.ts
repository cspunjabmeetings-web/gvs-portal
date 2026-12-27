// spec: F35-AC10 — planner report ki shaklein aur hisab (pure, browser + server)
import { addDays, isDateStr } from './pkdate';

/** Ek dafa mein itne din tak */
export const REPORT_MAX_DAYS = 92;
export const RANGE_MSG = `Tareekhein sahih chunein: shuru aakhir se pehle ho, aur ${REPORT_MAX_DAYS} din tak.`;

export interface ReportDay {
  date: string;
  /** Us din kitne quiz the (students) aur kitne diye */
  due: number;
  given: number;
  /** Diye hue quiz ka ausat feesad; koi na diya ho to null */
  avg: number | null;
}
export interface ReportStudent {
  id: number;
  name: string;
  roll: string;
  due: number;
  given: number;
  avg: number | null;
}
export interface PlannerReport {
  from: string;
  to: string;
  /** Kul active students */
  students: number;
  due: number;
  given: number;
  avg: number | null;
  /** Diye hue quiz: 80%+, 50 se 79%, 50% se kam */
  high: number;
  mid: number;
  low: number;
  days: ReportDay[];
  list: ReportStudent[];
}

export const validRange = (from: string, to: string) => isDateStr(from) && isDateStr(to) && from <= to && addDays(from, REPORT_MAX_DAYS - 1) >= to;

/** from se to tak har tareekh (chart mein khali din bhi apni jagah par) */
export function eachDay(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to && out.length < REPORT_MAX_DAYS; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Sab se peeche wala upar: zyada chhoote hue, phir kam ausat (kuch na diya ho to 0) */
export const byAttention = (a: ReportStudent, b: ReportStudent) => b.due - b.given - (a.due - a.given) || (a.avg ?? 0) - (b.avg ?? 0) || a.name.localeCompare(b.name);
