import { DAY_MS, EAT_OFFSET_MS } from '../utils/dates.js';

export const PER_DAY = 3;
/** One missed day is forgiven this often. */
const FORGIVE_EVERY_DAYS = 7;

export interface StreakState {
  streak: number;
  bestStreak: number;
  lastDay: string | null;
  savedOn: string | null;
}

const local = (at: Date) => new Date(at.getTime() + EAT_OFFSET_MS);
/** "2027-01-02" in Addis Ababa. */
export const dayOf = (at: Date) => local(at).toISOString().slice(0, 10);
export const hourOf = (at: Date) => local(at).getUTCHours();
export const addDays = (day: string, days: number) =>
  new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10);
/** The Monday of that week. */
export const weekStart = (day: string) =>
  addDays(day, -((new Date(day).getUTCDay() + 6) % 7));

const mayForgive = ({ savedOn }: StreakState, day: string) =>
  !savedOn || addDays(savedOn, FORGIVE_EVERY_DAYS) <= day;

/** The streak as it is today, before today is finished. */
export function streakToday(
  state: StreakState,
  missed: number,
  day: string,
): number {
  if (!state.lastDay) return 0;
  const alive = missed === 0 || (missed === 1 && mayForgive(state, day));
  return alive ? state.streak : 0;
}

/** What finishing today does. `missed`: days with questions since the last one. */
export function finishDay(
  state: StreakState,
  missed: number,
  day: string,
): StreakState & { forgiven: boolean } {
  const before = streakToday(state, missed, day);
  const streak = before + 1;
  const forgiven = before > 0 && missed === 1;
  return {
    streak,
    bestStreak: Math.max(state.bestStreak, streak),
    lastDay: day,
    savedOn: forgiven ? day : state.savedOn,
    forgiven,
  };
}

/** Puts the right answer in a different place from one question to the next. */
export function placeAnswer(
  right: string,
  wrong: string[],
  position: number,
): { options: string[]; correctOptionId: number } {
  const at = (position * 7 + Math.floor(position / 3)) % (wrong.length + 1);
  const options = [...wrong];
  options.splice(at, 0, right);
  return { options, correctOptionId: at };
}
