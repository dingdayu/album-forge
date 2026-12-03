# UI / Interaction Design Direction

**Date:** 2026-12-02 · **Status:** implemented foundation + Phase 3 direction.
**Scope:** professional, desktop-first album production UI; light/dark/system
appearance; library and editor surfaces.

## 1. What the references agree on

| Source                                               | Pattern worth adopting                                                                                                                         |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| Adobe Lightroom / Capture One (professional editors) | Three-pane workspace: library/pages left, neutral canvas centre, properties right; persistent filmstrip; restrained chrome; keyboard-first     |
| Darkroom (Apple Design Award photo editor)           | The photograph is the only saturated object; near-black neutral canvas; thin icons; colour reserved for state meaning                          |
| OpenRAW Studio design brief                          | Calm, premium, beginner-friendly: **Import → AUTO → compare → export**; advanced controls collapse out of the first screen; avoid slider walls |
| IMG.LY Photo Book editor                             | Pages panel + canvas + template/layout panel; auto-fill; per-page print validation; spreads preview; PDF/X export                              |
| Shutterfly / Saal / AsukaBook                        | Page thumbnails, layout toolbar/templates, photo tray, drag-to-frame, auto-layout; novices start with a pre-designed structure                 |
| Carbon / Material / NN/g dark-mode guidance          | Semantic colour tokens, layered neutral surfaces (not pure black), WCAG contrast, visible focus, no colour-only status                         |
| Canva / modern AI editors                            | AI actions appear in context (selection/tool), before/after by default, non-destructive edit stacks                                            |

The consistent conclusion: **content first, chrome quiet, modes are a user
preference, and automation must be visible but reversible.**

## 2. AlbumForge design principles

1. **Photo/book first.** The page or photograph is the brightest/most saturated
   element. UI chrome uses neutral surfaces and one accent (warm amber).
2. **Dark for editing, light for administration.** Dark mode is the default for
   colour judgement and long sessions; light mode is a first-class preference
   for library/admin work. System mode follows the OS.
3. **Two levels of complexity.** Default screen shows Import / Smart Enhance /
   Templates / Export. Advanced adjustments live in collapsible sections or a
   right inspector; never a slider wall on first launch.
4. **Automation is contextual and reversible.** Smart Enhance appears where the
   user is already working; every automatic crop/look shows before/after and
   remains a recipe.
5. **Print confidence in the flow.** DPI, safe area, bleed and low-resolution
   warnings appear while editing, not only at export.
6. **Desktop-first, mobile view-only.** Mobile shows albums/pages and metadata;
   no ML or heavy editing.
7. **Utility colour is semantic.** Amber = action, green = ready/success, red =
   destructive/error. Never use colour alone for status; always pair with text.

## 3. Implemented shell (2026-12-02)

- **Appearance**: System / Light / Dark via Astryx theme tokens, persisted in a
  cookie + `localStorage`, SSR-initialized to avoid a flash. The theme switch is
  available in the slim context bar and in **Settings → Appearance**.
- **Context bar**: breadcrumb (`Studio / Photo Library`), appearance indicator,
  Settings and appearance toggle. Keeps global actions available without a
  second product-level nav.
- **Sidebar**: workspace/studio/system groups, collapse to icon rail, mobile
  drawer, live API readiness and version.
- **Content frame**: max-width 1320 px, generous rhythm, subtle dividers, page
  header with eyebrow/phase, action row.
- **Library**: upload/import workspace, filters, selection bar, responsive grid,
  metadata chips, lightbox. Batch actions are visibly deferred with a badge.
- **Dashboard**: operational status, workflow, working capabilities and next
  milestone; no dead links pretending to be features.
- **Settings**: runtime, AI gateway, appearance, feature gates, photo roots, API.
- **Accessibility**: semantic headings, Astryx focus management, labelled
  icon-only buttons via tooltips, text + colour status, `color-scheme` declared.

## 4. Phase 3 editor layout (next)

```
┌──────────────────────────────────────────────────────────────┐
│ Context bar: Album name · Save · Undo/Redo · Preview · Export │
├──────────────┬───────────────────────────────┬───────────────┤
│ Left rail    │ Canvas                        │ Inspector     │
│ - Assets     │ - page / spread               │ - Crop        │
│ - Pages      │ - safe area / bleed guides    │ - Look        │
│ - Templates  │ - selection handles           │ - Border      │
│              │                               │ - Caption     │
│              │                               │ - AI          │
├──────────────┴───────────────────────────────┴───────────────┤
│ Filmstrip: page thumbnails · validation status · zoom         │
└──────────────────────────────────────────────────────────────┘
```

- **Left rail** switches between Assets / Pages / Templates; do not stack all
  three at once. Page thumbnails show thumbnail, page number and validation dot.
- **Canvas** uses a neutral matte; selected frame shows crop/safe guides; zoom
  and fit controls stay visible.
- **Inspector** shows only the selected object's properties, grouped as
  Collapsible sections. AI suggestions appear as a section with Apply/Reject.
- **Bottom filmstrip** supports page reorder, add page, and print validation;
  first-class for long books.
- **Top command bar** contains Save, Undo/Redo, Compare, Preview, Export; add a
  single primary action, not a wall of buttons.
- **Smart Enhance** lives in the selection/batch context and in the inspector;
  batch results open a review sheet with before/after thumbnails.

## 5. Appearance system

- Tokens only: Astryx chocolate theme provides light/dark roles; no hardcoded
  hex values in app code.
- Dark surfaces use warm near-black (not pure black), elevated panels are
  lighter, shadows remain dark. Light surfaces use warm paper tones, not pure
  white, to reduce glare around photographs.
- The canvas matte will be neutral grey in both modes; the surrounding chrome
  changes with the mode. This avoids biasing colour judgement while keeping a
  comfortable light UI for library work.
- `color-scheme: light dark` at the root, plus the resolved mode on `<html>`, so
  native controls/scrollbars match.
- Print proofing must not rely on the UI mode; the server renderer and ICC
  profile are authoritative (ADR-17).

## 6. Micro-interaction rules

- Hover/focus states are visible but not louder than the image.
- Use `SegmentedControl` for modes (e.g. appearance, fit/cover), not for
  navigation.
- Sliders show numeric values and a reset affordance; a changed value is marked
  until reset.
- Destructive actions are red and require confirmation; AI actions are never
  destructive.
- Batch actions show a persistent selection bar with count and clear.
- Empty states explain the next action; no fake data.
- Motion is short and quiet; respect `prefers-reduced-motion`.
- Keyboard: visible focus, Escape closes overlays, Enter commits, Cmd/Ctrl+Z
  undo; shortcut hints live in tooltips/menus, not in the first screen.

## 7. References (accessed 2026-12-02)

1. Darkroom design guide — https://blakecrosley.com/guides/design/darkroom
2. OpenRAW Studio UI direction — https://github.com/gods04/openraw-studio/blob/main/docs/UI_DESIGN.md
3. IMG.LY Photo Book editor / UI — https://img.ly/demos/photobook-editor/web · https://img.ly/demos/photobook-ui/web · https://img.ly/use-cases/photo-book
4. Lightroom workspace measurements (reference analysis) — https://github.com/UdulaAbeykoon/darkroom/blob/main/darkroom-studio/docs/PRODUCT_RESEARCH.md
5. Carbon color/modes — https://www.carbondesignsystem.com/building-blocks/foundations/color/guidelines
6. Material dark theme — https://m2.material.io/design/color/dark-theme.html
7. NN/g dark mode issues — https://www.nngroup.com/articles/dark-mode-users-issues/
8. Chrome dark mode / color-scheme — https://developer.chrome.com/docs/modern-web-guidance/guides/visual-design/dark-mode
9. Adobe Spectrum color system — https://spectrum.adobe.com/page/color-system
10. Canva image-edit overlay guidance — https://www.canva.dev/docs/apps/design-guidelines/overlays/
11. Shutterfly photo book editor — https://support.shutterfly.com/s/article/make-it-fast-photo-book-editor
12. Saal design modes — https://www.saal-digital.eu/help-center/online-designer/design-modes-for-photo-books
