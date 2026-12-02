interface MirBookLogoProps {
  size?: 'sm' | 'md' | 'lg' | 'xl';
}

export function MirBookLogo({ size = 'md' }: MirBookLogoProps) {
  const dimensions =
    size === 'sm'
      ? 'w-8 h-8'
      : size === 'xl'
        ? 'w-12 h-12'
        : size === 'lg'
          ? 'w-10 h-10'
          : 'w-9 h-9';

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 512 512"
      fill="none"
      aria-hidden="true"
      className={`${dimensions} shrink-0`}
    >
      <circle cx="256" cy="256" r="244" fill="#1877F2" />
      <path
        d="M132 372V148H188L256 260L324 148H380V372H326V236L268 328H244L186 236V372H132Z"
        fill="#FFFFFF"
      />
    </svg>
  );
}
