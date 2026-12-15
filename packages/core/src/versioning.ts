/**
 * Upgrades versioned data one step at a time. migrations[n] turns version n into version n + 1.
 * Every persisted format (saves, content) carries a schemaVersion and is migrated before it is
 * validated against the current schema.
 */
export type Migration = (data: Record<string, unknown>) => Record<string, unknown>;

export function migrateToVersion(
  data: unknown,
  targetVersion: number,
  migrations: Readonly<Record<number, Migration>>,
): unknown {
  if (typeof data !== 'object' || data === null) return data;
  let current = data as Record<string, unknown>;
  let version = current['schemaVersion'];
  if (typeof version !== 'number') return data;
  while (version < targetVersion) {
    const step = migrations[version];
    if (!step) throw new Error(`No migration from schema version ${version}`);
    current = step(current);
    version += 1;
    current = { ...current, schemaVersion: version };
  }
  return current;
}
