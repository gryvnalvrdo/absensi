import { Loader2 } from 'lucide-react';

export function LoadingSpinner({
  label = 'Memuat...',
  className = '',
}: {
  label?: string;
  className?: string;
}) {
  return (
    <div
      className={`flex items-center justify-center gap-2 text-sm text-slate-600 ${className}`}
    >
      <Loader2 className="h-4 w-4 animate-spin text-indigo-600" />
      <span>{label}</span>
    </div>
  );
}
