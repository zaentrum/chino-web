import { useAuth } from 'react-oidc-context';
import { accountAvatar } from '../lib/accountAvatar';

interface AvatarProps {
  /** Pixel size. Defaults to 36 — matches the Header's icon hit target. */
  size?: number;
  /** Extra Tailwind classes for the outer element. */
  className?: string;
}

/**
 * The signed-in account's avatar: a square with its initials in the mono
 * face, dark on the account's own colour, as in chino's other apps
 * (lib/accountAvatar.ts). It shows no picture and asks nobody for one: the
 * sign-in's `picture` claim is left alone (3.C13).
 *
 * An image to a screen reader, named after the account, so nobody hears its
 * letters. Shared by the Header dropdown trigger + the ProfilePage identity
 * card so both surfaces look the same.
 */
export function Avatar({ size = 36, className = '' }: AvatarProps) {
  const { name, initials, colour } = accountAvatar(useAuth().user?.profile);
  const dim = { width: `${size}px`, height: `${size}px` };
  const fontSize = `${Math.max(11, Math.round(size * 0.42))}px`;

  return (
    <div
      style={{ ...dim, fontSize, backgroundColor: colour }}
      className={`text-chino-bg font-mono font-semibold flex items-center justify-center select-none ${className}`}
      role="img"
      aria-label={name || 'Account'}
      title={name || 'Account'}
    >
      {initials}
    </div>
  );
}
