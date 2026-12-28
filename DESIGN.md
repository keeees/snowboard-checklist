---
version: alpha
name: Tangerine Daybars
description: "A flat, loud-but-orderly iOS style where solid blocks of colour are the interface. On a pure white page, big round-cornered slabs in tangerine, pink, sky, green and yellow stack with 6pt gaps, and each slab's size is its value. One near-black ink #16171B does all lettering and every button; the active slab splits into a deep and a light tone along a hard ink line that marks 'now'."
colors:
  primary: "#16171B"
  accent: "#FF6A3D"
  light:
    canvas: "#FFFFFF"
    well: "#F3F4F7"
    ink: "#16171B"
    secondary: "#5E616B"
    hairline: "#E4E6EB"
    dashed-outline: "#B9BDC7"
    tangerine: "#FF6A3D"
    tangerine-deep: "#EF4E1E"
    pink: "#FFB3CF"
    pink-deep: "#FF93BB"
    sky: "#9CCBFF"
    sky-deep: "#78B5F8"
    green: "#4FCF8B"
    green-deep: "#33B974"
    yellow: "#FFD84F"
    yellow-deep: "#F6C522"
    selected-tab: "#16171B17"
    ink-tint: "#16171B1F"
    legend-ghost: "#16171B2E"
    on-ink: "#FFFFFF"
typography:
  poster-figure: { fontFamily: SF Pro, fontSize: 216px, fontWeight: 700, lineHeight: 0.88, letterSpacing: -12px }
  block-figure: { fontFamily: SF Pro, fontSize: 66px, fontWeight: 700, lineHeight: 1.0, letterSpacing: -3px }
  display: { fontFamily: SF Pro, fontSize: 40px, fontWeight: 700, lineHeight: 1.2, letterSpacing: -1.2px }
  title: { fontFamily: SF Pro, fontSize: 34px, fontWeight: 700, lineHeight: 1.2, letterSpacing: -1px }
  detail-title: { fontFamily: SF Pro, fontSize: 30px, fontWeight: 700, lineHeight: 1.2, letterSpacing: -0.8px }
  active-title: { fontFamily: SF Pro, fontSize: 26px, fontWeight: 700, lineHeight: 1.2, letterSpacing: -0.6px }
  card-headline: { fontFamily: SF Pro, fontSize: 22px, fontWeight: 700, lineHeight: 1.2, letterSpacing: -0.4px }
  block-title: { fontFamily: SF Pro, fontSize: 20px, fontWeight: 600, lineHeight: 1.2, letterSpacing: -0.3px }
  button: { fontFamily: SF Pro, fontSize: 18px, fontWeight: 600, lineHeight: 1.0 }
  body: { fontFamily: SF Pro, fontSize: 17px, fontWeight: 400, lineHeight: 1.2 }
  value: { fontFamily: SF Pro, fontSize: 17px, fontWeight: 600, lineHeight: 1.2 }
  note: { fontFamily: SF Pro, fontSize: 15px, fontWeight: 400, lineHeight: 1.2 }
  mini-label: { fontFamily: SF Pro, fontSize: 14px, fontWeight: 600, lineHeight: 1.2, letterSpacing: -0.2px }
  tab-label: { fontFamily: SF Pro, fontSize: 11px, fontWeight: 600, lineHeight: 1.0 }
rounded:
  legend-chip: 4px
  mini-block: 10px
  day-well: 12px
  compare-bar: 14px
  today-well: 18px
  data-bar: 20px
  block: 26px
  active-block: 30px
  panel: 30px
  pill: 9999px
spacing:
  block-margin: 12px
  text-inset: 8px
  detail-margin: 20px
  block-padding: 20px
  panel-padding: 18px
  stack-gap: 6px
  column-gap: 5px
  title-gap: 14px
  section-gap: 22px
  min-block-height: 46px
  data-bar-height: 56px
  compare-bar-height: 38px
  cta-height: 56px
  panel-cta-height: 48px
  round-button: 46px
  dock-item-height: 54px
  dock-action: 62px
---

# Design System: Tangerine Daybars (iOS)

All dimensions are iOS points (front matter writes `px`; 1px = 1pt). Reference device: iPhone 17 Pro, 402pt wide. Light mode is the only look. Translucent tokens are written as `#RRGGBBAA`. `lineHeight` values are approximate ratios; the source uses system line heights.

## 1. Visual Theme & Atmosphere

Tangerine Daybars turns a list into a stack of coloured slabs. The page is plain white, the slabs are flat and saturated, and there is nothing in between: no cards inside cards, no shadows, no gradients, no illustration. Colour carries category, size carries quantity, and black type does the talking.

The signature move is **size as data**. A slab that stands for twice as much is about twice as tall (or wide), so a screen can be read from across a room before a single label is. The second move is the **now line**: the one active slab is cut in two by a hard ink rule, deep tone on the used side and base tone on the remaining side. Open the active slab and it grows until it is the whole screen, still two-tone, still cut by the same line, with a poster-sized number standing on it.

Type is SF Pro bold with tight tracking, set large and left. Controls are ink capsules and ink discs, so buttons never compete with the category colours.

**Key Characteristics:**
- Pure white page; five flat category colours with no outlines or shadows
- Slabs span nearly edge to edge (12pt margin) and stack with only 6pt between them
- Height or width proportional to the value; 46pt minimum so a label always fits
- One active slab per view: two tones of one hue split by a 2.5–3pt ink line
- Ink `#16171B` for all text on colour, never white
- Bold SF Pro with −0.3 to −3 tracking; numbers use monospaced digits
- Empty capacity drawn as a dashed outline, finished items as the same colour at 45%

## 2. Color Palette & Roles

### Ink
- **Ink** `#16171B`: all titles and numbers, text on every colour, the now line, primary buttons, the round add button.
- **Secondary** `#5E616B`: supporting lines on white or Well, unselected tabs, deltas, empty-slot labels. Never on a solid category colour (2.2–4.5:1).
- On a colour slab, secondary text is Ink at 72% (80% on the active slab, 78% on data bars), not grey.

### Category colours
Each category owns one base colour and one deeper partner. The base is the slab; the deep tone fills only the elapsed or used part of the active slab.

| Role | Base | Deep | Suggested job |
|---|---|---|---|
| Tangerine | `#FF6A3D` | `#EF4E1E` | The most important category; also the usual active slab |
| Pink | `#FFB3CF` | `#FF93BB` | Second category; "up next" sheet |
| Sky | `#9CCBFF` | `#78B5F8` | Third category |
| Green | `#4FCF8B` | `#33B974` | Fourth category |
| Yellow | `#FFD84F` | `#F6C522` | Fifth category |

- **Done / past**: base at 45% opacity. **Target / planned ghost**: base at 32%.
- Keep five categories at most, and keep the mapping identical on every screen.

### Surfaces
- **Canvas** `#FFFFFF` — every tab screen.
- **Well** `#F3F4F7` — column tracks and the single insight panel.
- **Hairline** `#E4E6EB` — dividers in plain text rows. **Dashed outline** `#B9BDC7` — empty slots.
- **Ink tint** — Ink at 12%, for secondary buttons sitting on colour.

Contrast: Ink on White 17.9:1; Ink on Pink 10.8, Sky 10.6, Green 9.1, Yellow 13.0, Tangerine 6.3 and Tangerine Deep 4.9:1. Secondary on White 6.2:1 and on Well 5.6:1. Ink 72% on a base colour is 5.0–6.1:1 on pink, sky, green and yellow but 4.0:1 on tangerine, so tangerine uses 80% (4.7:1). On Tangerine Deep, Ink 80% is only 3.9:1: keep that line at 16pt or larger, or use full Ink. White on Tangerine is 2.9:1 — do not use it.

## 3. Typography & Hierarchy

| Role | Font | Size | Weight | Tracking | Use |
|---|---|---|---|---|---|
| Poster figure | SF Pro | 216pt | 700 | digits set −12 apart | The one number on the full-screen active view, in a 190pt frame |
| Block figure | SF Pro | 66pt | 700 | −3 | Remaining value inside the active slab |
| Display | SF Pro | 40pt | 700 | −1.2 | Screen title or headline result |
| Title | SF Pro | 34pt | 700 | −1 | Longer screen titles, such as a range |
| Detail title | SF Pro | 30pt | 700 | −0.8 | Item name on the full-screen view |
| Active title | SF Pro | 26pt | 700 | −0.6 | Name on the active slab |
| Card headline | SF Pro | 22pt / 20pt | 700 | −0.4 / −0.3 | Insight panel; plain section heading |
| Block title | SF Pro | 20pt | 600 | −0.3 | Name on every ordinary slab |
| Unit | SF Pro | 26pt / 20pt | 700 / 600 | −0.4 / 0 | Two-line unit beside the poster figure; one-line unit beside the block figure |
| Button | SF Pro | 18pt / 17pt | 600 | 0 | Full-screen actions; panel button |
| Data label | SF Pro | 18pt + 16pt | 600 + 400 | 0 | Category name followed by its value on a bar |
| Value | SF Pro | 17pt | 600 | 0 | Trailing time or amount |
| Body | SF Pro | 17–18pt | 400 / 500 | 0 | Subtitle; checklist lines at 18pt medium |
| Note | SF Pro | 15–16pt | 400 | 0 | Second line on a slab, durations |
| Mini label | SF Pro | 14pt | 600 | −0.2 | Names on small blocks in the overview |
| Tab / day label | SF Pro | 11pt / 13pt | 600 / 500 | 0 | Dock labels; column headings |

Principles: hierarchy is size plus weight, never colour. Big type is bold and tight; tracking returns to zero below 18pt. A large figure is always followed by a small unit on the same baseline ("49 min left"). Sentence case everywhere; no uppercase eyebrows. Numbers that line up or tick use monospaced digits.

## 4. Component & Surface Craft

- **Slab (list item)**: full-width flat colour, 20pt horizontal padding, continuous radius of 26pt or half the height, whichever is smaller — short slabs become capsules. Name leading, value trailing. Under 70pt tall: content centred vertically. At 60pt and above a 15pt second line appears under the value. At 70pt and above: content pins to the top with 16pt padding and the rest of the colour stays empty.
- **Active slab**: 226pt tall, 30pt radius. The top part is the deep tone sized to the fraction used, then a 2.5pt ink line, then the base tone. Name (26pt) and note at the top; in the lower band a 66pt figure with its unit, and a 54pt ink disc whose glyph takes the base colour.
- **Done slab**: base at 45%, a 14pt bold checkmark before the name, text still full Ink.
- **Empty slot**: no fill, 1.5pt dashed outline (dash 5/5) as a capsule; `plus` glyph and medium 17pt text in Secondary. It is a real slab in the stack and an invitation to add.
- **Primary button**: ink capsule, white semibold label with a leading glyph; 56pt on the full-screen view, 48pt in a panel.
- **Secondary button on colour**: capsule of Ink 12% with Ink text, same height as the primary. **Round button on colour**: 46pt disc of Ink 12% with an 18pt bold glyph.
- **Insight panel**: Well fill, 30pt radius, 18pt padding. A one-sentence finding (22pt bold), two compare bars, one ink button.
- **Checklist line**: 41pt row, 23pt circle glyph, 18pt medium text; done lines are struck through at 70%.
- **Dock**: floating Liquid Glass capsule (4pt padding, three 54pt items, 18pt glyph over 11pt label), selected item on an Ink 9% capsule; 10pt to its right a separate 62pt ink disc with a white 23pt `plus`. Side margin 20pt.
- **Up-next sheet**: on the full-screen view the following item rises from the bottom edge in its own colour, 30pt top corners, 24pt side padding, one name, one note, one value.

## 5. Layout, Spacing & Rhythm

- Slabs use a 12pt screen margin; text that sits directly on white is inset a further 8pt (20pt total), so titles line up with neither the slab edge nor its label but clearly belong to the page.
- Tab screens: title row 8pt below the safe area, 14–22pt to the content, 90pt bottom clearance for the dock.
- The title row pairs a 34–40pt title on the left with one or two short lines on the right, on a shared first baseline.
- The 6pt gap is constant between slabs whatever their size. Do not add dividers or section headers inside a stack.
- Overview grid: seven columns with 5pt gaps. The current column is 104pt wide and carries labels; the others share the remaining width and show colour only.
- Full-screen active view: no white at all. Deep tone fills the top 45.5% of the screen, a 3pt ink line crosses edge to edge, the base tone fills the rest. The poster figure stands just above the line; name, checklist and buttons hang 22pt below it.
- Leave spare white at the bottom of a screen instead of stretching slabs to fill it.

## 6. Data, Media & Interactive States

- **Size rule**: choose one scale per view and keep it. The overview grid uses 29.5pt per unit, minus 2pt so neighbours never touch. In the main list the scale is looser (about 60–82pt per unit) with the 46pt floor, and the active slab may be enlarged.
- **Overview column**: Well track (12pt radius, 18pt for the current one) with blocks at 10pt / 14pt radius placed at their true position. Past blocks drop to 45%. The now marker is a 2pt ink line with an 8pt ink dot on its left end; at this small size the live block keeps its single base tone.
- **Actual versus target bar**: 56pt tall, 20pt radius. Target is the base at 32%, actual is the solid base drawn over it. When actual exceeds target, a 2pt ink tick (inset 10pt top and bottom) marks where the target was. Name and value sit inside at the left; the signed difference sits at the far right in Secondary 15pt semibold, using a true minus sign.
- **Compare bars**: 38pt tall, 14pt radius, widths in true proportion — white for the estimate, tangerine for the real figure, label left and value right inside each.
- **Legend**: 18 × 12pt chips with 4pt radius in Ink and Ink 18%, because the pattern applies to every hue.
- **Imagery**: none. Colour blocks are the picture. Glyphs are SF Symbols, semibold or bold.
- **Selection**: a faint ink capsule in the dock. Category colour is never used to show selection.

**Moving it to another subject**: pick the quantity that matters (time, money, pages, portions), map it to slab size, map up to five categories to the five hues, and choose the single item that is live. That item gets the two-tone split; the line shows how far through it is.

## 7. Do's & Don'ts

**Do**
- Let slab size carry the value, and keep one scale within a view.
- Put Ink text on every colour.
- Split only the live item, with the deep tone on the used side of the line.
- Show unused capacity as a dashed slab in the same stack.
- Use ink capsules and discs for actions so colour stays reserved for categories.

**Don't**
- Don't add shadows, gradients, borders or textures to a slab.
- Don't set white or grey text on the category colours.
- Don't use a category colour for buttons, tabs or links.
- Don't introduce a sixth hue or change a category's colour between screens.
- Don't shrink a short slab below 46pt, and don't pad a tall one with filler content — empty colour is the point.
