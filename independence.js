// Independence gate of a generated application: nothing may depend on a maintainer's workspace or
// on private sources. npm packages and Cargo crates come from their registries by version.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"

const SKIPPED = ["node_modules", "target", "dist", ".git", "binaries", "resources", "gen", "icons"]
const SCANNED = /\.(json|toml|lock|ts|tsx|rs|sh|yml|yaml|env.*)$/
const FORBIDDEN = [/\/Projects\/ALwith\b/, /\.\.\/alwith-/]
// A dependency specifier only means something in a manifest or lockfile; source code may name events such as "workspace:change".
const FORBIDDEN_SPECIFIER = /"(file|link|workspace):/
const MANIFEST = /\.(json|toml|lock)$/
const CARET = /^\^\d+\.\d+\.\d+$/

function walk(directory, files) {
  // Directory order differs between file systems; the report does not.
  for (const entry of readdirSync(directory).sort()) {
    if (SKIPPED.includes(entry)) continue
    const path = join(directory, entry)
    if (statSync(path).isDirectory()) walk(path, files)
    else if (SCANNED.test(entry) || entry.startsWith(".env")) files.push(path)
  }
  return files
}

function cargoFailures(manifest, cargoPatches) {
  const failures = []
  const visit = (node, path) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return
    if (typeof node.git === "string") failures.push(`Cargo ${path.join(".")} uses a git dependency`)
    // `[[bin]] path` names the application's own file, and arrays are not descended into.
    if (typeof node.path === "string") {
      const allowed =
        path.length === 3 && path[0] === "patch" && path[1] === "crates-io" && cargoPatches[path[2]] === node.path
      if (!allowed) failures.push(`Cargo ${path.join(".")} uses an unauthorized path dependency`)
    }
    for (const [key, value] of Object.entries(node)) visit(value, [...path, key])
  }
  visit(manifest, [])
  for (const [registry, entries] of Object.entries(manifest.patch ?? {})) {
    for (const name of Object.keys(entries)) {
      if (registry !== "crates-io" || !(name in cargoPatches))
        failures.push(`Cargo patch ${registry}.${name} is not an authorized patch`)
    }
  }
  return failures
}

export function checkIndependence(root, options = {}) {
  const cargoPatches = options.cargoPatches ?? {}
  const caretPackages = options.caretPackages ?? []
  const failures = []
  const files = walk(root, [])
  for (const file of files) {
    const text = readFileSync(file, "utf8")
    for (const pattern of MANIFEST.test(file) ? [...FORBIDDEN, FORBIDDEN_SPECIFIER] : FORBIDDEN) {
      const match = pattern.exec(text)
      if (match) failures.push(`${file}: forbidden reference ${JSON.stringify(match[0])}`)
    }
  }
  failures.push(
    ...cargoFailures(Bun.TOML.parse(readFileSync(join(root, "src-tauri/Cargo.toml"), "utf8")), cargoPatches)
  )
  const lock = join(root, "src-tauri/Cargo.lock")
  if (existsSync(lock)) {
    for (const match of readFileSync(lock, "utf8").matchAll(/source = "([^"]+)"/g)) {
      if (!match[1].startsWith("registry+")) failures.push(`Cargo.lock non-registry source: ${match[1]}`)
    }
  }
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"))
  for (const section of ["dependencies", "devDependencies", "optionalDependencies"]) {
    for (const [name, version] of Object.entries(manifest[section] ?? {})) {
      if ((name.startsWith("@alwith/") || caretPackages.includes(name)) && !CARET.test(version))
        failures.push(`${name} must be a three-part caret range (^major.minor.patch), got ${version}`)
    }
  }
  return { files: files.length, failures }
}

/** Run the gate for a project script: print the result and exit non-zero on any failure. */
export function runIndependenceCheck(root, options) {
  const { files, failures } = checkIndependence(root, options)
  if (failures.length > 0) {
    console.error(`independence check FAILED:\n${failures.map((failure) => `  - ${failure}`).join("\n")}`)
    process.exit(1)
  }
  console.log(`independence check passed (${files} files scanned)`)
}
