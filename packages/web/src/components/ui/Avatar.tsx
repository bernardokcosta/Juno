import { useEffect, useState } from 'react';
import { uploadUrl } from '../../utils/assetUrls';

interface AvatarUserLike {
  avatarColor?: string | null;
}

export function Avatar({
  src,
  name,
  username,
  user,
  color,
  size = 32,
  className = '',
}: {
  src?: string | null;
  name?: string;
  username?: string;
  user?: AvatarUserLike | unknown;
  userId?: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | number;
  className?: string;
}) {
  const [imgError, setImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [src]);

  const label = name ?? username ?? '?';
  const initial = (label.trim()[0] ?? '?').toUpperCase();
  const px = typeof size === 'number' ? size : size === 'xs' ? 24 : size === 'sm' ? 32 : size === 'lg' ? 48 : 40;
  const resolvedSrc = !imgError ? uploadUrl(src) : null;
  const userAvatarColor =
    typeof user === 'object' && user !== null && 'avatarColor' in user && typeof (user as AvatarUserLike).avatarColor === 'string'
      ? (user as AvatarUserLike).avatarColor
      : null;
  const bgColor = color || userAvatarColor || '#7c6cf6';

  return (
    <span
      data-avatar=""
      style={{ width: `${px}px`, height: `${px}px` }}
      className={`relative inline-flex shrink-0 items-center justify-center rounded-full overflow-hidden ${className}`}
    >
      {resolvedSrc ? (
        <img
          src={resolvedSrc}
          alt={label}
          loading="lazy"
          onError={() => setImgError(true)}
          className="w-full h-full rounded-full object-cover block"
        />
      ) : (
        <span
          style={{ backgroundColor: bgColor, fontSize: `${Math.max(10, Math.round(px * 0.42))}px` }}
          className="w-full h-full rounded-full inline-flex items-center justify-center font-bold text-white"
          aria-hidden="true"
        >
          {initial}
        </span>
      )}
    </span>
  );
}
