import { BadgeCheck, UserCheck } from 'lucide-react';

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

  const iconSize = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';

  return (
    <span className="inline-flex items-center gap-1.5 shrink-0">
      {isActive && (
        <span
          title="Active Member"
          aria-label="Active Member"
          className="inline-flex items-center gap-1 text-emerald-700"
        >
          <UserCheck className={iconSize} />
          {showLabels && <span className="text-xs font-medium">Active</span>}
        </span>
      )}
      {emailVerified && (
        <span
          title="Verified Email"
          aria-label="Verified Email"
          className="inline-flex items-center gap-1 text-blue-600"
        >
          <BadgeCheck className={iconSize} />
          {showLabels && <span className="text-xs font-medium">Verified</span>}
        </span>
      )}
    </span>
  );
}
