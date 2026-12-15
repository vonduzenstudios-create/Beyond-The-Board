import type { GameMasterProfile } from '@btb/content';

/** Placeholder portrait built from the GM's palette until painted portraits exist. */
export function Portrait({
  profile,
  size = 64,
}: {
  readonly profile: GameMasterProfile;
  readonly size?: number;
}) {
  const { primary, secondary, accent } = profile.presentation.figure.palette;
  return (
    <div
      class="portrait"
      role="img"
      aria-label={`${profile.name} portrait placeholder`}
      style={{
        width: `${size}px`,
        height: `${size}px`,
        background: `radial-gradient(circle at 35% 30%, ${accent}, ${primary} 55%, ${secondary})`,
        fontSize: `${size * 0.45}px`,
      }}
    >
      {profile.name.charAt(0)}
    </div>
  );
}
