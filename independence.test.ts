import { expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { checkIndependence } from "./independence.js"

async function project(files: Record<string, string>) {
  const root = await mkdtemp(join(tmpdir(), "independence-"))
  const all = {
    "package.json": JSON.stringify({ dependencies: { "@alwith/api": "^0.6.0" } }),
    "src-tauri/Cargo.toml":
      '[package]\nname = "app"\n\n[[bin]]\nname = "app"\npath = "src/main.rs"\n\n[dependencies]\ntauri = "3"\n',
    ...files
  }
  for (const [path, content] of Object.entries(all)) {
    await mkdir(join(root, path, ".."), { recursive: true })
    await writeFile(join(root, path), content)
  }
  return root
}

test("a registry-only project passes, and source code may name events that look like specifiers", async () => {
  const root = await project({ "src/events.ts": 'listen("workspace:change", handler)\n' })
  try {
    expect(checkIndependence(root)).toEqual({ files: 3, failures: [] })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("workspace references, local specifiers, loose ranges and unregistered crates fail", async () => {
  const root = await project({
    "package.json": JSON.stringify({
      dependencies: { "@alwith/api": "workspace:*", "@alwith/runtime": "0.6", cef: "latest" }
    }),
    "src-tauri/Cargo.toml":
      '[dependencies]\nlocal = { path = "../local" }\nforked = { git = "https://example.com/forked" }\n\n[patch.crates-io]\ncef = { path = "../vendor/cef" }\nserde = { path = "../serde" }\n',
    "src-tauri/Cargo.lock": '[[package]]\nname = "forked"\nsource = "git+https://example.com/forked#abc"\n',
    "scripts/dev.sh": "cd ../alwith-modules\n"
  })
  try {
    const { failures } = checkIndependence(root, { cargoPatches: { cef: "../vendor/cef" }, caretPackages: ["cef"] })
    expect(failures.map((failure) => failure.replace(root, ""))).toEqual([
      '/package.json: forbidden reference "\\"workspace:"',
      '/scripts/dev.sh: forbidden reference "../alwith-"',
      "Cargo dependencies.local uses an unauthorized path dependency",
      "Cargo dependencies.forked uses a git dependency",
      "Cargo patch.crates-io.serde uses an unauthorized path dependency",
      "Cargo patch crates-io.serde is not an authorized patch",
      "Cargo.lock non-registry source: git+https://example.com/forked#abc",
      "@alwith/api must be a three-part caret range (^major.minor.patch), got workspace:*",
      "@alwith/runtime must be a three-part caret range (^major.minor.patch), got 0.6",
      "cef must be a three-part caret range (^major.minor.patch), got latest"
    ])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
