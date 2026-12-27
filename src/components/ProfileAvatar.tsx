import { AVATAR_PRESETS } from '@/types'
import { cn, initialsOf } from '@/lib/format'

export function avatarSrc(image?: string, preset?: string): string | undefined {
  if (image) return image
  if (!preset) return undefined
  return AVATAR_PRESETS.find((item) => item.id === preset)?.src
}

export function ProfileAvatar({
  name,
  color,
  image,
  preset,
  size = 40,
  className,
}: {
  name: string
  color: string
  image?: string
  preset?: string
  size?: number
  className?: string
}) {
  const src = avatarSrc(image, preset)
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 select-none items-center justify-center overflow-hidden rounded-full font-bold leading-none text-plate',
        className,
      )}
      style={{ width: size, height: size, background: color, fontSize: Math.max(11, Math.round(size * 0.36)) }}
    >
      {src ? (
        <img src={src} alt="" width={size} height={size} className="h-full w-full object-cover" draggable={false} />
      ) : (
        initialsOf(name)
      )}
    </span>
  )
}
