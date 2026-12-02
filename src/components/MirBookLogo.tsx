interface MirBookLogoProps {
  size?: 'sm' | 'md' | 'lg';
}

export function MirBookLogo({ size = 'md' }: MirBookLogoProps) {
  const dimensions =
    size === 'sm' ? 'w-7 h-7' : size === 'lg' ? 'w-10 h-10' : 'w-8 h-8';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className={`${dimensions} shrink-0`}
    >
      <rect width="512" height="512" rx="112" fill="#0F172A" />
      <path
        d="M128 368V144H182L256 254L330 144H384V368H332V232L269 324H243L180 232V368H128Z"
        fill="#FFFFFF"
      />
      <path d="M256 254L286 210L256 164L226 210L256 254Z" fill="#4F46E5" />
    </svg>
  );
}
