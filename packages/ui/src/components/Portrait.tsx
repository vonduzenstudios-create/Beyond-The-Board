import type { GameMasterProfile } from '@btb/content';

/** Show Aldric's portrait, with a palette monogram for other GMs. */
export function Portrait({
  profile,
  size = 64,
}: {
  readonly profile: GameMasterProfile;
  readonly size?: number;
}) {
  if (profile.id === 'aldric')
    return (
      <div
        role="img"
        aria-label="Aldric the Lawgiver"
        class="portrait portrait--aldric"
        style={{ width: `${size}px`, height: `${size}px` }}
      />
    );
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
