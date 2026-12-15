/**
 * Slider with "-" and "+" buttons and the current value on the right.
 * Used by the theme screen for the card opacity, the animation speed and range parameters.
 */

import React from 'react';
import { Minus, Plus } from 'lucide-react';

interface RangeStepperProps {
    value: number;
    min: number;
    max: number;
    step: number;
    onChange: (v: number) => void;
    /** Called by the "-" button (lets the caller invert the direction, e.g. speed). */
    onDecrease: () => void;
    onIncrease: () => void;
    decreaseLabel: string;
    increaseLabel: string;
    display: React.ReactNode;
    label: string;
}

const STEP_BUTTON = 'shrink-0 w-8 h-8 rounded-lg border border-gray-700 lv-inset text-gray-300 hover:text-white hover:border-yellow-500/50 flex items-center justify-center transition-colors';

export const RangeStepper: React.FC<RangeStepperProps> = ({ value, min, max, step, onChange, onDecrease, onIncrease, decreaseLabel, increaseLabel, display, label }) => (
    <div className="flex items-center gap-2 w-full">
        <button type="button" onClick={onDecrease} className={STEP_BUTTON} title={decreaseLabel} aria-label={decreaseLabel}>
            <Minus className="w-4 h-4" />
        </button>
        <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={value}
            aria-label={label}
            onChange={(e) => onChange(Number.parseFloat(e.target.value))}
            className="flex-1 min-w-0 h-2 rounded-lg appearance-none cursor-pointer bg-gray-700 accent-yellow-500"
        />
        <button type="button" onClick={onIncrease} className={STEP_BUTTON} title={increaseLabel} aria-label={increaseLabel}>
            <Plus className="w-4 h-4" />
        </button>
        <span className="shrink-0 min-w-[4rem] px-2 py-1 rounded-md lv-muted border lv-border text-sm text-center font-medium text-white tabular-nums">
            {display}
        </span>
    </div>
);
