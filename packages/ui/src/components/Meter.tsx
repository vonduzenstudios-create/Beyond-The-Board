interface MeterProps {
  readonly label: string;
  readonly value: number;
}

/** A 0–100 indicator with an accessible value, used for GM traits. */
export function Meter({ label, value }: MeterProps) {
  const band =
    value >= 80
      ? 'Very high'
      : value >= 60
        ? 'High'
        : value >= 40
          ? 'Moderate'
          : value >= 20
            ? 'Low'
            : 'Very low';
  return (
    <div class="meter">
      <span class="meter__label">{label}</span>
      <div
        class="meter__track"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={value}
        aria-valuetext={band}
      >
        <div class="meter__fill" style={{ width: `${value}%` }} />
      </div>
      <span class="meter__band">{band}</span>
    </div>
  );
}
