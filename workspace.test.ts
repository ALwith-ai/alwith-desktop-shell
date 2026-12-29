import { afterAll, beforeAll, expect, mock, test } from "bun:test"

import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

let visibleRegions: readonly string[] = []

const canvasOptions: Array<{ insetTop?: number }> = []
const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator")

beforeAll(() => {
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: { language: "en", platform: "Win32" }
  })
})

afterAll(() => {
  if (navigatorDescriptor) Object.defineProperty(globalThis, "navigator", navigatorDescriptor)
  else Reflect.deleteProperty(globalThis, "navigator")
})

// Assert the shell-to-Atlas contract without starting a native window or a layout engine.
void mock.module("@nyssance/atlas/react", () => ({
  useAtlas(options: { insetTop?: number }) {
    canvasOptions.push(options)
    return { ref: () => {}, atlas: null, state: { activeRegion: null, visibleRegions, moving: false } }
  }
}))

const { DesktopTitleBarContext, DesktopWorkspace, dividerPull, swapPaneOrder, useDesktopCanvas } =
  await import("./workspace.js")

test.each([
  { external: false, expected: 32 },
  { external: true, expected: 0 }
])("the canvas reserves top space only for its own titlebar: external=$external", ({ external, expected }) => {
  canvasOptions.length = 0
  // The context carries a portal destination; this leading-screen render never portals into it.
  const target = external ? ({} as HTMLElement) : null
  const html = renderToStaticMarkup(
    createElement(
      DesktopTitleBarContext.Provider,
      { value: target },
      createElement(DesktopWorkspace, {
        navigation: null,
        leading: createElement("main", null, "Extensions"),
        panes: [{ id: "chat", title: "Chat", children: null }],
        screen: "leading",
        statusBar: null,
        trackpad: false
      })
    )
  )
  expect(canvasOptions).toHaveLength(1)
  expect(canvasOptions[0]?.insetTop).toBe(expected)
  expect(html).toContain("Extensions")
})

test.each([{ regions: ["chat", "preview"] }, { regions: ["preview", "chat"] }, { regions: ["browser"] }])(
  "pane visibility preserves Atlas page order: $regions",
  ({ regions }) => {
    visibleRegions = regions
    function Probe() {
      const canvas = useDesktopCanvas()
      expect(canvas?.visibleRegions).toBe(regions)
      return createElement("output", null, canvas?.visibleRegions.join(","))
    }
    try {
      const html = renderToStaticMarkup(
        createElement(DesktopWorkspace, {
          navigation: null,
          leading: createElement(Probe),
          panes: [{ id: "chat", title: "Chat", children: null }],
          screen: "leading",
          statusBar: null,
          trackpad: false
        })
      )
      expect(html).toContain(regions.join(","))
    } finally {
      visibleRegions = []
    }
  }
)

test("a divider stops at its pane's bounds and parts the panes only once pulled well past the minimum", () => {
  const bounds = { min: 320, max: 900 }
  expect(dividerPull(500.4, bounds)).toEqual({ width: 500, progress: 0, parts: false })
  expect(dividerPull(1200, bounds)).toEqual({ width: 900, progress: 0, parts: false })
  // The first pixels past the minimum show nothing, so a pane resting at its minimum is not a warning.
  expect(dividerPull(314, bounds)).toEqual({ width: 320, progress: 0, parts: false })
  expect(dividerPull(266, bounds)).toEqual({ width: 320, progress: 0.5, parts: false })
  expect(dividerPull(220, bounds)).toEqual({ width: 320, progress: 1, parts: true })
  expect(dividerPull(-40, bounds)).toEqual({ width: 320, progress: 1, parts: true })
})

test("a split carries a labelled, focusable separator", () => {
  const html = renderToStaticMarkup(
    createElement(DesktopWorkspace, {
      navigation: null,
      panes: [
        { id: "chat", title: "Chat", children: null },
        { id: "preview", title: "Preview", children: null, resizable: true }
      ],
      statusBar: null,
      trackpad: false
    })
  )
  expect(html).toContain('role="separator"')
  expect(html).toContain('aria-label="Resize split, double-click to even it out"')
  expect(html).toContain('tabindex="0"')
})

test("two movable panes trade places; a fixed or hidden pane does not", () => {
  const panes = [
    { id: "chat", movable: true },
    { id: "browser" },
    { id: "preview", movable: true },
    { id: "files", movable: true },
    { id: "device", movable: true, hidden: true }
  ]
  expect(swapPaneOrder(panes, "chat", "files")).toEqual(["files", "preview", "chat", "device"])
  expect(swapPaneOrder(panes, "chat", "browser")).toBeNull()
  expect(swapPaneOrder(panes, "chat", "device")).toBeNull()
  expect(swapPaneOrder(panes, "chat", "leading")).toBeNull()
  expect(swapPaneOrder(panes, "chat", "chat")).toBeNull()
})

test("the overview offers a swap only between movable panes", () => {
  canvasOptions.length = 0
  renderToStaticMarkup(
    createElement(DesktopWorkspace, {
      navigation: null,
      panes: [
        { id: "chat", title: "Chat", children: null, movable: true },
        { id: "preview", title: "Preview", children: null, movable: true },
        { id: "browser", title: "Browser", children: null }
      ],
      statusBar: null,
      trackpad: false
    })
  )
  const { drop } = (
    canvasOptions[0] as {
      overview: { drop: { zones: (from: string, to: string) => readonly string[]; label: () => string } }
    }
  ).overview
  expect(drop.zones("chat", "preview")).toEqual(["swap"])
  expect(drop.zones("chat", "browser")).toEqual([])
  expect(drop.zones("chat", "navigation")).toEqual([])
  expect(drop.label()).toBe("Swap places")
})
