import { BadgeCheck } from 'lucide-react';

interface MemberBadgesProps {
  isActive?: boolean;
  emailVerified?: boolean;
  size?: 'sm' | 'md';
  showLabels?: boolean;
}

export function MemberBadges({
  isActive = false,
  emailVerified = false,
  size = 'sm',
  showLabels = false,
}: MemberBadgesProps) {
  if (!isActive && !emailVerified) return null;

  const dotSize = size === 'md' ? 'w-2.5 h-2.5' : 'w-2 h-2';
  const iconSize = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';

  return (
    <span className="inline-flex items-center gap-1.5 shrink-0">
      {isActive && (
        <span
          title="Active"
          aria-label="Active"
          className="inline-flex items-center gap-1 text-[#31A24C]"
        >
          <span
            aria-hidden="true"
            className={`${dotSize} rounded-full bg-[#31A24C] ring-2 ring-[#31A24C]/20 inline-block shrink-0`}
          />
          {showLabels && <span className="text-xs font-medium">Active</span>}
        </span>
      )}
      {emailVerified && (
        <span
          title="Verified Email"
          aria-label="Verified Email"
          className="inline-flex items-center gap-1 text-[#1877F2]"
        >
          <BadgeCheck className={iconSize} />
          {showLabels && <span className="text-xs font-medium">Verified</span>}
        </span>
      )}
    </span>
  );
}

interface MemberAvatarProps {
  name: string;
  photoURL?: string;
  isActive?: boolean;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
}

const AVATAR_SIZE_CLASS: Record<NonNullable<MemberAvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-9 h-9 text-xs',
  lg: 'w-10 h-10 text-sm',
  xl: 'w-11 h-11 text-sm',
};

const AVATAR_DOT_CLASS: Record<NonNullable<MemberAvatarProps['size']>, string> = {
  xs: 'w-2.5 h-2.5 border-[1.5px]',
  sm: 'w-2.5 h-2.5 border-2',
  md: 'w-3 h-3 border-2',
  lg: 'w-3 h-3 border-2',
  xl: 'w-3.5 h-3.5 border-2',
};

export function MemberAvatar({
  name,
  photoURL,
  isActive = false,
  size = 'lg',
}: MemberAvatarProps) {
  const initial = (name || 'M').trim().charAt(0).toUpperCase() || 'M';

  return (
    <span className="relative inline-flex shrink-0">
      {photoURL ? (
        <img
          src={photoURL}
          alt={name}
          referrerPolicy="no-referrer"
          className={`${AVATAR_SIZE_CLASS[size]} rounded-full object-cover border border-[#E4E6EB]`}
        />
      ) : (
        <span
          className={`${AVATAR_SIZE_CLASS[size]} rounded-full bg-[#1877F2] text-white flex items-center justify-center font-bold`}
        >
          {initial}
        </span>
      )}
      {isActive && (
        <span
          title="Active"
          aria-label="Active"
          className={`absolute bottom-0 right-0 ${AVATAR_DOT_CLASS[size]} rounded-full bg-[#31A24C] border-white shadow-xs`}
        />
      )}
    </span>
  );
}
