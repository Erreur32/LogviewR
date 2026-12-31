/**
 * Service of the footer (System, Apache...). When several machines have it, a click opens the list
 * of these machines; otherwise it opens the logs at once.
 */
import React, { useEffect, useRef, useState } from 'react';
import { Check, ChevronUp } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { Machine } from '../../stores/machinesStore';

interface ServiceButtonProps {
  name: string;
  icon: string;
  isActive: boolean;
  /** Machines that have this service */
  machines: Machine[];
  currentMachineId?: string;
  /** Without a machine: the log viewer picks one that has the service */
  onOpen: (machineId?: string) => void;
}

export const ServiceButton: React.FC<ServiceButtonProps> = ({ name, icon, isActive, machines, currentMachineId, onOpen }) => {
  const { t } = useTranslation();
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const hasChoice = machines.length > 1;

  useEffect(() => {
    if (!isMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setIsMenuOpen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsMenuOpen(false); };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isMenuOpen]);

  return (
    <div ref={containerRef} className="relative">
      <button
        onClick={() => (hasChoice ? setIsMenuOpen(!isMenuOpen) : onOpen())}
        aria-expanded={hasChoice ? isMenuOpen : undefined}
        className={`flex items-center gap-2 px-4 py-2 rounded-lg border transition-all duration-150 active:brightness-90 ${
          isActive
            ? 'bg-blue-500/15 border-blue-500/40 text-blue-400'
            : 'bg-transparent border-transparent text-theme-secondary hover:bg-theme-tertiary hover:text-theme-primary'
        }`}
        title={t(hasChoice ? 'footer.chooseMachine' : 'footer.viewPluginLogs', { name })}
      >
        <img src={icon} alt={name} className="w-5 h-5 object-contain flex-shrink-0" />
        <span className="hidden sm:inline text-sm font-medium whitespace-nowrap">{name}</span>
        {hasChoice && <ChevronUp size={12} className={`flex-shrink-0 transition-transform ${isMenuOpen ? 'rotate-180' : ''}`} aria-hidden />}
      </button>
      {hasChoice && isMenuOpen && (
        <div className="absolute bottom-full right-0 mb-2 min-w-[180px] max-h-[60vh] overflow-y-auto py-1 bg-theme-secondary border border-theme-border rounded-lg shadow-xl">
          {machines.map((machine) => {
            const isCurrent = isActive && machine.id === currentMachineId;
            return (
              <button
                key={machine.id}
                onClick={() => { setIsMenuOpen(false); onOpen(machine.id); }}
                aria-current={isCurrent || undefined}
                className={`w-full flex items-center gap-3 px-4 py-2 text-left text-sm whitespace-nowrap hover:bg-theme-tertiary ${isCurrent ? 'text-blue-400' : 'text-theme-primary'}`}
              >
                <span className="flex-1">{machine.name}</span>
                {isCurrent && <Check size={14} className="flex-shrink-0" aria-hidden />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
