# Planner UI Styleguide (Vanilla HTML/CSS/JS)

Follow all 5 rules whenever creating or modifying UI markup, CSS, or DOM-rendering JS.
Tokens live in `css/variables.css`.

## Skill 1: `css-tokens` — Token Lock
- Every color, border, radius, spacing, height, and font size MUST use a CSS variable from `variables.css`.
- **Forbidden:** Hardcoded hex/rgb colors, arbitrary `border-radius` values (no `9999px` pill buttons next to angular containers), double neon borders, or mixing accent hues (stick to the cyan/slate palette).
- **Allowed exception:** Structural layout math (`width: 100%`, `min-width: 0`, `border-width: 1px`).

## Skill 2: `ui-primitives` — Shared Control Classes
- Never style buttons, inputs, selects, checkboxes, or badges by `#id` or one-off container selectors.
- Always compose from these shared classes (scoped under `#view-planner` for the Planner):
  - `.btn` (base: `height: var(--control-h)`, `border-radius: var(--radius-control)`, `font-weight: var(--weight-medium)`)
  - `.btn--primary`, `.btn--ghost`, `.btn--danger`, `.btn--sm` (`height: var(--control-h-sm)`), `.btn--icon` (square, `width: var(--control-h-sm); height: var(--control-h-sm); padding: 0;`)
  - `.field` (inputs, selects, currency prefix wrappers — ALL must share `height: var(--control-h)` and `border-radius: var(--radius-control)`)
  - `.badge` (`padding: var(--space-1) var(--space-2)`, `border-radius: var(--radius-badge)`, `font-size: var(--text-xs)`)
  - `.checkbox` (`width/height: var(--checkbox-size)`, `border-radius: var(--radius-checkbox)`, with explicit `:checked` and `:focus-visible` states — never leave empty unstyled circles/boxes)
- Adjacent buttons in the same row MUST share the same height and border radius.

## Skill 3: `icon-guard` — Single Icon Grammar
- Use one icon system only: inline monochrome SVGs with `stroke="currentColor"`, `fill="none"`, `stroke-width="1.75"`, sized via `var(--icon-sm)` or `var(--icon-md)`.
- **Forbidden:** Mixing emojis, 3D graphics, or multi-color sticker icons into headers, cards, or badges.
- **Planner exception:** the list icon picked by the user from the emoji picker is content, not chrome. It sits in a neutral token-styled tile; every chrome icon (edit, close, add, date, delete, check, calculator, empty state) uses the inline SVG set.

## Skill 4: `layout-rhythm` — Spacing & Density
- Use Flexbox or CSS Grid with explicit `gap: var(--space-*)` — avoid ad-hoc `margin-top` / `margin-left` nudges.
- Card inner padding is uniformly `var(--space-4)` or `var(--space-5)`.
- Section headers (`NEW ITEM`, `YOUR LISTS`, `To pack`) must have consistent bottom gap (`var(--space-3)`) and comfortable top breathing room (`var(--space-4)`).
- List item rows must hug their content with `padding: var(--space-3) var(--space-4)` — no excessive dead vertical space.
- Align form rows using Grid (e.g., `grid-template-columns: minmax(110px, 0.8fr) 1fr 1fr; gap: var(--space-2);`) so amount, category, and payment inputs match vertically.

## Skill 5: `css-diff-check` — Pre-Done Audit
Before declaring any UI task complete, inspect your diff and confirm:
1. No new hardcoded hex/rgb/hsl colors outside `variables.css`.
2. No inline `style="..."` attributes generated in JS template strings.
3. No `border-radius` values outside `var(--radius-*)`.
4. All text, labels, and placeholders meet `>= 4.5:1` contrast (use `--text-placeholder`, never dim `#333`/`#444` text on dark backgrounds).
5. Every interactive element has visible `:hover`, `:focus-visible`, and (where applicable) `:checked` / `:disabled` states.
