'use client';

import { Switch as SwitchPrimitive } from '@base-ui/react/switch';
import { cn } from 'cn';

interface SwitchProps extends Omit<SwitchPrimitive.Root.Props, 'className'> {
  size?: 'default' | 'sm';
  className?: string;
}

/**
 * Kontrol sakelar interaktif (tactile switch) berbasis Base UI.
 */
export function Switch({ size = 'default', className, ...props }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(
        'inline-flex shrink-0 cursor-pointer items-center rounded-full border border-zinc-300/80 bg-zinc-200 p-0.5 transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 data-checked:border-[#18181B] data-checked:bg-[#18181B] data-disabled:cursor-not-allowed data-disabled:opacity-50',
        size === 'sm' ? 'h-5 w-9' : 'h-6 w-10',
        className
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(
          'pointer-events-none block translate-x-0 rounded-full bg-white shadow-sm ring-1 ring-black/5 transition-transform duration-150 data-checked:translate-x-4',
          size === 'sm' ? 'h-4 w-4' : 'h-5 w-5'
        )}
      />
    </SwitchPrimitive.Root>
  );
}

interface SettingToggleRowProps {
  label: string;
  description?: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  checkedLabel: string;
  uncheckedLabel: string;
  disabled?: boolean;
  className?: string;
}

/**
 * Baris pengaturan interaktif satu klik dengan keterangan status dan Switch.
 */
export function SettingToggleRow({
  label,
  description,
  checked,
  onCheckedChange,
  checkedLabel,
  uncheckedLabel,
  disabled = false,
  className,
}: SettingToggleRowProps) {
  const activeVisual = checked && !disabled;

  return (
    <label
      className={cn(
        'flex items-center justify-between gap-3 rounded-xl border border-zinc-200/90 bg-white px-3.5 py-3 transition-colors select-none',
        disabled
          ? 'cursor-not-allowed bg-zinc-50/70 opacity-60'
          : 'cursor-pointer hover:border-zinc-300 hover:bg-zinc-50/70',
        className
      )}
    >
      <div className="min-w-0">
        <p className="text-xs font-medium text-zinc-900">{label}</p>
        {description && (
          <p className="mt-0.5 text-[11px] leading-snug text-zinc-500">
            {description}
          </p>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2.5">
        <span
          className={cn(
            'text-[11px] font-medium whitespace-nowrap tabular-nums',
            activeVisual ? 'text-zinc-900' : 'text-zinc-400'
          )}
        >
          {checked ? checkedLabel : uncheckedLabel}
        </span>
        <Switch
          checked={checked}
          disabled={disabled}
          onCheckedChange={(nextChecked) => onCheckedChange(nextChecked)}
        />
      </div>
    </label>
  );
}
