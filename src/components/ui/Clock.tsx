import { dateLocale } from '../../utils/dateLocale';
import React, { useEffect, useState } from 'react';

interface ClockProps {
    /**
     * Show date below time
     * @default true
     */
    showDate?: boolean;
    /**
     * Custom className for the container
     */
    className?: string;
    /**
     * Show LED indicator (theme accent color, soft glow animation)
     * @default true
     */
    showLed?: boolean;
}

/**
 * Clock component - Real-time clock with HH:MM:SS format
 * Updates every second
 */
export const Clock: React.FC<ClockProps> = ({
    showDate = true,
    className = '',
    showLed = true
}) => {
    const [currentTime, setCurrentTime] = useState(new Date());

    // Update time every second
    useEffect(() => {
        const updateTime = () => setCurrentTime(new Date());
        updateTime(); // Set initial time immediately
        
        const interval = setInterval(updateTime, 1000); // Update every second
        
        return () => clearInterval(interval);
    }, []);

    return (
        <div className={`flex items-center gap-1.5 bg-theme-secondary px-2.5 py-1.5 rounded-lg border border-theme ${className}`}>
            {showLed && (
                <div
                    className="w-1.5 h-1.5 rounded-full flex-shrink-0"
                    style={{
                        backgroundColor: 'var(--accent-primary)',
                        animation: 'clockLedGlow 2s ease-in-out infinite'
                    }}
                    aria-hidden
                />
            )}
            <div className="flex flex-col items-end">
                <div className="text-xs font-mono text-theme-primary font-semibold">
                    {currentTime.toLocaleTimeString(dateLocale(), { 
                        hour: '2-digit', 
                        minute: '2-digit',
                        second: '2-digit'
                    })}
                </div>
                {showDate && (
                    <div className="text-[10px] text-theme-secondary">
                        {currentTime.toLocaleDateString(dateLocale(), { 
                            weekday: 'short', 
                            day: '2-digit', 
                            month: 'short' 
                        })}
                    </div>
                )}
            </div>
        </div>
    );
};
