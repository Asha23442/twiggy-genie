import { useState } from 'react';
import { UtensilsCrossed } from 'lucide-react';

interface FoodImageProps {
  src: string | null | undefined;
  alt: string;
  label?: string;
  className?: string;
  accent?: 'orange' | 'violet' | 'blue' | 'emerald';
}

const ACCENT_STYLES: Record<NonNullable<FoodImageProps['accent']>, string> = {
  orange: 'from-orange-50 via-amber-50 to-slate-50 text-orange-600',
  violet: 'from-violet-50 via-indigo-50 to-slate-50 text-violet-600',
  blue: 'from-blue-50 via-sky-50 to-slate-50 text-blue-600',
  emerald: 'from-emerald-50 via-teal-50 to-slate-50 text-emerald-700',
};

export function FoodImage({
  src,
  alt,
  label,
  className = 'w-full h-full object-cover',
  accent = 'orange',
}: FoodImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-gradient-to-br p-3 text-center ${ACCENT_STYLES[accent]} ${className}`}
        role="img"
        aria-label={alt}
      >
        <UtensilsCrossed className="w-6 h-6 opacity-75 mb-1.5" />
        {label && (
          <span className="text-[11px] font-medium text-slate-700 line-clamp-2 max-w-[160px]">
            {label}
          </span>
        )}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}
