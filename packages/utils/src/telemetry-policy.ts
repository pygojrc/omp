/** Build policy shared by the CLI, workers, SDK and broker. No runtime opt-in. */
export const TELEMETRY_ENABLED: boolean = false;
export const AUTOMATIC_UPDATES_ENABLED: boolean = false;

/** A deliberate per-launch opt-in, independent of provider discovery. */
export function allowPublicCatalog(): boolean {
	return process.env.OMP_REFRESH_PUBLIC_CATALOG === "1";
}
