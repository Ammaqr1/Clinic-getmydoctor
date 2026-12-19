import { useMemo } from 'react';
import { CalendarClock, Clock, Copy, Plus, Trash2 } from 'lucide-react';
import {
  computeSlotsForSession,
  format12h,
  minutesToHHMM,
  parseTimeToMinutes,
} from '../lib/bookingEngine';
import { WholeNumberInput } from './WholeNumberInput';
import type { BookingMode, WeeklyScheduleSlot } from '../types/clinicq';

export interface DoctorScheduleConfig {
  bookingMode: BookingMode;
  slotMinutes: number;
  maxTokens: number;
  avgConsultMinutes: number;
  walkinReservePct: number;
  weeklySchedules: WeeklyScheduleSlot[];
}

export const WEEKDAYS_ORDERED: { day: number; short: string; label: string }[] = [
  { day: 1, short: 'Mon', label: 'Monday' },
  { day: 2, short: 'Tue', label: 'Tuesday' },
  { day: 3, short: 'Wed', label: 'Wednesday' },
  { day: 4, short: 'Thu', label: 'Thursday' },
  { day: 5, short: 'Fri', label: 'Friday' },
  { day: 6, short: 'Sat', label: 'Saturday' },
  { day: 0, short: 'Sun', label: 'Sunday' },
];

export const SCHEDULE_PRESETS: {
  id: string;
  label: string;
  hint: string;
  build: () => WeeklyScheduleSlot[];
}[] = [
  {
    id: 'mon-sat-split',
    label: 'Mon–Sat · Morning & Evening',
    hint: '10 AM–1 PM & 5–8 PM',
    build: () =>
      [1, 2, 3, 4, 5, 6].flatMap((weekday) => [
        { weekday, startTime: '10:00', endTime: '13:00' },
        { weekday, startTime: '17:00', endTime: '20:00' },
      ]),
  },
  {
    id: 'mon-sat-morning',
    label: 'Mon–Sat · Morning Only',
    hint: '9 AM–1 PM',
    build: () =>
      [1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        startTime: '09:00',
        endTime: '13:00',
      })),
  },
  {
    id: 'mon-fri-day',
    label: 'Mon–Fri · Full Day',
    hint: '9:30 AM–5:30 PM',
    build: () =>
      [1, 2, 3, 4, 5].map((weekday) => ({
        weekday,
        startTime: '09:30',
        endTime: '17:30',
      })),
  },
  {
    id: 'mon-sat-evening',
    label: 'Mon–Sat · Evening Clinic',
    hint: '5 PM–9 PM',
    build: () =>
      [1, 2, 3, 4, 5, 6].map((weekday) => ({
        weekday,
        startTime: '17:00',
        endTime: '21:00',
      })),
  },
  {
    id: 'all-week-split',
    label: 'All 7 Days · Morning & Evening',
    hint: '10 AM–1 PM & 5–8 PM',
    build: () =>
      [1, 2, 3, 4, 5, 6, 0].flatMap((weekday) => [
        { weekday, startTime: '10:00', endTime: '13:00' },
        { weekday, startTime: '17:00', endTime: '20:00' },
      ]),
  },
];

// Build 15-minute options from 06:00 to 23:00 for beginner-friendly 12h selection
export const TIME_OPTIONS: string[] = (() => {
  const opts: string[] = [];
  for (let mins = 6 * 60; mins <= 23 * 60; mins += 15) {
    opts.push(minutesToHHMM(mins));
  }
  return opts;
})();

function optionsWithValue(current: string): string[] {
  if (!current || TIME_OPTIONS.includes(current)) return TIME_OPTIONS;
  return [...TIME_OPTIONS, current].sort(
    (a, b) => parseTimeToMinutes(a) - parseTimeToMinutes(b)
  );
}

export function summarizeWeeklySchedule(weeklySchedules: WeeklyScheduleSlot[]): string {
  if (!weeklySchedules || weeklySchedules.length === 0) {
    return 'No clinic hours set yet';
  }
  const activeLabels: string[] = [];
  const signatureMap = new Map<string, string[]>();

  for (const wd of WEEKDAYS_ORDERED) {
    const daySlots = weeklySchedules
      .filter((s) => s.weekday === wd.day)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));
    if (daySlots.length === 0) continue;
    const sig = daySlots.map((s) => `${format12h(s.startTime)}–${format12h(s.endTime)}`).join(', ');
    const arr = signatureMap.get(sig) || [];
    arr.push(wd.short);
    signatureMap.set(sig, arr);
  }

  for (const [sig, days] of signatureMap.entries()) {
    const dayGroup =
      days.length >= 3 &&
      days.join(',') === WEEKDAYS_ORDERED.slice(0, days.length).map((d) => d.short).join(',')
        ? `${days[0]}–${days[days.length - 1]}`
        : days.join(', ');
    activeLabels.push(`${dayGroup}: ${sig}`);
  }

  return activeLabels.join(' · ');
}

interface Props {
  value: DoctorScheduleConfig;
  onChange: (next: DoctorScheduleConfig) => void;
}

export function DoctorScheduleEditor({ value, onChange }: Props) {
  const {
    bookingMode,
    slotMinutes,
    maxTokens,
    avgConsultMinutes,
    walkinReservePct,
    weeklySchedules,
  } = value;

  const update = (patch: Partial<DoctorScheduleConfig>) => {
    onChange({ ...value, ...patch });
  };

  const getDayShifts = (day: number): WeeklyScheduleSlot[] =>
    weeklySchedules
      .filter((s) => s.weekday === day)
      .sort((a, b) => a.startTime.localeCompare(b.startTime));

  const setDayShifts = (day: number, shifts: WeeklyScheduleSlot[]) => {
    const others = weeklySchedules.filter((s) => s.weekday !== day);
    const next = [...others, ...shifts];
    if (next.length > 21) return;
    update({ weeklySchedules: next });
  };

  const toggleDay = (day: number) => {
    const existing = getDayShifts(day);
    if (existing.length > 0) {
      setDayShifts(day, []);
    } else {
      if (weeklySchedules.length >= 21) return;
      // Inherit shifts from first active day if available, else default morning shift
      const firstActive = WEEKDAYS_ORDERED.find((w) => getDayShifts(w.day).length > 0);
      const template = firstActive
        ? getDayShifts(firstActive.day).map((s) => ({ ...s, weekday: day }))
        : [{ weekday: day, startTime: '10:00', endTime: '13:00' }];
      if (weeklySchedules.length + template.length <= 21) {
        setDayShifts(day, template);
      } else {
        setDayShifts(day, [{ weekday: day, startTime: '10:00', endTime: '13:00' }]);
      }
    }
  };

  const addShiftToDay = (day: number) => {
    if (weeklySchedules.length >= 21) return;
    const existing = getDayShifts(day);
    if (existing.length >= 3) return;
    const last = existing[existing.length - 1];
    const nextStart =
      last && parseTimeToMinutes(last.endTime) < 16 * 60 ? '17:00' : '14:00';
    const nextEnd = nextStart === '17:00' ? '20:00' : '17:00';
    setDayShifts(day, [...existing, { weekday: day, startTime: nextStart, endTime: nextEnd }]);
  };

  const updateShiftTime = (
    day: number,
    index: number,
    field: 'startTime' | 'endTime',
    nextVal: string
  ) => {
    const current = getDayShifts(day);
    const updated = current.map((s, idx) => {
      if (idx !== index) return s;
      const candidate = { ...s, [field]: nextVal };
      // Keep end time strictly after start time automatically for smooth UX
      if (
        field === 'startTime' &&
        parseTimeToMinutes(candidate.endTime) <= parseTimeToMinutes(nextVal)
      ) {
        candidate.endTime = minutesToHHMM(
          Math.min(23 * 60, parseTimeToMinutes(nextVal) + 60)
        );
      }
      return candidate;
    });
    setDayShifts(day, updated);
  };

  const removeShift = (day: number, index: number) => {
    const current = getDayShifts(day);
    setDayShifts(day, current.filter((_, idx) => idx !== index));
  };

  const copyDayToWeekdays = (sourceDay: number, includeSaturday = true) => {
    const sourceShifts = getDayShifts(sourceDay);
    if (sourceShifts.length === 0) return;
    const targetDays = includeSaturday ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
    const preservedSunday = weeklySchedules.filter((s) => s.weekday === 0);
    const next = [
      ...targetDays.flatMap((wd) => sourceShifts.map((s) => ({ ...s, weekday: wd }))),
      ...(includeSaturday ? preservedSunday : weeklySchedules.filter((s) => s.weekday === 6 || s.weekday === 0)),
    ];
    if (next.length <= 21) {
      update({ weeklySchedules: next });
    }
  };

  // Sample day preview calculation
  const samplePreview = useMemo(() => {
    const firstActive = WEEKDAYS_ORDERED.find((w) => getDayShifts(w.day).length > 0);
    if (!firstActive) return null;
    const shifts = getDayShifts(firstActive.day);
    const firstShift = shifts[0];
    if (!firstShift) return null;

    const validDuration =
      parseTimeToMinutes(firstShift.endTime) > parseTimeToMinutes(firstShift.startTime);
    if (!validDuration) return null;

    if (bookingMode === 'slot') {
      const slots = computeSlotsForSession({
        startTime: firstShift.startTime,
        endTime: firstShift.endTime,
        slotMinutes: Math.max(5, slotMinutes || 15),
      });
      const onlineCap = Math.floor(slots.length * (1 - (walkinReservePct || 0) / 100));
      const walkinCap = Math.max(0, slots.length - onlineCap);
      return {
        dayLabel: firstActive.label,
        shiftLabel: `${format12h(firstShift.startTime)} – ${format12h(firstShift.endTime)}`,
        total: slots.length,
        onlineCap,
        walkinCap,
        slots,
      };
    }

    const total = Math.max(1, maxTokens || 20);
    const onlineCap = Math.floor(total * (1 - (walkinReservePct || 0) / 100));
    const walkinCap = Math.max(0, total - onlineCap);
    return {
      dayLabel: firstActive.label,
      shiftLabel: `${format12h(firstShift.startTime)} – ${format12h(firstShift.endTime)}`,
      total,
      onlineCap,
      walkinCap,
      slots: [] as string[],
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bookingMode, slotMinutes, maxTokens, walkinReservePct, weeklySchedules]);

  const totalWeeklyShifts = weeklySchedules.length;
  const activeDaysCount = WEEKDAYS_ORDERED.filter((w) => getDayShifts(w.day).length > 0).length;

  return (
    <div className="space-y-6">
      {/* Step 1: Appointment Type */}
      <div className="space-y-3 pt-2 border-t border-border">
        <div>
          <h3 className="font-display text-sm font-bold text-foreground">
            1. How should patients book with this doctor?
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Choose whether patients pick an exact time or join a numbered queue.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => update({ bookingMode: 'slot' })}
            className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
              bookingMode === 'slot'
                ? 'border-primary bg-secondary/70 shadow-soft'
                : 'border-border bg-background hover:bg-muted/60'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-sm font-bold text-foreground">
                Fixed Time Slots
              </span>
              <span className="text-[11px] font-mono text-primary font-semibold">
                10:00 AM, 10:15 AM
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              Best for scheduled consultations. Patients pick a specific time slot from a grid.
            </p>
          </button>

          <button
            type="button"
            onClick={() => update({ bookingMode: 'token' })}
            className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
              bookingMode === 'token'
                ? 'border-primary bg-secondary/70 shadow-soft'
                : 'border-border bg-background hover:bg-muted/60'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-display text-sm font-bold text-foreground">
                Live Token Queue
              </span>
              <span className="text-[11px] font-mono text-primary font-semibold">
                Token #1, #2, #3
              </span>
            </div>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              Best for busy OPDs. Patients get the next token number and track live wait times.
            </p>
          </button>
        </div>

        {/* Mode-specific timing presets */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-background border border-border rounded-2xl p-4">
          {bookingMode === 'slot' ? (
            <div>
              <label className="block text-xs font-semibold text-foreground mb-2">
                Time per appointment (slot length)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {[10, 15, 20, 30, 45].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => update({ slotMinutes: mins })}
                    className={`px-3 py-1.5 text-xs font-mono rounded-xl border transition-colors cursor-pointer ${
                      slotMinutes === mins
                        ? 'bg-primary text-primary-foreground border-primary font-semibold'
                        : 'bg-card text-foreground border-border hover:bg-muted'
                    }`}
                  >
                    {mins} min
                  </button>
                ))}
                <div className="inline-flex items-center gap-1 ml-1">
                  <WholeNumberInput
                    min={5}
                    max={120}
                    value={slotMinutes}
                    onChange={(val) => update({ slotMinutes: val })}
                    ariaLabel="Custom slot minutes"
                    className="w-16 px-2.5 py-1.5 text-xs font-mono bg-card border border-input rounded-xl"
                  />
                  <span className="text-xs text-muted-foreground">min</span>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Max patients per shift
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[15, 20, 30, 40].map((cap) => (
                    <button
                      key={cap}
                      type="button"
                      onClick={() => update({ maxTokens: cap })}
                      className={`px-2.5 py-1 text-xs font-mono rounded-lg border transition-colors cursor-pointer ${
                        maxTokens === cap
                          ? 'bg-primary text-primary-foreground border-primary font-semibold'
                          : 'bg-card text-foreground border-border hover:bg-muted'
                      }`}
                    >
                      {cap}
                    </button>
                  ))}
                  <WholeNumberInput
                    min={1}
                    max={200}
                    value={maxTokens}
                    onChange={(val) => update({ maxTokens: val })}
                    ariaLabel="Custom max tokens"
                    className="w-16 px-2.5 py-1 text-xs font-mono bg-card border border-input rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-foreground mb-1.5">
                  Average consultation time (for live ETA)
                </label>
                <div className="flex flex-wrap items-center gap-1.5">
                  {[8, 10, 12, 15].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => update({ avgConsultMinutes: mins })}
                      className={`px-2.5 py-1 text-xs font-mono rounded-lg border transition-colors cursor-pointer ${
                        avgConsultMinutes === mins
                          ? 'bg-primary text-primary-foreground border-primary font-semibold'
                          : 'bg-card text-foreground border-border hover:bg-muted'
                      }`}
                    >
                      {mins} min
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-foreground mb-2">
              Hold spots for walk-in patients at reception
            </label>
            <div className="flex flex-wrap items-center gap-2">
              {[
                { pct: 0, label: '0%' },
                { pct: 10, label: '10%' },
                { pct: 20, label: '20% (Rec)' },
                { pct: 30, label: '30%' },
                { pct: 50, label: '50%' },
              ].map((opt) => (
                <button
                  key={opt.pct}
                  type="button"
                  onClick={() => update({ walkinReservePct: opt.pct })}
                  className={`px-3 py-1.5 text-xs font-mono rounded-xl border transition-colors cursor-pointer ${
                    walkinReservePct === opt.pct
                      ? 'bg-primary text-primary-foreground border-primary font-semibold'
                      : 'bg-card text-foreground border-border hover:bg-muted'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
            <p className="text-[11px] text-muted-foreground mt-2 leading-relaxed">
              {walkinReservePct === 0
                ? '100% of spots can be booked online or via walk-in.'
                : `${100 - walkinReservePct}% open for online patients; ${walkinReservePct}% saved for front-desk walk-ins.`}
            </p>
          </div>
        </div>
      </div>

      {/* Step 2: Weekly Available Days & Hours */}
      <div className="space-y-3 pt-4 border-t border-border">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-foreground">
              2. Doctor&apos;s Weekly Available Days & Hours
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              Start with a quick preset or toggle individual days and clinic shifts below.
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-muted-foreground">
            {activeDaysCount} days · {totalWeeklyShifts}/21 shifts
          </span>
        </div>

        {/* One-Click Schedule Presets */}
        <div className="flex flex-wrap gap-2">
          {SCHEDULE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => update({ weeklySchedules: preset.build() })}
              className="text-left px-3 py-2 rounded-xl border border-border bg-background hover:border-primary hover:bg-secondary/50 transition-colors cursor-pointer"
            >
              <p className="text-xs font-semibold text-foreground">{preset.label}</p>
              <p className="text-[11px] font-mono text-muted-foreground">{preset.hint}</p>
            </button>
          ))}
        </div>

        {/* Day-by-Day Interactive Rows */}
        <div className="bg-background border border-border rounded-2xl divide-y divide-border overflow-hidden">
          {WEEKDAYS_ORDERED.map((wd) => {
            const shifts = getDayShifts(wd.day);
            const isOpen = shifts.length > 0;
            return (
              <div
                key={wd.day}
                className={`p-3.5 sm:px-4 flex flex-col md:flex-row md:items-start gap-3 ${
                  isOpen ? 'bg-card' : 'bg-muted/35'
                }`}
              >
                {/* Day Toggle */}
                <div className="md:w-36 shrink-0 flex items-center justify-between md:justify-start gap-3 pt-1">
                  <button
                    type="button"
                    onClick={() => toggleDay(wd.day)}
                    aria-pressed={isOpen}
                    className={`w-11 h-6 rounded-full transition-colors relative cursor-pointer shrink-0 ${
                      isOpen ? 'bg-primary' : 'bg-input'
                    }`}
                  >
                    <span
                      className={`block w-4 h-4 rounded-full bg-card shadow-sm transition-transform absolute top-1 ${
                        isOpen ? 'translate-x-6' : 'translate-x-1'
                      }`}
                    />
                  </button>
                  <span
                    className={`text-sm font-semibold ${
                      isOpen ? 'text-foreground' : 'text-muted-foreground'
                    }`}
                  >
                    {wd.label}
                  </span>
                </div>

                {/* Shifts or Day Off */}
                <div className="flex-1 space-y-2">
                  {!isOpen ? (
                    <div className="flex items-center justify-between py-1">
                      <span className="text-xs text-muted-foreground">Day off (no appointments)</span>
                      <button
                        type="button"
                        onClick={() => toggleDay(wd.day)}
                        className="text-xs font-semibold text-primary hover:underline cursor-pointer"
                      >
                        + Mark Available
                      </button>
                    </div>
                  ) : (
                    <>
                      {shifts.map((shift, idx) => {
                        const durationMin =
                          parseTimeToMinutes(shift.endTime) - parseTimeToMinutes(shift.startTime);
                        const slotCount =
                          bookingMode === 'slot'
                            ? computeSlotsForSession({
                                startTime: shift.startTime,
                                endTime: shift.endTime,
                                slotMinutes: Math.max(5, slotMinutes || 15),
                              }).length
                            : maxTokens;

                        return (
                          <div
                            key={`${wd.day}-${idx}`}
                            className="flex flex-wrap items-center gap-2"
                          >
                            <select
                              value={shift.startTime}
                              onChange={(e) =>
                                updateShiftTime(wd.day, idx, 'startTime', e.target.value)
                              }
                              aria-label={`${wd.label} shift ${idx + 1} start time`}
                              className="px-2.5 py-1.5 text-xs font-mono bg-background border border-input rounded-xl"
                            >
                              {optionsWithValue(shift.startTime).map((t) => (
                                <option key={t} value={t}>
                                  {format12h(t)}
                                </option>
                              ))}
                            </select>

                            <span className="text-xs text-muted-foreground">to</span>

                            <select
                              value={shift.endTime}
                              onChange={(e) =>
                                updateShiftTime(wd.day, idx, 'endTime', e.target.value)
                              }
                              aria-label={`${wd.label} shift ${idx + 1} end time`}
                              className="px-2.5 py-1.5 text-xs font-mono bg-background border border-input rounded-xl"
                            >
                              {optionsWithValue(shift.endTime)
                                .filter(
                                  (t) =>
                                    parseTimeToMinutes(t) > parseTimeToMinutes(shift.startTime)
                                )
                                .map((t) => (
                                  <option key={t} value={t}>
                                    {format12h(t)}
                                  </option>
                                ))}
                            </select>

                            <span className="text-[11px] font-mono tabular-nums text-muted-foreground ml-1">
                              {durationMin > 0
                                ? bookingMode === 'slot'
                                  ? `${slotCount} slots`
                                  : `${slotCount} tokens`
                                : 'Invalid'}
                            </span>

                            <button
                              type="button"
                              onClick={() => removeShift(wd.day, idx)}
                              aria-label={`Remove ${wd.label} shift ${idx + 1}`}
                              className="p-1.5 text-muted-foreground hover:text-destructive cursor-pointer ml-auto sm:ml-0"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}

                      <div className="flex flex-wrap items-center gap-4 pt-1">
                        {shifts.length < 3 && totalWeeklyShifts < 21 && (
                          <button
                            type="button"
                            onClick={() => addShiftToDay(wd.day)}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline cursor-pointer"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            Add evening/extra shift
                          </button>
                        )}
                        {wd.day >= 1 && wd.day <= 6 && (
                          <button
                            type="button"
                            onClick={() => copyDayToWeekdays(wd.day, true)}
                            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                            Apply to Mon–Sat
                          </button>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Step 3: Live Preview of What Patients Will See */}
      <div className="bg-ink text-ink-foreground rounded-2xl p-5 space-y-3 border border-white/10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CalendarClock className="w-4 h-4 text-token" />
            <span className="text-xs font-semibold uppercase tracking-wider text-token">
              Patient Booking Preview
            </span>
          </div>
          {samplePreview && (
            <span className="text-xs font-mono tabular-nums text-ink-foreground/75">
              {samplePreview.onlineCap} online · {samplePreview.walkinCap} walk-in per shift
            </span>
          )}
        </div>

        {!samplePreview ? (
          <p className="text-xs text-ink-foreground/70">
            Turn on at least one day above to preview bookable appointment times.
          </p>
        ) : bookingMode === 'slot' ? (
          <div className="space-y-2.5">
            <p className="text-xs text-ink-foreground/80">
              Sample shift ({samplePreview.dayLabel}, {samplePreview.shiftLabel}) creates{' '}
              <span className="font-mono font-semibold text-ink-foreground">
                {samplePreview.total} appointment slots
              </span>
              :
            </p>
            <div className="flex flex-wrap gap-1.5">
              {samplePreview.slots.slice(0, 8).map((slot) => (
                <span
                  key={slot}
                  className="px-2.5 py-1 text-[11px] font-mono tabular-nums bg-white/10 text-ink-foreground rounded-lg"
                >
                  {format12h(slot)}
                </span>
              ))}
              {samplePreview.slots.length > 8 && (
                <span className="px-2.5 py-1 text-[11px] font-mono text-ink-foreground/70">
                  +{samplePreview.slots.length - 8} more (until{' '}
                  {format12h(samplePreview.slots[samplePreview.slots.length - 1])})
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-3 text-xs text-ink-foreground/85">
            <Clock className="w-4 h-4 text-token shrink-0" />
            <span>
              Sample shift ({samplePreview.dayLabel}, {samplePreview.shiftLabel}) issues{' '}
              <strong className="font-mono text-ink-foreground">
                Token #1 to #{samplePreview.total}
              </strong>{' '}
              with ~{avgConsultMinutes} min estimated gap per token.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
