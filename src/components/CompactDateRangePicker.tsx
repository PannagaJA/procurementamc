import * as React from "react";
import { Calendar as CalendarIcon, RotateCcw, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Button } from "@/components/ui/button";

export interface DateRange {
  start: Date | null;
  end: Date | null;
}

export interface CompactDateRangePickerProps {
  /** Selected date range: { start, end } */
  value?: DateRange;
  /** Initial date range if uncontrolled */
  defaultValue?: DateRange;
  /** Callback fired when the selection changes */
  onChange?: (range: DateRange, days: number) => void;
  /** Earliest selectable date. Defaults to the beginning of today unless explicitly set to null */
  minDate?: Date | null;
  /** Latest selectable date */
  maxDate?: Date | null;
  /** Array of specific dates that should be disabled */
  disabledDates?: Date[];
  /** Number of upcoming months to render inside the scroll container (default: 6) */
  monthsToRender?: number;
  /** Initial month to start rendering from (defaults to start date or today) */
  initialMonth?: Date;
  /** Custom wrapper CSS class names */
  className?: string;
  /** Optional callback fired when the reset button is clicked */
  onReset?: () => void;
}

/* =========================================================================
   Date Utility Functions (Pure TypeScript, Zero External Calendar Libs)
   ========================================================================= */

/** Normalizes a date to midnight (00:00:00.000) local time */
export function normalizeDate(d: Date | null | undefined): Date | null {
  if (!d) return null;
  const copy = new Date(d);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

/** Checks whether two dates represent the exact same calendar day */
export function isSameDay(a: Date | null | undefined, b: Date | null | undefined): boolean {
  if (!a || !b) return false;
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/** Checks whether date a is strictly before date b */
export function isBeforeDay(a: Date, b: Date): boolean {
  const normA = normalizeDate(a)!.getTime();
  const normB = normalizeDate(b)!.getTime();
  return normA < normB;
}

/** Checks whether date a is strictly after date b */
export function isAfterDay(a: Date, b: Date): boolean {
  const normA = normalizeDate(a)!.getTime();
  const normB = normalizeDate(b)!.getTime();
  return normA > normB;
}

/** Calculates the inclusive number of days between two dates */
export function getInclusiveDays(start: Date | null, end: Date | null): number {
  if (!start) return 0;
  if (!end) return 1;
  const s = normalizeDate(start)!.getTime();
  const e = normalizeDate(end)!.getTime();
  const diffTime = Math.abs(e - s);
  return Math.round(diffTime / (1000 * 60 * 60 * 24)) + 1;
}

/** Formats a date into "MMM D" (e.g. "Nov 26") */
export function formatShortDate(d: Date | null): string {
  if (!d) return "";
  const month = d.toLocaleString("en-US", { month: "short" });
  const day = d.getDate();
  return `${month} ${day}`;
}

/** Formats month and year into "Month YYYY" (e.g. "November 2026") */
export function formatMonthYear(d: Date): string {
  return d.toLocaleString("en-US", { month: "long", year: "numeric" });
}

const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"] as const;

/* =========================================================================
   Main Component: CompactDateRangePicker
   ========================================================================= */

export const CompactDateRangePicker: React.FC<CompactDateRangePickerProps> = ({
  value,
  defaultValue = { start: null, end: null },
  onChange,
  minDate,
  maxDate,
  disabledDates = [],
  monthsToRender = 6,
  initialMonth,
  className,
  onReset,
}) => {
  // Normalize default / controlled values
  const [internalRange, setInternalRange] = React.useState<DateRange>({
    start: normalizeDate(value?.start ?? defaultValue.start),
    end: normalizeDate(value?.end ?? defaultValue.end),
  });

  // Track hover date for live preview before 2nd click
  const [hoverDate, setHoverDate] = React.useState<Date | null>(null);

  // Sync internal range if external value prop updates
  React.useEffect(() => {
    if (value !== undefined) {
      setInternalRange({
        start: normalizeDate(value.start),
        end: normalizeDate(value.end),
      });
    }
  }, [value?.start, value?.end]);

  // Default minDate: start of today unless explicitly set to null
  const effectiveMinDate = React.useMemo(() => {
    if (minDate === null) return null;
    if (minDate instanceof Date) return normalizeDate(minDate);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return today;
  }, [minDate]);

  const effectiveMaxDate = React.useMemo(() => {
    return maxDate ? normalizeDate(maxDate) : null;
  }, [maxDate]);

  const normalizedDisabledDates = React.useMemo(() => {
    return disabledDates.map((d) => normalizeDate(d)!);
  }, [disabledDates]);

  // Determine if a specific calendar date is disabled
  const isDateDisabled = React.useCallback(
    (d: Date): boolean => {
      const target = normalizeDate(d)!;
      if (effectiveMinDate && isBeforeDay(target, effectiveMinDate)) return true;
      if (effectiveMaxDate && isAfterDay(target, effectiveMaxDate)) return true;
      return normalizedDisabledDates.some((disabled) => isSameDay(disabled, target));
    },
    [effectiveMinDate, effectiveMaxDate, normalizedDisabledDates],
  );

  // Derive the active and preview ranges
  const isAwaitingSecondClick = !!(internalRange.start && !internalRange.end);

  const effectiveStart = React.useMemo(() => {
    if (!internalRange.start) return null;
    if (isAwaitingSecondClick && hoverDate) {
      return isBeforeDay(hoverDate, internalRange.start) ? hoverDate : internalRange.start;
    }
    return internalRange.start;
  }, [internalRange.start, isAwaitingSecondClick, hoverDate]);

  const effectiveEnd = React.useMemo(() => {
    if (!internalRange.start) return null;
    if (isAwaitingSecondClick && hoverDate) {
      return isBeforeDay(hoverDate, internalRange.start) ? internalRange.start : hoverDate;
    }
    return internalRange.end;
  }, [internalRange.start, internalRange.end, isAwaitingSecondClick, hoverDate]);

  const daysCount = React.useMemo(() => {
    return getInclusiveDays(effectiveStart, effectiveEnd);
  }, [effectiveStart, effectiveEnd]);

  // Date selection state-machine handler
  const handleDateClick = (date: Date) => {
    const clicked = normalizeDate(date)!;
    if (isDateDisabled(clicked)) return;

    // State 1: No selection yet OR both start and end are already selected (Third click resets)
    if (!internalRange.start || (internalRange.start && internalRange.end)) {
      const newRange: DateRange = { start: clicked, end: null };
      setInternalRange(newRange);
      setHoverDate(null);
      onChange?.(newRange, 1);
      return;
    }

    // State 2: First date is set, waiting for second click
    if (internalRange.start && !internalRange.end) {
      let finalStart = internalRange.start;
      let finalEnd = clicked;

      // Auto-swap if user clicks an earlier date on second click
      if (isBeforeDay(clicked, internalRange.start)) {
        finalStart = clicked;
        finalEnd = internalRange.start;
      }

      const finalRange: DateRange = { start: finalStart, end: finalEnd };
      const calculatedDays = getInclusiveDays(finalStart, finalEnd);

      setInternalRange(finalRange);
      setHoverDate(null);
      onChange?.(finalRange, calculatedDays);
    }
  };

  const handleReset = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    const emptyRange: DateRange = { start: null, end: null };
    setInternalRange(emptyRange);
    setHoverDate(null);
    onChange?.(emptyRange, 0);
    onReset?.();
  };

  // Generate the list of months to render
  const months = React.useMemo(() => {
    const baseDate = initialMonth ?? internalRange.start ?? new Date();
    const startYear = baseDate.getFullYear();
    const startMonth = baseDate.getMonth();

    const list: {
      year: number;
      month: number;
      label: string;
      days: Date[];
      emptyLeadingDays: number;
    }[] = [];

    for (let i = 0; i < monthsToRender; i++) {
      const targetMonthDate = new Date(startYear, startMonth + i, 1);
      const year = targetMonthDate.getFullYear();
      const month = targetMonthDate.getMonth();
      const label = formatMonthYear(targetMonthDate);

      const daysInMonth = new Date(year, month + 1, 0).getDate();
      const firstDayOfWeek = new Date(year, month, 1).getDay(); // 0 = Sunday

      const days: Date[] = [];
      for (let day = 1; day <= daysInMonth; day++) {
        days.push(new Date(year, month, day));
      }

      list.push({
        year,
        month,
        label,
        days,
        emptyLeadingDays: firstDayOfWeek,
      });
    }

    return list;
  }, [initialMonth, internalRange.start, monthsToRender]);

  // Header display summary label
  const headerSummaryText = React.useMemo(() => {
    if (effectiveStart && effectiveEnd) {
      if (isSameDay(effectiveStart, effectiveEnd)) {
        return formatShortDate(effectiveStart);
      }
      return `${formatShortDate(effectiveStart)} → ${formatShortDate(effectiveEnd)}`;
    }
    if (effectiveStart) {
      return `${formatShortDate(effectiveStart)} → Select end`;
    }
    return "Select dates";
  }, [effectiveStart, effectiveEnd]);

  const badgeText = React.useMemo(() => {
    if (!effectiveStart) return "Select dates";
    return `${daysCount} ${daysCount === 1 ? "day" : "days"}`;
  }, [effectiveStart, daysCount]);

  const hasSelection = !!(internalRange.start || internalRange.end);
  const today = React.useMemo(() => normalizeDate(new Date())!, []);

  return (
    <div
      className={cn(
        "w-[310px] max-w-full rounded-2xl border border-border/70 bg-card text-card-foreground shadow-lg overflow-hidden select-none flex flex-col font-sans transition-all",
        className,
      )}
    >
      {/* =========================================================================
          1. Top Summary & Day-Count Header
          ========================================================================= */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-border/60 bg-muted/20">
        <div className="flex items-center gap-2 min-w-0">
          <CalendarIcon className="w-3.5 h-3.5 text-[#0B1437] dark:text-slate-300 shrink-0" />
          <span
            className={cn(
              "text-xs font-semibold truncate",
              effectiveStart ? "text-foreground" : "text-muted-foreground",
            )}
            title={headerSummaryText}
          >
            {headerSummaryText}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <span
            className={cn(
              "px-2 py-0.5 text-[11px] font-semibold rounded-full transition-colors",
              effectiveStart
                ? "bg-[#0B1437] text-white dark:bg-slate-800 dark:text-slate-100"
                : "bg-muted text-muted-foreground",
            )}
          >
            {badgeText}
          </span>

          {hasSelection && (
            <button
              type="button"
              onClick={handleReset}
              className="p-1 rounded-full text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-colors"
              title="Reset selection"
              aria-label="Reset selection"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* =========================================================================
          2. Fixed Weekday Header (Su - Sa)
          ========================================================================= */}
      <div className="grid grid-cols-7 px-3 py-1.5 border-b border-border/40 bg-card text-[11px] font-semibold text-muted-foreground text-center">
        {WEEKDAYS.map((day) => (
          <div key={day} className="w-full flex items-center justify-center">
            {day}
          </div>
        ))}
      </div>

      {/* =========================================================================
          3. Scrollable Month Container (Fixed max-h-[250px], Smooth Scroll)
          ========================================================================= */}
      <div
        className="max-h-[250px] overflow-y-auto scroll-smooth divide-y divide-border/20 touch-pan-y"
        onMouseLeave={() => setHoverDate(null)}
      >
        {months.map(({ label, days, emptyLeadingDays, year, month }) => (
          <div key={`${year}-${month}`} className="pb-3">
            {/* Sticky Month Title */}
            <div className="sticky top-0 z-20 bg-card/95 backdrop-blur-xs py-1.5 px-3.5 text-xs font-bold text-foreground border-b border-border/30 tracking-tight shadow-2xs">
              {label}
            </div>

            {/* Month Days Grid */}
            <div className="grid grid-cols-7 px-3 pt-1.5 text-center">
              {/* Empty leading slots */}
              {Array.from({ length: emptyLeadingDays }).map((_, idx) => (
                <div key={`empty-${idx}`} className="h-8 w-full" />
              ))}

              {/* Day cells */}
              {days.map((day) => {
                const dayNorm = normalizeDate(day)!;
                const disabled = isDateDisabled(dayNorm);
                const isToday = isSameDay(dayNorm, today);

                const isStart = effectiveStart ? isSameDay(dayNorm, effectiveStart) : false;
                const isEnd = effectiveEnd ? isSameDay(dayNorm, effectiveEnd) : false;

                const hasValidRange = !!(effectiveStart && effectiveEnd);
                const isSingleDay = hasValidRange && isSameDay(effectiveStart, effectiveEnd);

                const inRange =
                  hasValidRange &&
                  !isSingleDay &&
                  isAfterDay(dayNorm, effectiveStart!) &&
                  isBeforeDay(dayNorm, effectiveEnd!);

                const dayOfWeek = day.getDay(); // 0 = Sunday, 6 = Saturday
                const isFirstDayOfMonth = day.getDate() === 1;
                const isLastDayOfMonth =
                  day.getDate() === new Date(day.getFullYear(), day.getMonth() + 1, 0).getDate();

                return (
                  <div
                    key={day.toISOString()}
                    className="relative flex items-center justify-center h-8 my-0.5"
                    onMouseEnter={() => {
                      if (!disabled && isAwaitingSecondClick) {
                        setHoverDate(dayNorm);
                      }
                    }}
                  >
                    {/* Range highlight connecting background strip */}
                    {hasValidRange && !isSingleDay && (
                      <>
                        {/* Intermediate range fill */}
                        {inRange && (
                          <div
                            className={cn(
                              "absolute inset-y-0 inset-x-0 bg-[#0B1437]/10 dark:bg-slate-800/80 transition-colors",
                              (dayOfWeek === 0 || isFirstDayOfMonth) && "rounded-l-full",
                              (dayOfWeek === 6 || isLastDayOfMonth) && "rounded-r-full",
                            )}
                          />
                        )}

                        {/* Start day right half strip */}
                        {isStart && !isSameDay(effectiveStart!, effectiveEnd!) && (
                          <div
                            className={cn(
                              "absolute inset-y-0 right-0 left-1/2 bg-[#0B1437]/10 dark:bg-slate-800/80",
                              (dayOfWeek === 6 || isLastDayOfMonth) && "rounded-r-full",
                            )}
                          />
                        )}

                        {/* End day left half strip */}
                        {isEnd && !isSameDay(effectiveStart!, effectiveEnd!) && (
                          <div
                            className={cn(
                              "absolute inset-y-0 left-0 right-1/2 bg-[#0B1437]/10 dark:bg-slate-800/80",
                              (dayOfWeek === 0 || isFirstDayOfMonth) && "rounded-l-full",
                            )}
                          />
                        )}
                      </>
                    )}

                    {/* Day Number Button */}
                    <button
                      type="button"
                      disabled={disabled}
                      onClick={() => handleDateClick(day)}
                      aria-label={day.toLocaleDateString("en-US", {
                        weekday: "long",
                        year: "numeric",
                        month: "long",
                        day: "numeric",
                      })}
                      className={cn(
                        "relative z-10 w-7 h-7 sm:w-7.5 sm:h-7.5 flex items-center justify-center rounded-full text-xs font-medium transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 active:scale-95",
                        // Disabled style
                        disabled &&
                          "text-muted-foreground/35 cursor-not-allowed pointer-events-none line-through",
                        // Normal unselected day
                        !disabled &&
                          !isStart &&
                          !isEnd &&
                          !inRange &&
                          "text-foreground hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer",
                        // Today highlight ring (when not selected)
                        isToday &&
                          !isStart &&
                          !isEnd &&
                          "font-bold text-[#0B1437] dark:text-white ring-1 ring-[#0B1437]/30 dark:ring-slate-600",
                        // Intermediate range day
                        inRange &&
                          !disabled &&
                          "text-[#0B1437] dark:text-slate-100 font-semibold hover:bg-[#0B1437]/20 dark:hover:bg-slate-700/80 cursor-pointer",
                        // Start or End date (solid dark navy accent styling)
                        (isStart || isEnd) &&
                          "bg-[#0B1437] text-white dark:bg-slate-100 dark:text-slate-900 font-bold shadow-xs hover:bg-[#111f54] dark:hover:bg-white cursor-pointer scale-105",
                      )}
                    >
                      {day.getDate()}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      {/* =========================================================================
          4. Compact Footer Hint
          ========================================================================= */}
      <div className="flex items-center justify-between px-3 py-1.5 border-t border-border/40 bg-muted/10 text-[11px] text-muted-foreground">
        <span>
          {!internalRange.start
            ? "Click start date"
            : !internalRange.end
              ? "Click end date"
              : `${daysCount} selected`}
        </span>
        {hasSelection && (
          <button
            type="button"
            onClick={handleReset}
            className="text-[11px] font-medium text-[#0B1437] dark:text-slate-300 hover:underline cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
};

/* =========================================================================
   Convenience Wrapper: CompactDateRangePickerPopover
   Allows one-line integration with a dropdown trigger button
   ========================================================================= */

export interface CompactDateRangePickerPopoverProps extends CompactDateRangePickerProps {
  placeholder?: string;
  disabled?: boolean;
  triggerClassName?: string;
}

export const CompactDateRangePickerPopover: React.FC<CompactDateRangePickerPopoverProps> = ({
  value,
  defaultValue,
  onChange,
  placeholder = "Select date range",
  disabled = false,
  triggerClassName,
  ...pickerProps
}) => {
  const [open, setOpen] = React.useState(false);
  const [range, setRange] = React.useState<DateRange>({
    start: normalizeDate(value?.start ?? defaultValue?.start),
    end: normalizeDate(value?.end ?? defaultValue?.end),
  });

  React.useEffect(() => {
    if (value !== undefined) {
      setRange({
        start: normalizeDate(value.start),
        end: normalizeDate(value.end),
      });
    }
  }, [value?.start, value?.end]);

  const handleChange = (newRange: DateRange, days: number) => {
    setRange(newRange);
    onChange?.(newRange, days);
    // Optionally auto-close if both dates are chosen
    if (newRange.start && newRange.end) {
      // Small timeout for smooth visual feedback before closing
      setTimeout(() => setOpen(false), 280);
    }
  };

  const displayText = React.useMemo(() => {
    if (range.start && range.end) {
      const days = getInclusiveDays(range.start, range.end);
      return `${formatShortDate(range.start)} - ${formatShortDate(range.end)} (${days}d)`;
    }
    if (range.start) {
      return `${formatShortDate(range.start)} - ...`;
    }
    return placeholder;
  }, [range.start, range.end, placeholder]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          className={cn(
            "w-auto justify-between text-left font-normal h-9 px-3 rounded-xl border border-input bg-background text-xs sm:text-sm hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-foreground active:scale-100 hover:scale-100 transition-colors gap-2",
            !range.start && "text-muted-foreground",
            triggerClassName,
          )}
        >
          <div className="flex items-center gap-2 truncate">
            <CalendarIcon className="h-4 w-4 shrink-0 text-[#0B1437] dark:text-slate-300" />
            <span className="truncate">{displayText}</span>
          </div>
          {range.start && (
            <span
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                const empty = { start: null, end: null };
                setRange(empty);
                onChange?.(empty, 0);
              }}
              className="text-muted-foreground hover:text-foreground p-0.5 rounded-full hover:bg-muted ml-1"
            >
              <X className="h-3 w-3" />
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-auto p-0 border-none bg-transparent shadow-none"
      >
        <CompactDateRangePicker
          value={range}
          onChange={handleChange}
          {...pickerProps}
        />
      </PopoverContent>
    </Popover>
  );
};
