/** Public types of the package updates part of the hub module. Names follow GLOSSARY.md. */

/** One package with a newer version available. */
export interface PackageUpdate {
  name: string;
  /** The installed version; null when the package manager does not say. */
  currentVersion: string | null;
  newVersion: string;
  /** Flagged as a security update. Always false when `securityKnown` is false. */
  security: boolean;
}

/** A system's pending package updates, from the agent's last check. */
export interface PackageUpdates {
  /** The package manager, such as `apt`. */
  manager: string | null;
  /** When the agent last checked, in ms since the epoch. */
  checkedAt: number | null;
  /** The package manager marks security updates, so `security` means something. */
  securityKnown: boolean;
  packages: readonly PackageUpdate[];
}
