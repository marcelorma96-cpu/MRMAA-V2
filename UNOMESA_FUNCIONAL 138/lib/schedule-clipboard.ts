import { cellKey, MAX_CELLS, type Picked } from './schedule-grid';
import type { ScheduleRow } from './schedule-range';
import { normalizeSchedule, scheduleChanges, type ScheduleChange } from './schedule-undo';
import { employeeAreaKey, shiftFitsArea, type ShiftScope } from './schedule-shift-areas';

export type ScheduleClipboard = {
  entries: { rowOffset: number; dayOffset: number; row: ScheduleRow }[];
};
export type ClipboardPerson = { id: string; active: boolean; area_id: string | null };
export type ClipboardShift = ShiftScope & { id: string; active: boolean };
export type PastePlan = { changes: ScheduleChange[]; created: number; replaced: number; unchanged: number };
export type ClipboardError = 'empty' | 'bounds' | 'count' | 'employee' | 'shift' | 'invalid';
const day = (value: string): number | null => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return null;
  const timestamp = Date.parse(value + 'T00:00:00Z');
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value ? timestamp / 86400000 : null;
};

/** Copies values, never references to the live calendar. Blank cells do not erase destinations. */
export function copyScheduleCells(picks: Picked[], people: string[]): ScheduleClipboard | { error: ClipboardError } {
  if (picks.length > MAX_CELLS || new Set(picks.map(cellKey)).size !== picks.length) return { error: 'bounds' };
  const assigned = picks.filter((p): p is Picked & { expected: ScheduleRow } => !!p.expected);
  if (!assigned.length) return { error: 'empty' };
  if (assigned.some(p => !people.includes(p.employee_id) || day(p.work_date) === null || cellKey(p) !== cellKey(p.expected))) return { error: 'invalid' };
  const firstRow = Math.min(...assigned.map(p => people.indexOf(p.employee_id)));
  const firstDay = Math.min(...assigned.map(p => day(p.work_date)!));
  return { entries: assigned.map(p => ({ rowOffset: people.indexOf(p.employee_id) - firstRow, dayOffset: day(p.work_date)! - firstDay, row: normalizeSchedule(p.expected) }))
    .sort((a, b) => a.rowOffset - b.rowOffset || a.dayOffset - b.dayOffset) };
}

/** One source fills a selection; a group uses one anchor or an equally sized, visually ordered selection. */
export function planSchedulePaste(clipboard: ScheduleClipboard, targets: Picked[], people: ClipboardPerson[], days: string[], rows: Map<string, ScheduleRow>, shifts: ClipboardShift[], makeId?: () => string): PastePlan | { error: ClipboardError } {
  if (!clipboard.entries.length || !targets.length) return { error: 'empty' };
  if (clipboard.entries.length > MAX_CELLS || targets.length > MAX_CELLS || new Set(targets.map(cellKey)).size !== targets.length) return { error: 'bounds' };
  const ids = people.map(p => p.id), byPerson = new Map(people.map(p => [p.id, p]));
  if (targets.some(p => !byPerson.get(p.employee_id)?.active)) return { error: 'employee' };
  if (targets.some(p => !days.includes(p.work_date) || day(p.work_date) === null || (p.expected && cellKey(p) !== cellKey(p.expected)))) return { error: 'bounds' };
  const ordered = [...targets].sort((a, b) => ids.indexOf(a.employee_id) - ids.indexOf(b.employee_id) || a.work_date.localeCompare(b.work_date));
  const pairs: { source: ScheduleRow; target: Picked }[] = [];
  if (clipboard.entries.length === 1) {
    pairs.push(...ordered.map(target => ({ source: clipboard.entries[0].row, target })));
  } else if (ordered.length === 1) {
    const anchor = ordered[0], rowIndex = ids.indexOf(anchor.employee_id), date = day(anchor.work_date)!;
    for (const entry of clipboard.entries) {
      if (!Number.isInteger(entry.rowOffset) || !Number.isInteger(entry.dayOffset) || entry.rowOffset < 0 || entry.dayOffset < 0) return { error: 'invalid' };
      const employee_id = ids[rowIndex + entry.rowOffset], timestamp = (date + entry.dayOffset) * 86400000;
      if (!employee_id || !Number.isFinite(timestamp) || Math.abs(timestamp) > 8640000000000000) return { error: 'bounds' };
      const work_date = new Date(timestamp).toISOString().slice(0, 10), cell = { employee_id, work_date };
      if (!days.includes(work_date)) return { error: 'bounds' };
      const expected = cellKey(cell) === cellKey(anchor) ? anchor.expected : rows.get(cellKey(cell)) ?? null;
      pairs.push({ source: entry.row, target: { ...cell, expected } });
    }
  } else if (ordered.length === clipboard.entries.length) {
    pairs.push(...ordered.map((target, index) => ({ source: clipboard.entries[index].row, target })));
  } else return { error: 'count' };
  if (new Set(pairs.map(p => cellKey(p.target))).size !== pairs.length) return { error: 'invalid' };
  const payload: Omit<ScheduleRow, 'id'>[] = [], existing: ScheduleRow[] = [];
  for (const { source, target } of pairs) {
    const employee = byPerson.get(target.employee_id);
    if (!employee?.active) return { error: 'employee' };
    if (!['work', 'rest', 'permission', 'vacation'].includes(source.entry_type)) return { error: 'invalid' };
    if (source.entry_type === 'work') {
      const shift = shifts.find(s => s.id === source.shift_id);
      if (!shift?.active || !shiftFitsArea(shift, employeeAreaKey(employee.area_id))) return { error: 'shift' };
    }
    payload.push({ employee_id: target.employee_id, work_date: target.work_date, area_id: employee.area_id,
      entry_type: source.entry_type, shift_id: source.entry_type === 'work' ? source.shift_id : null,
      break_start: source.entry_type === 'work' ? source.break_start : null, break_end: source.entry_type === 'work' ? source.break_end : null,
      color: source.color ?? null, notes: source.notes ?? '' });
    if (target.expected) existing.push(normalizeSchedule(target.expected));
  }
  const changes = scheduleChanges(payload, existing, makeId);
  return { changes, created: changes.filter(c => !c.before).length, replaced: changes.filter(c => !!c.before).length, unchanged: pairs.length - changes.length };
}
