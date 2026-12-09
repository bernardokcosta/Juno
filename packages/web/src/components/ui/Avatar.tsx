export function Avatar({
  src,
  name,
  username,
  color,
  size = 32,
  className = '',
}: {
  src?: string | null;
  name?: string;
  username?: string;
  user?: unknown;
  userId?: string;
  color?: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | number;
  className?: string;
}) {
  const label = name ?? username ?? '?';
  const initial = (label.trim()[0] ?? '?').toUpperCase();
  const px = typeof size === 'number' ? size : size === 'xs' ? 24 : size === 'sm' ? 32 : size === 'lg' ? 48 : 40;
  const style = { width: `${px}px`, height: `${px}px`, fontSize: `${Math.max(10, Math.round(px * 0.42))}px` };
  if (src) {
    return (
      <img
        src={src}
        alt={label}
        style={style}
        className={`rounded-full object-cover shrink-0 ${className}`}
      />
    );
  }
  return (
    <span
      style={{ ...style, backgroundColor: color || '#7c6cf6' }}
      className={`rounded-full inline-flex items-center justify-center font-bold text-white shrink-0 ${className}`}
      aria-hidden="true"
    >
      {initial}
    </span>
  );
}
