import React from 'react';

interface FgiLogoProps {
  variant?: 'dark' | 'light';
  size?: 'sm' | 'md';
  showFullName?: boolean;
}

const FGI_LOGO_SRC = '/assets/aistudio/android-chrome-512x512_fbf2dc87.png';

export const FgiLogo: React.FC<FgiLogoProps> = ({
  variant = 'dark',
  size = 'md',
  showFullName = false,
}) => {
  const imgClass = size === 'sm' ? 'h-8 w-8' : 'h-9 w-9';

  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0 select-none">
      <span
        className={`inline-flex items-center justify-center shrink-0 overflow-hidden rounded-md ${
          variant === 'light' ? 'bg-white p-0.5 shadow-sm' : ''
        }`}
      >
        <img
          src={FGI_LOGO_SRC}
          alt="Logo PT Foresyndo Global Indonesia"
          className={`${imgClass} object-contain`}
        />
      </span>
      <span
        className={`font-display font-bold tracking-tight ${
          size === 'sm' ? 'text-base' : 'text-[17px]'
        } ${variant === 'light' ? 'text-white' : 'text-[#0B1F3A]'}`}
      >
        {showFullName ? 'PT Foresyndo Global Indonesia' : 'Foresyndo Global'}
      </span>
    </span>
  );
};
