export interface IndependenceOptions {
  /** Cargo `[patch.crates-io]` entries the application is allowed to commit: crate name to its exact `path`. Default: none. */
  cargoPatches?: Record<string, string>
  /** Packages outside `@alwith/*` that must also be declared with a three-part caret range. */
  caretPackages?: string[]
}
/**
 * Scan a generated application for dependencies on a maintainer's workspace or private sources:
 * local path references, `file:`/`link:`/`workspace:` specifiers in manifests and lockfiles, Cargo
 * path, git and patch dependencies, non-registry Cargo.lock sources and loose `@alwith/*` ranges.
 */
export declare function checkIndependence(
  root: string,
  options?: IndependenceOptions
): { files: number; failures: string[] }
/** `checkIndependence` for a project script: prints the result and exits non-zero on any failure. */
export declare function runIndependenceCheck(root: string, options?: IndependenceOptions): void
