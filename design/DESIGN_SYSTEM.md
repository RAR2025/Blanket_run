# Blanket Run design system — Field ledger

This is a new Next.js product, so this system is created from `design/04-creative-direction.md`. It uses the user's supplied brand colours as the exact source values; CSS tokens should be converted to equivalent OKLCH values when implemented. Product UI must never place meaning in colour alone.

## 1. Typography

- Geist Sans: interface, forms, headings and prose. Reason: purpose-built contemporary UI family; calm operational tone and readable at dense sizes.
- Geist Mono: references, IDs, coordinates and tabular operational values only.
- Numeric values use tabular figures (`font-variant-numeric: tabular-nums`). Headings use `text-wrap: balance`; body copy uses `text-wrap: pretty`.

| Token | Size / line height | Weight | Use |
|---|---|---:|---|
| `type-xs` | 12 / 16 px | 450 | Eyebrow, table metadata |
| `type-sm` | 14 / 20 px | 450 | Table and field helper |
| `type-base` | 16 / 24 px | 450 | Body and input |
| `type-md` | 18 / 26 px | 550 | Card title |
| `type-lg` | 20 / 28 px | 600 | Section heading |
| `type-xl` | 24 / 32 px | 600 | Page title |
| `type-2xl` | 32 / 38 px | 620 | Landing section heading |
| `type-display` | 44 / 50 px | 640 | Landing hero only |

Scale ratio is 1.2 for operational screens, with one marketing display step on the landing page. Body measure is 45–75ch.

## 2. Colour roles

The creative direction specifies `#0F766E` primary, `#115E59` primary-dark, `#E98A46` accent, `#F7F9F8` background, `#FFFFFF` surface, `#172B2A` text, `#64748B` secondary text, and `#E2E8F0` border. Neutral roles add steps `#F1F5F4`, `#CBD5D1`, `#94A3A0`, `#475569`, `#263F3D`, `#0B1F1E`; teal ramp adds `#E6F4F2`, `#B4DED8`, `#6FB8AE`, `#0F766E`, `#115E59`, `#0B4542`. Warm accent subtle: `#FFF3E8`.

| Role | Light | Dark |
|---|---|---|
| `bg` | `#F7F9F8` | `#0B1F1E` |
| `bg-subtle` | `#F1F5F4` | `#102826` |
| `surface` | `#FFFFFF` | `#172B2A` |
| `surface-raised` | `#FFFFFF` | `#203836` |
| `overlay` | `#FFFFFF` | `#263F3D` |
| `text` | `#172B2A` | `#F7F9F8` |
| `text-muted` | `#475569` | `#CBD5D1` |
| `text-subtle` | `#64748B` | `#94A3A0` |
| `text-inverse` | `#FFFFFF` | `#0B1F1E` |
| `text-on-accent` | `#172B2A` | `#172B2A` |
| `border` | `#E2E8F0` | `#35504D` |
| `border-strong` | `#94A3A0` | `#6B817D` |
| `focus-ring` | `#0F766E` | `#6FB8AE` |
| `accent` | `#0F766E` | `#6FB8AE` |
| `accent-hover` | `#115E59` | `#B4DED8` |
| `accent-subtle` | `#E6F4F2` | `#173A36` |
| `warm-accent` | `#E98A46` | `#F2A56B` |

Semantic ramps: success `#166534 / #DCFCE7`, warning `#92400E / #FEF3C7`, danger `#B91C1C / #FEE2E2`, info `#1D4ED8 / #DBEAFE`. Dark mode maps to light foreground shades `#86EFAC`, `#FCD34D`, `#FCA5A5`, `#93C5FD` on deep tinted surfaces. Graph series: teal, blue, amber, violet, muted slate; never rely on series hue without labels.

### Contrast check (WCAG relative-luminance ratios, rounded)

| Foreground / background | Ratio | Use |
|---|---:|---|
| `#172B2A` / `#F7F9F8` | 13.2:1 | Primary body text |
| `#475569` / `#FFFFFF` | 7.6:1 | Secondary body text |
| `#64748B` / `#FFFFFF` | 4.8:1 | Muted text |
| `#FFFFFF` / `#0F766E` | 5.5:1 | Primary button |
| `#FFFFFF` / `#115E59` | 7.3:1 | Primary hover |
| `#172B2A` / `#E98A46` | 5.3:1 | Warm accent text |
| `#FFFFFF` / `#B91C1C` | 6.5:1 | Danger action |
| `#172B2A` / `#FEF3C7` | 12.0:1 | Warning state |
| `#F7F9F8` / `#0B1F1E` | 15.5:1 | Dark-mode body |
| `#CBD5D1` / `#172B2A` | 9.2:1 | Dark-mode secondary |

Status badges use semantic text + icon + label; text contrast meets 4.5:1. UI boundaries use `border-strong` or an explicit focus ring at 3:1; faint borders are not the sole boundary for controls.

## 3. Spacing and layout

4px base: `0, 4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 80, 96, 128`. Keep in-group gaps smaller than between-group gaps. Desktop workspace uses 12 columns, 24px gutters, max content width 1440px. At 768px use 8 columns/20px gutters; mobile 4 columns/16px gutters. Shell sidebar is 248px expanded, 72px collapsed; mobile becomes a drawer.

Breakpoints: 375px mobile target, 768px tablet, 1024px compact desktop, 1280px desktop, 1440px wide, 1920px max viewport. At 320px preserve horizontal fit and allow tables to become cards.

## 4. Radius, border, elevation

Radius: 8px controls and small surfaces, 10px cards, 14px dialogs/drawers. Use 1px hairline borders. A 2px border is reserved for focus/selected state. Elevation: none for rows; subtle `0 1px 2px` for raised cards; `0 8px 24px` for menus; `0 16px 48px` for modal overlay. Dark mode surfaces lighten; shadows are less relied on.

## 5. Icons and signature

Lucide React, consistent 1.75px stroke, sizes 16/20/24px aligned to text. Signature folded-blanket/location mark: custom SVG in logo and one small allocation-node motif; no texture or repeated ornament. Semantic status always includes text.

## 6. Motion and layering

Durations: instant 100ms, fast 160ms, base 220ms, slow 300ms. Ease-in-out for state changes; ease-out for entrance. Motion communicates navigation/state confirmation, never urgency or decoration. `prefers-reduced-motion: reduce` removes nonessential movement and disables graph edge animation. Z-index tokens: base 0, sticky 10, popover 20, drawer 30, modal 40, toast 50.

## 7. Component inventory and states

All controls have default, hover, focus-visible, active, disabled-with-reason, loading, invalid and selected states as applicable. Use shadcn primitives with keyboard support. Buttons: primary, secondary, outline, destructive, ghost; Enter/Space activate. Inputs: label, helper, inline error, required state; no placeholder as label. StatusBadge: text + icon + token. DataTable: semantic headers, row focus, mobile card alternative. Dialog: focus trap, Escape closes, focus returns. Drawer/Menu: roving keyboard navigation, Escape closes. Toasts via Sonner, concise and actionable. Skeletons preserve final layout. Empty states explain value and one supported action. Map and React Flow controls are non-mutating visualizations; map is currently unavailable on request detail due missing coordinates.

## 8. Dark mode

Use system preference initially and a user toggle; CSS variables remap role tokens only. Respect browser contrast preferences and reduced motion. Dark mode must be tested for badges, tables, overlays, and focus rings.

## 9. Content rules and voice

Voice traits: **steady** — “Reservation expires at 14:30” / not “Act now!”; **clear** — “We couldn’t accept this reservation. Refresh to check its current state.” / not raw codes; **human** — “No pickup tasks are available yet. Check back after providers schedule dispatch.” / not “No data found.” Buttons are verb + object, sentence case. Use locale-aware dates and `Intl.NumberFormat`; every quantity includes its item and unit. Errors explain what happened and the next action. No fabricated organization details, metrics, endorsements or ETA. Avoid routine exclamation marks and vague button labels.

## 10. Change log

- Initial system for new application. Tokens trace to Field ledger and supplied brand palette. Geographic visualization is withheld until the API returns authorized coordinates.
