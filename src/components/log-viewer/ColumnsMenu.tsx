/**
 * "Columns" button of the log table toolbar: show or hide each column.
 * Empty columns are hidden by default; a manual choice is kept per plugin and log type.
 */

import React, { useEffect, useRef, useState } from 'react';
import { Columns3, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ColumnOverrides } from './logColumns.js';

interface ColumnsMenuProps {
    columns: string[];
    visible: Set<string>;
    empty: Set<string>;
    overrides: ColumnOverrides;
    onChange: (next: ColumnOverrides) => void;
    labelOf: (column: string) => string;
}

export const ColumnsMenu: React.FC<ColumnsMenuProps> = ({ columns, visible, empty, overrides, onChange, labelOf }) => {
    const { t } = useTranslation();
    const [open, setOpen] = useState(false);
    const rootRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (!open) return;
        const onDown = (e: MouseEvent) => {
            if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
        };
        const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
        document.addEventListener('mousedown', onDown);
        document.addEventListener('keydown', onKey);
        return () => {
            document.removeEventListener('mousedown', onDown);
            document.removeEventListener('keydown', onKey);
        };
    }, [open]);

    const toggle = (col: string) => {
        const next = { ...overrides };
        const wanted = !visible.has(col);
        // Back to the default state: drop the override instead of storing it
        if (wanted === !empty.has(col)) delete next[col];
        else next[col] = wanted;
        onChange(next);
    };

    return (
        <div ref={rootRef} className="relative">
            <button
                type="button"
                aria-expanded={open}
                aria-haspopup="true"
                onClick={() => setOpen((v) => !v)}
                className="h-7 px-2.5 rounded-md border border-gray-700 bg-[#0d1117] text-xs font-medium text-gray-300 hover:bg-[#161b22] hover:text-gray-100 flex items-center gap-1.5 whitespace-nowrap"
            >
                <Columns3 size={14} />
                {t('logViewer.table.columnsButton', { visible: visible.size, total: columns.length })}
            </button>
            {open && (
                <div className="absolute right-0 top-full mt-1 z-30 w-64 rounded-lg border border-gray-700 bg-[#161b22] shadow-xl py-1">
                    <div className="max-h-80 overflow-y-auto">
                        {columns.map((col) => (
                            <label key={col} className="flex items-center gap-2 px-3 py-1.5 text-xs text-gray-200 hover:bg-[#21262d] cursor-pointer">
                                <input
                                    type="checkbox"
                                    checked={visible.has(col)}
                                    onChange={() => toggle(col)}
                                    className="accent-cyan-500"
                                />
                                <span className="flex-1 truncate">{labelOf(col)}</span>
                                {empty.has(col) && <span className="text-[10px] text-gray-500">{t('logViewer.table.emptyColumn')}</span>}
                            </label>
                        ))}
                    </div>
                    {Object.keys(overrides).length > 0 && (
                        <button
                            type="button"
                            onClick={() => onChange({})}
                            className="w-full mt-1 border-t border-gray-700 px-3 py-2 text-left text-xs text-cyan-400 hover:bg-[#21262d] flex items-center gap-1.5"
                        >
                            <RotateCcw size={12} />
                            {t('logViewer.table.columnsReset')}
                        </button>
                    )}
                </div>
            )}
        </div>
    );
};
