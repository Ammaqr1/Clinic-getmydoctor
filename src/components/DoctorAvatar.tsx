import {
  getDoctorImage,
  getDoctorInitials,
  getInitialsAvatarStyle,
  isInitialsAvatarKey,
} from '../lib/assets';

interface DoctorAvatarProps {
  name: string;
  photoKey?: string;
  photoUrl?: string;
  className?: string;
  textClassName?: string;
}

export function DoctorAvatar({
  name,
  photoKey,
  photoUrl,
  className = 'w-14 h-14 rounded-xl',
  textClassName = 'text-base',
}: DoctorAvatarProps) {
  const hasCustomUrl = Boolean(
    photoUrl && (photoUrl.startsWith('data:image/') || /^https?:\/\//i.test(photoUrl))
  );

  if (!hasCustomUrl && isInitialsAvatarKey(photoKey)) {
    const style = getInitialsAvatarStyle(photoKey);
    return (
      <div
        aria-label={name}
        className={`${className} ${style.bgClass} ${style.textClass} flex items-center justify-center font-display font-bold select-none shrink-0 ${textClassName}`}
      >
        {getDoctorInitials(name)}
      </div>
    );
  }

  return (
    <img
      src={getDoctorImage(photoKey, photoUrl)}
      alt={name}
      referrerPolicy="no-referrer"
      className={`${className} object-cover bg-muted shrink-0`}
    />
  );
}
