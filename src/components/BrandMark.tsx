import React from 'react';
import { Globe, Lock, ShieldCheck } from 'lucide-react';
import type { LogoStyle } from '../types/vpn';

interface BrandMarkProps {
  style: LogoStyle;
  accentColor: string;
  size?: 'sm' | 'md' | 'lg';
}

export const BrandMark: React.FC<BrandMarkProps> = ({ style, accentColor, size = 'md' }) => {
  const boxClass =
    size === 'sm' ? 'w-8 h-8 rounded-lg' : size === 'lg' ? 'w-12 h-12 rounded-2xl' : 'w-9 h-9 rounded-xl';
  const iconClass = size === 'sm' ? 'w-4 h-4' : size === 'lg' ? 'w-6 h-6' : 'w-5 h-5';

  return (
    <div
      className={`${boxClass} flex items-center justify-center text-white shrink-0 shadow-sm`}
      style={{ backgroundColor: accentColor }}
    >
      {style === 'lock' ? (
        <Lock className={iconClass} />
      ) : style === 'globe' ? (
        <Globe className={iconClass} />
      ) : (
        <ShieldCheck className={iconClass} />
      )}
    </div>
  );
};
