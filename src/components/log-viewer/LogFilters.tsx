/**
 * Log Filters Component
 *
 * Compact filter row rendered in the log table toolbar: date range, HTTP code and
 * method (web access/error logs), level (any log that has one) and per-column
 * value filters (Apache error "module", dpkg "action"). Every group sits on the
 * same baseline as the search input that LogTable renders before it.
 */

import { dateLocale } from '../../utils/dateLocale';
import React, { useState, useEffect, useMemo } from 'react';
import { X, Calendar, ChevronLeft, ChevronRight, EyeOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui/Button.js';
import type { LogFilters as LogFiltersType, LogEntry } from '../../types/logViewer.js';

interface LogFiltersProps {
    filters: LogFiltersType;
    onFiltersChange: (filters: Partial<LogFiltersType>) => void;
    logType?: string;
    logDateRange?: { min?: Date; max?: Date };
    pluginId?: string;
    logs?: LogEntry[]; // Logs to analyze for available filter values
}

/** Columns that get a value filter when they hold a small set of distinct values. */
export const FIELD_FILTER_COLUMNS = ['module', 'action'] as const;
const FIELD_FILTER_MAX_VALUES = 15;
/** Above this many values a column filter is a select, not chips. */
const FIELD_CHIPS_MAX = 6;
const WEB_PLUGINS = new Set(['apache', 'nginx', 'npm']);
const ALL_LEVELS = ['emerg', 'alert', 'crit', 'error', 'warn', 'notice', 'info', 'debug'];
const ALL_HTTP_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS'];
const ALL_HTTP_CODES = [200, 201, 202, 204, 206, 301, 302, 304, 307, 308, 400, 401, 403, 404, 408, 429, 500, 502, 503, 504];

const CHIP_BASE = 'h-7 px-2.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap border';
const CHIP_OFF = 'bg-[#0d1117] text-gray-300 border-gray-700 hover:bg-[#161b22] hover:text-gray-100';
const CHIP_ON = 'bg-cyan-500/15 text-cyan-300 border-cyan-500/60';

/** One labelled group of toggle chips. */
const ChipGroup: React.FC<{
    label: string;
    values: string[];
    isActive: (value: string) => boolean;
    onToggle: (value: string) => void;
}> = ({ label, values, isActive, onToggle }) => {
    const anyActive = values.some(isActive);
    return (
        <fieldset className="flex items-center gap-1 m-0 p-0 border-0 min-w-0" aria-label={label}>
            <span className={`text-[11px] font-medium mr-1 ${anyActive ? 'text-cyan-400' : 'text-gray-500'}`}>{label}</span>
            {values.map((value) => (
                <button
                    key={value}
                    type="button"
                    aria-pressed={isActive(value)}
                    onClick={() => onToggle(value)}
                    className={`${CHIP_BASE} ${isActive(value) ? CHIP_ON : CHIP_OFF}`}
                >
                    {value}
                </button>
            ))}
        </fieldset>
    );
};

const toggleIn = <T,>(list: T[] | undefined, value: T): T[] | undefined => {
    const current = list ?? [];
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    return next.length > 0 ? next : undefined;
};

interface FilterValues {
    levels: Set<string>;
    httpCodes: Set<number>;
    httpMethods: Set<string>;
    fields: Record<string, Set<string>>;
}

/** Adds one line's value of a filtered column, up to the cap (past it the column gets no filter). */
const addFieldValue = (set: Set<string>, raw: unknown): void => {
    if ((typeof raw !== 'string' && typeof raw !== 'number') || set.size > FIELD_FILTER_MAX_VALUES) return;
    const value = String(raw).trim();
    if (value && value !== '-') set.add(value);
};

/** Every value each filter can offer, read from the lines of the file. */
const collectFilterValues = (logs: LogEntry[]): FilterValues => {
    const values: FilterValues = { levels: new Set(), httpCodes: new Set(), httpMethods: new Set(), fields: {} };
    for (const col of FIELD_FILTER_COLUMNS) values.fields[col] = new Set();
    for (const log of logs) {
        if (log.level) values.levels.add(String(log.level).toLowerCase());
        const code = Number(log.status || log.statusCode || log.code || 0);
        if (ALL_HTTP_CODES.includes(code)) values.httpCodes.add(code);
        const rawMethod = log.method || log.httpMethod;
        const method = typeof rawMethod === 'string' ? rawMethod.toUpperCase() : '';
        if (ALL_HTTP_METHODS.includes(method)) values.httpMethods.add(method);
        for (const col of FIELD_FILTER_COLUMNS) addFieldValue(values.fields[col], log[col]);
    }
    return values;
};

/** Column value filters with one column set (or cleared); undefined when none is left. */
const setField = (
    current: Record<string, string[] | undefined>,
    column: string,
    values: string[] | undefined
): Record<string, string[]> | undefined => {
    const next = { ...current, [column]: values };
    const cleaned = Object.fromEntries(
        Object.entries(next).filter((entry): entry is [string, string[]] => Boolean(entry[1]?.length))
    );
    return Object.keys(cleaned).length > 0 ? cleaned : undefined;
};

/** Long value lists (dpkg actions...): one choice in a select instead of a row of chips. */
const FieldSelect: React.FC<{
    label: string;
    allLabel: string;
    values: string[];
    selected?: string;
    onSelect: (value: string | undefined) => void;
}> = ({ label, allLabel, values, selected, onSelect }) => (
    <label className="flex items-center gap-1">
        <span className={`text-[11px] font-medium mr-1 ${selected ? 'text-cyan-400' : 'text-gray-500'}`}>{label}</span>
        <select
            value={selected ?? ''}
            onChange={(e) => onSelect(e.target.value || undefined)}
            className={`h-7 px-1.5 rounded-md text-xs border focus:outline-none focus:ring-2 focus:ring-cyan-500 ${selected ? CHIP_ON : CHIP_OFF}`}
        >
            <option value="">{allLabel}</option>
            {values.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>
    </label>
);

export const LogFilters: React.FC<LogFiltersProps> = ({
    filters,
    onFiltersChange,
    logType = 'syslog',
    logDateRange,
    pluginId,
    logs = []
}) => {
    const { t } = useTranslation();
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [currentMonth, setCurrentMonth] = useState(new Date());
    const [selectingRange, setSelectingRange] = useState<{ start: Date | null; end: Date | null }>({ start: null, end: null });

    // Close date picker when clicking outside
    useEffect(() => {
        if (!showDatePicker) return;
        const handleClickOutside = (event: MouseEvent) => {
            const target = event.target as HTMLElement;
            if (!target.closest('.date-picker-container')) {
                setShowDatePicker(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, [showDatePicker]);

    const fieldFilters = useMemo(
        () => (filters.fields ?? {}) as Record<string, string[] | undefined>,
        [filters.fields]
    );
    const hasActiveFilters = Boolean(
        filters.search || filters.dateFrom || filters.dateTo ||
        filters.level?.length || filters.httpCode?.length || filters.httpMethod?.length ||
        Object.values(fieldFilters).some((v) => v && v.length > 0)
    );

    const handleReset = () => {
        onFiltersChange({
            search: undefined,
            level: undefined,
            httpCode: undefined,
            dateFrom: undefined,
            dateTo: undefined,
            httpMethod: undefined,
            fields: undefined,
            showUnparsed: undefined
        });
    };


    // A group with a single choice filters nothing: shown only when that choice is active
    const worthShowing = <T,>(values: T[], active: T[] | undefined): boolean =>
        values.length >= 2 || (active?.length ?? 0) > 0;

    // Analyze logs to detect the values each filter can offer
    const availableValues = useMemo(() => collectFilterValues(logs), [logs]);

    // Only values present in the logs, plus any still selected
    const levels = useMemo(
        () => ALL_LEVELS.filter((level) => availableValues.levels.has(level) || filters.level?.includes(level)),
        [availableValues.levels, filters.level]
    );

    const isWeb = WEB_PLUGINS.has(pluginId ?? '') && (logType === 'access' || logType === 'error');

    const httpCodes = useMemo(() => {
        if (!isWeb) return [];
        return ALL_HTTP_CODES.filter((code) => availableValues.httpCodes.has(code) || filters.httpCode?.includes(code));
    }, [isWeb, availableValues.httpCodes, filters.httpCode]);

    const httpMethods = useMemo(() => {
        if (!isWeb) return [];
        return ALL_HTTP_METHODS.filter((method) => availableValues.httpMethods.has(method) || filters.httpMethod?.includes(method));
    }, [isWeb, availableValues.httpMethods, filters.httpMethod]);

    // Value filters: a column qualifies with 2 to FIELD_FILTER_MAX_VALUES distinct values
    const fieldGroups = useMemo(() => {
        return FIELD_FILTER_COLUMNS.map((col) => {
            const selected = fieldFilters[col] ?? [];
            const values = [...new Set([...availableValues.fields[col], ...selected])].sort((a, b) => a.localeCompare(b));
            return { col, values };
        }).filter(({ col, values }) =>
            (values.length >= 2 || (fieldFilters[col]?.length ?? 0) > 0) && values.length <= FIELD_FILTER_MAX_VALUES);
    }, [availableValues.fields, fieldFilters]);

    // Calendar utilities
    const getDaysInMonth = (date: Date) => {
        const year = date.getFullYear();
        const month = date.getMonth();
        const firstDay = new Date(year, month, 1);
        const lastDay = new Date(year, month + 1, 0);
        const daysInMonth = lastDay.getDate();
        const startingDayOfWeek = firstDay.getDay();
        
        const days: Array<{ date: Date; isCurrentMonth: boolean; isAvailable: boolean }> = [];
        
        // Add previous month's trailing days
        const prevMonth = new Date(year, month - 1, 0);
        for (let i = startingDayOfWeek - 1; i >= 0; i--) {
            const date = new Date(year, month - 1, prevMonth.getDate() - i);
            days.push({ date, isCurrentMonth: false, isAvailable: isDateAvailable(date) });
        }
        
        // Add current month's days
        for (let day = 1; day <= daysInMonth; day++) {
            const date = new Date(year, month, day);
            days.push({ date, isCurrentMonth: true, isAvailable: isDateAvailable(date) });
        }
        
        // Add next month's leading days to fill the grid
        const remainingDays = 42 - days.length; // 6 rows * 7 days
        for (let day = 1; day <= remainingDays; day++) {
            const date = new Date(year, month + 1, day);
            days.push({ date, isCurrentMonth: false, isAvailable: isDateAvailable(date) });
        }
        
        return days;
    };

    const isDateAvailable = (date: Date): boolean => {
        if (!logDateRange?.min || !logDateRange?.max) return true;
        const dateOnly = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        const minDate = new Date(logDateRange.min.getFullYear(), logDateRange.min.getMonth(), logDateRange.min.getDate());
        const maxDate = new Date(logDateRange.max.getFullYear(), logDateRange.max.getMonth(), logDateRange.max.getDate());
        return dateOnly >= minDate && dateOnly <= maxDate;
    };

    const isDateInRange = (date: Date, start: Date | null, end: Date | null): boolean => {
        if (!start || !end) return false;
        const dateOnly = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        const startOnly = new Date(start.getFullYear(), start.getMonth(), start.getDate());
        const endOnly = new Date(end.getFullYear(), end.getMonth(), end.getDate());
        return dateOnly >= startOnly && dateOnly <= endOnly;
    };

    const handleDateClick = (date: Date) => {
        if (!isDateAvailable(date)) return;
        
        const dateOnly = new Date(date.getFullYear(), date.getMonth(), date.getDate());
        
        if (!selectingRange.start || (selectingRange.start && selectingRange.end)) {
            // Start new selection
            setSelectingRange({ start: dateOnly, end: null });
        } else {
            // Complete selection
            if (dateOnly < selectingRange.start) {
                // If clicked date is before start, swap them
                setSelectingRange({ start: dateOnly, end: selectingRange.start });
            } else {
                setSelectingRange({ start: selectingRange.start, end: dateOnly });
            }
        }
    };

    const applyDateRange = () => {
        if (selectingRange.start && selectingRange.end) {
            const start = new Date(selectingRange.start);
            start.setHours(0, 0, 0, 0);
            const end = new Date(selectingRange.end);
            end.setHours(23, 59, 59, 999);
            onFiltersChange({ dateFrom: start, dateTo: end });
            setShowDatePicker(false);
            setSelectingRange({ start: null, end: null });
        }
    };

    const clearDateRange = () => {
        onFiltersChange({ dateFrom: undefined, dateTo: undefined });
        setSelectingRange({ start: null, end: null });
        setShowDatePicker(false);
    };

    // Initialize current month based on logDateRange or current date
    useEffect(() => {
        if (logDateRange?.min) {
            setCurrentMonth(new Date(logDateRange.min));
        } else if (filters.dateFrom) {
            setCurrentMonth(new Date(filters.dateFrom));
        }
    }, [logDateRange, filters.dateFrom]);

    // Initialize selectingRange from filters
    useEffect(() => {
        if (filters.dateFrom && filters.dateTo && showDatePicker) {
            setSelectingRange({
                start: new Date(filters.dateFrom),
                end: new Date(filters.dateTo)
            });
        } else if (!filters.dateFrom && !filters.dateTo) {
            setSelectingRange({ start: null, end: null });
        }
    }, [filters.dateFrom, filters.dateTo, showDatePicker]);

    const calendarDays = useMemo(() => getDaysInMonth(currentMonth), [currentMonth, logDateRange]);
    // 2023-01-01 is a Sunday: the week of the calendar starts on it
    const monthNames = Array.from({ length: 12 }, (_, month) => new Date(2023, month, 1).toLocaleDateString(dateLocale(), { month: 'long' }));
    const dayNames = Array.from({ length: 7 }, (_, day) => new Date(2023, 0, 1 + day).toLocaleDateString(dateLocale(), { weekday: 'short' }));


    return (
        <>
            <div className="relative date-picker-container">
                <button
                    onClick={() => {
                        // If filter is already active, clear it
                        if (filters.dateFrom && filters.dateTo) {
                            onFiltersChange({ dateFrom: undefined, dateTo: undefined });
                            return;
                        }
                        // Otherwise, toggle date picker
                        setShowDatePicker(!showDatePicker);
                    }}
                    className={`${CHIP_BASE} flex items-center gap-1.5 ${filters.dateFrom && filters.dateTo ? CHIP_ON : CHIP_OFF}`}
                    title={
                        filters.dateFrom && filters.dateTo
                            ? t('logFilters.resetDate')
                            : logDateRange?.min && logDateRange?.max
                                ? `${t('logFilters.file')}: ${new Date(logDateRange.min).toLocaleDateString(dateLocale())} - ${new Date(logDateRange.max).toLocaleDateString(dateLocale())} - ${t('logFilters.clickToFilter')}`
                                : t('logFilters.clickToFilter')
                    }
                >
                    <Calendar size={14} />
                    {filters.dateFrom && filters.dateTo ? (
                        <span>
                            {(() => {
                                const fromDate = new Date(filters.dateFrom);
                                const toDate = new Date(filters.dateTo);
                                const fromDay = new Date(fromDate.getFullYear(), fromDate.getMonth(), fromDate.getDate());
                                const toDay = new Date(toDate.getFullYear(), toDate.getMonth(), toDate.getDate());
                                const daysDiff = Math.floor((toDay.getTime() - fromDay.getTime()) / (1000 * 60 * 60 * 24));
                                
                                if (daysDiff > 0) {
                                    // Multiple days - show range
                                    return `${fromDate.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit' })} - ${toDate.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit' })}`;
                                } else {
                                    // Single day
                                    return fromDate.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit' });
                                }
                            })()}
                        </span>
                    ) : logDateRange?.min && logDateRange?.max ? (
                        <span>
                            {(() => {
                                const minDate = new Date(logDateRange.min);
                                const maxDate = new Date(logDateRange.max);
                                const minDay = new Date(minDate.getFullYear(), minDate.getMonth(), minDate.getDate());
                                const maxDay = new Date(maxDate.getFullYear(), maxDate.getMonth(), maxDate.getDate());
                                const daysDiff = Math.floor((maxDay.getTime() - minDay.getTime()) / (1000 * 60 * 60 * 24));
                                
                                if (daysDiff > 0) {
                                    // Multiple days - show range (informational only)
                                    return `${minDate.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit' })} - ${maxDate.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit' })}`;
                                } else {
                                    // Single day
                                    return minDate.toLocaleDateString(dateLocale(), { day: '2-digit', month: '2-digit' });
                                }
                            })()}
                        </span>
                    ) : (
                        <span>{t('logFilters.date')}</span>
                    )}
                </button>
                {/* Calendar Date Picker Dropdown */}
                {showDatePicker && (
                    <div className="absolute top-full left-0 mt-2 bg-[#1a1a1a] border border-gray-700 rounded-lg p-4 shadow-xl z-50 w-[320px]">
                        {/* Calendar Header */}
                        <div className="flex items-center justify-between mb-4">
                            <button
                                onClick={() => {
                                    const prevMonth = new Date(currentMonth);
                                    prevMonth.setMonth(prevMonth.getMonth() - 1);
                                    setCurrentMonth(prevMonth);
                                }}
                                className="p-1 hover:bg-gray-700 rounded transition-colors"
                                title={t('logFilters.previousMonth')}
                            >
                                <ChevronLeft size={18} className="text-gray-400" />
                            </button>
                            <div className="text-sm font-medium text-gray-200">
                                {monthNames[currentMonth.getMonth()]} {currentMonth.getFullYear()}
                            </div>
                            <button
                                onClick={() => {
                                    const nextMonth = new Date(currentMonth);
                                    nextMonth.setMonth(nextMonth.getMonth() + 1);
                                    setCurrentMonth(nextMonth);
                                }}
                                className="p-1 hover:bg-gray-700 rounded transition-colors"
                                title={t('logFilters.nextMonth')}
                            >
                                <ChevronRight size={18} className="text-gray-400" />
                            </button>
                        </div>

                        {/* Day Names Header */}
                        <div className="grid grid-cols-7 gap-1 mb-2">
                            {dayNames.map((day) => (
                                <div key={day} className="text-xs font-medium text-gray-500 text-center py-1">
                                    {day}
                                </div>
                            ))}
                        </div>

                        {/* Calendar Grid */}
                        <div className="grid grid-cols-7 gap-1">
                            {calendarDays.map((day, index) => {
                                const dateOnly = new Date(day.date.getFullYear(), day.date.getMonth(), day.date.getDate());
                                const isSelectedStart = selectingRange.start && 
                                    dateOnly.getTime() === selectingRange.start.getTime();
                                const isSelectedEnd = selectingRange.end && 
                                    dateOnly.getTime() === selectingRange.end.getTime();
                                const isInRange = isDateInRange(dateOnly, selectingRange.start, selectingRange.end);
                                const isToday = dateOnly.getTime() === new Date(new Date().getFullYear(), new Date().getMonth(), new Date().getDate()).getTime();
                                const isInLogRange = logDateRange?.min && logDateRange?.max && 
                                    dateOnly >= new Date(logDateRange.min.getFullYear(), logDateRange.min.getMonth(), logDateRange.min.getDate()) &&
                                    dateOnly <= new Date(logDateRange.max.getFullYear(), logDateRange.max.getMonth(), logDateRange.max.getDate());

                                return (
                                    <button
                                        key={index}
                                        onClick={() => handleDateClick(day.date)}
                                        disabled={!day.isAvailable}
                                        className={`
                                            aspect-square text-xs font-medium rounded transition-colors
                                            ${!day.isCurrentMonth 
                                                ? 'text-gray-600' 
                                                : day.isAvailable 
                                                    ? 'text-gray-200 hover:bg-cyan-500/30' 
                                                    : 'text-gray-600 cursor-not-allowed opacity-50'
                                            }
                                            ${isSelectedStart || isSelectedEnd
                                                ? 'bg-cyan-500 text-white font-bold'
                                                : ''
                                            }
                                            ${isInRange && !isSelectedStart && !isSelectedEnd
                                                ? 'bg-cyan-500/20 text-cyan-300'
                                                : ''
                                            }
                                            ${isToday && !isSelectedStart && !isSelectedEnd
                                                ? 'ring-2 ring-cyan-400/50'
                                                : ''
                                            }
                                            ${isInLogRange && !isInRange && !isSelectedStart && !isSelectedEnd && day.isCurrentMonth
                                                ? 'bg-blue-500/10'
                                                : ''
                                            }
                                        `}
                                        title={
                                            !day.isAvailable 
                                                ? t('logFilters.notInFile')
                                                : day.isCurrentMonth
                                                    ? dateOnly.toLocaleDateString(dateLocale())
                                                    : ''
                                        }
                                    >
                                        {day.date.getDate()}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Selected Range Display */}
                        {(selectingRange.start || selectingRange.end) && (
                            <div className="mt-4 pt-4 border-t border-gray-700">
                                <div className="text-xs text-gray-400 mb-2">
                                    {selectingRange.start && selectingRange.end ? (
                                        <>
                                            {t('logFilters.selection')}: {selectingRange.start.toLocaleDateString(dateLocale())} - {selectingRange.end.toLocaleDateString(dateLocale())}
                                        </>
                                    ) : selectingRange.start ? (
                                        <>
                                            {t('logFilters.pickEnd')}
                                        </>
                                    ) : null}
                                </div>
                            </div>
                        )}

                        {/* Action Buttons */}
                        <div className="flex gap-2 mt-4 pt-4 border-t border-gray-700">
                            <Button
                                onClick={applyDateRange}
                                variant="primary"
                                size="sm"
                                className="flex-1"
                                disabled={!selectingRange.start || !selectingRange.end}
                            >
                                {t('logFilters.apply')}
                            </Button>
                            <Button
                                onClick={clearDateRange}
                                variant="ghost"
                                size="sm"
                            >
                                {t('logFilters.reset')}
                            </Button>
                        </div>

                        {/* Info about log file date range */}
                        {logDateRange?.min && logDateRange?.max && (
                            <div className="mt-3 pt-3 border-t border-gray-700">
                                <div className="text-xs text-gray-500 text-center">
                                    {t('logFilters.file')}: {logDateRange.min.toLocaleDateString(dateLocale())} - {logDateRange.max.toLocaleDateString(dateLocale())}
                                </div>
                            </div>
                        )}
                    </div>
                )}
            </div>
            {worthShowing(httpCodes, filters.httpCode) && (
                <ChipGroup
                    label={t('logViewer.table.filterHttpCode')}
                    values={httpCodes.map(String)}
                    isActive={(v) => Boolean(filters.httpCode?.includes(Number(v)))}
                    onToggle={(v) => onFiltersChange({ httpCode: toggleIn(filters.httpCode, Number(v)) })}
                />
            )}
            {worthShowing(httpMethods, filters.httpMethod) && (
                <ChipGroup
                    label={t('logViewer.table.filterHttpMethod')}
                    values={httpMethods}
                    isActive={(v) => Boolean(filters.httpMethod?.includes(v))}
                    onToggle={(v) => onFiltersChange({ httpMethod: toggleIn(filters.httpMethod, v) })}
                />
            )}
            {worthShowing(levels, filters.level) && (
                <ChipGroup
                    label={t('logViewer.table.filterLevel')}
                    values={levels}
                    isActive={(v) => Boolean(filters.level?.includes(v))}
                    onToggle={(v) => onFiltersChange({ level: toggleIn(filters.level, v) })}
                />
            )}
            {fieldGroups.map(({ col, values }) => (
                values.length > FIELD_CHIPS_MAX ? (
                    <FieldSelect
                        key={col}
                        label={t(`logViewer.table.columns.${col}`)}
                        allLabel={t('logViewer.table.filterAll')}
                        values={values}
                        selected={fieldFilters[col]?.[0]}
                        onSelect={(v) => onFiltersChange({ fields: setField(fieldFilters, col, v ? [v] : undefined) })}
                    />
                ) : (
                    <ChipGroup
                        key={col}
                        label={t(`logViewer.table.columns.${col}`)}
                        values={values}
                        isActive={(v) => Boolean(fieldFilters[col]?.includes(v))}
                        onToggle={(v) => onFiltersChange({ fields: setField(fieldFilters, col, toggleIn(fieldFilters[col], v)) })}
                    />
                )
            ))}
            {filters.showUnparsed === false && (
                <button
                    type="button"
                    onClick={() => onFiltersChange({ showUnparsed: undefined })}
                    className={`${CHIP_BASE} flex items-center gap-1.5 bg-red-500/15 text-red-300 border-red-500/50 hover:bg-red-500/25`}
                    title={t('logViewer.table.showUnparsed')}
                >
                    <EyeOff size={13} />
                    {t('logViewer.table.unparsedHidden')}
                </button>
            )}
            {hasActiveFilters && (
                <button
                    type="button"
                    onClick={handleReset}
                    className="h-7 px-2 rounded-md text-xs font-medium text-cyan-400 hover:text-cyan-300 hover:bg-cyan-500/10 flex items-center gap-1"
                >
                    <X size={13} />
                    {t('logViewer.table.resetFilters')}
                </button>
            )}
        </>
    );
};
