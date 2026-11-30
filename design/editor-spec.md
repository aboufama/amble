# Amble editor: visual and interaction spec

Tokens: `src/theme.css`. Prototype: `design-proto/index.html` in the session scratchpad. Open it with `?theme=dark`, `?select=jelly`, `?clean` or `?motion=reduce`; the dashed "Prototype" controls replay the build and an edit.

Where this spec and the prototype disagree, the spec wins. The spec includes the fixes from the outside critique (section 10), and some of those are not in the prototype yet. The biggest one: the character sheet lives under the stage, not over the map.

---

## 1. Principles

1. **Pieces you can press.** Anything pressable is a piece with a visible edge (a key). Hover lifts it 2px. A press sinks it until the edge is gone. Letting go springs it back with a little overshoot. Something flat can't be pressed right now. (Toy designer.)
2. **The game brings the colour.** The editor is made of sage mat, white pieces, ink-blue type and one pencil yellow. The characters' drawings are the loudest thing on screen.
3. **Yellow means "press this".** Pencil yellow (`--accent`) is only for actions: Change, Play, idea chips, "Back to newest". Selection is always a ring in `--select` (ink in light, chalk in dark). Focus is always a blue ring (`--focus`). No colour has two jobs.
4. **Things arrive the way things arrive.** A small wind-up before leaving, an arc in flight, a squash on landing, then settle. Nothing just appears unless reduced motion is on. (Animator.)
5. **Juice is short and never blocks.** Every celebration finishes in 800ms or less. Feedback never takes focus, never covers the input, and never waits for the kid. (Game UI.)
6. **Three-second test.** At rest the screen says three things: here's your game (stage), here's who's in it (map), type here to change it (bar). Everything else stays quiet until it's needed. (10-year-old.)
7. **The teacher is the red team.** Everything has to work at 1366×768 on a weak GPU, by touch, and without sound. Only `transform` and `opacity` animate. No backdrop blur, no animated shadows or filters, no layout animation.

---

## 2. Layout

### 2.1 1366×768 (the design size), measured from the prototype

```
┌ top bar 48 ─────────────────────────────────────────────────────────────────────┐
│ [← My games] Jelly Knight ✎  2D                                   [Share] [⋯]  │
├──────────────────────────────────────────────────┬──────────────────────────────┤
│ MAP  834×580  (x12,y48)                          │ STAGE BEZEL 497×425          │
│  pieces, lines, labels                           │  [▶ Play] [■]  status   [⤢] │ head 40
│                                                  │  ┌ stage 480×360 (1:1) ┐     │
│                                                  │  └─────────────────────┘     │
│                                                  ├──────────────────────────────┤
│                                                  │ SIDE PANEL 497×271           │
│                                                  │ [Versions 4] [● Jelly]       │ tabs 40
│                                                  │  version rows, or Jelly's    │
│                                                  │  sheet                       │
├──────────────────────────────────────────────────┤                              │
│ CHANGE BAR 834×116                               │                              │
│  Try next  [Add a shield power-up] [...] [...]   │ (the question card covers    │
│  [● Jelly ×  Change Jelly…            🎤] [Change]│  this panel during a build)  │
└──────────────────────────────────────────────────┴──────────────────────────────┘
gutters 12 · map column = 1fr · right column = --stage-w + 16 = 496
```

- **Top bar** (`--topbar-h` 48): back key, title, a quiet "2D" label, flexible space, Share, ⋯ More.
- **Map** fills the left column above the bar. Radius `--radius-xl` 24, `--surface-mat` with a 24px dot grid.
- **Change bar** sits under the map, across the map's width, not under the stage. It sits under the map because aiming connects map selection to the bar, and the kid's eye goes from a piece straight down to the words. The bar is 116px tall: a 40px Try next row and a 52px field row, with 8px padding and an 8px gap.
- **Stage bezel**: `--stage-w` = `clamp(360px, 35.14vw, 640px)`, which gives exactly 480 at 1366. Padding 8, a 40px head, and the stage at 4:3.
- **Side panel**: fills the rest of the right column. It holds **Versions** and the **character sheet** as two tabs (section 3.6), and the **question card** covers it during a build (3.8).

### 2.2 1920×1080

The top bar is 56 and gutters are 16. The map is 1216×872. The change bar is 1216×120 with a 56px field. The bezel is 656×544 with the stage at 640×480 (1.333). The side panel is 656×448, so versions show about 5 rows and the sheet fits without scrolling. Pieces grow to `--node-w` 204. The map spreads its pieces out rather than scaling them, because positions are fractions of the canvas.

### 2.3 Down to 1024 wide

- **1280–1365**: the layout stays the same and the stage scales (451 wide at 1280, scale 0.94). Snap `--stage-w` to 480 when it's within 24px, so pixel art stays crisp.
- **Map narrower than 760px** (about 1180 viewport and below): the map goes into **compact** mode. Pieces are 156 wide, figures 44, and the chips are hidden. The sheet shows the full "does" list instead. The layout canvas minimum drops from 840×560 to 600×460, and the map only scales down below that.
- **1024×768**: the stage is 360×270 (0.75), the map 612×580 compact, the side panel 376×362 (versions about 4 rows; the sheet's two columns stack and scroll), and the bar 612×116. The Try next label is hidden; the chips stay.
- Below 1000px, show a "Make the window wider to edit" panel with Play still working. This is not a phone editor.

### 2.4 Touch (`pointer: coarse`)

- `--hit-min` goes from 40 to 48 and `--bar-h` from 52 to 56.
- Hover never carries meaning. Every hover cue is also on focus or selection.
- One-finger drag on empty mat pans the map. Pinch zooms between 0.6 and 1.5. A tap on a piece selects it; a tap on empty mat deselects.
- No long-press-only actions and no drag-only actions.
- Small controls (scope ×, chips, `.key--sm`) extend their hit area with a pseudo-element to at least 40/48px. Hit areas never overlap.

### 2.5 Where the old MenuBar items go

The top bar is back, title and Share, plus one ⋯ key.

| Old item | Goes to |
|---|---|
| Settings (API key, models, endpoints) | ⋯ More, then **Settings**. Shown only where the server has no key, or with dev tools on (same rule as today). |
| File: New game, My games | **← My games** (Home has New game). |
| File: Make a copy, Load from your computer, Save to your computer, Export playable web page | ⋯ More, in that order. |
| File: Examples | Home only. |
| Edit: Restore | Gone. **Versions** replaces it. |
| Edit: Build everything again | ⋯ More, then "Build everything again". It makes a new version, so it is safe without a dialog. |
| Edit: Show compiled code | Dev tools only, inside **Look inside**. |
| Art style knob ("Clay") | The **world's sheet** (select the world piece): an "Art style" row with the same presets. Also on Home at creation. Changing it is a change, so it goes through the bar and becomes a version. |
| Best / Efficient (build mode), Spend meter | Settings, Advanced (dev). Not on the editor surface. |
| Sign in / Signed in | ⋯ More, top item when Codex is installed. When a build needs an account, the change bar says so in place: "Sign in to build this" plus a Sign in key. |
| 2D/3D | A quiet **"2D"** text label after the title (`--ink-3`, `--text-sm`, not interactive). No toggle, because 3D isn't built. When it is, it becomes a choice on Home, not in the editor. |

⋯ More is a `.key--sm.key--icon` that opens a menu (`--z-menu`, `--shadow-float`, radius 18). Menu rows are 40px (48 on touch) with an arrow-key path, and Escape closes the menu.

---

## 3. Components

All pressable components are built on **Key**. Light and dark only swap tokens.

### 3.1 Key (base)

- **Anatomy:**
  - `button.key` has `padding-bottom: --edge-h` (5).
  - `::before` is the **edge**: inset `var(--edge-h) 0 0`, `--edge-c`.
  - `> .cap` is the **face**, with an `inset 0 0 0 1px --rim` shadow (no border).
  - Cap height = `--hit-min − edge + 4`.
- **Variants:**

| Variant | Face | Edge | Text | Use |
|---|---|---|---|---|
| default | `--surface-raised` | `--edge-on-raised` | ink | everyday keys |
| `--accent` | `--accent` | `--accent-edge` | `--ink-on-accent` | the one action |
| `--device` | `--surface-device-2` | `--edge-device` | `--ink-on-device` | keys on the bezel |
| `--chip` | `--accent-soft` | `--accent-soft-edge` | ink | idea chips (pill, cap 34, edge 3) |
| `--sm` | default | default | ink | cap 32, edge 3, radius 10, hit area extended to 40 |

- **States:**

| State | Cap transform | Other |
|---|---|---|
| rest | `0` | |
| hover (hover-capable only) | `translateY(-2px)` | face → `--face-hover` |
| pressed (`:active`) | `translateY(var(--edge-h))`, edge fully hidden | `--dur-press` 70ms `--ease-out` |
| release | back to 0 | `--dur-move` 320ms `--ease-pop` (small overshoot = follow-through) |
| focus-visible | | `outline: 3px solid --focus; outline-offset: 2px` (`--focus-on-device` on the bezel) |
| selected / latched (radio, toggle) | `translateY(edge/2)` | `inset 0 0 0 2px --select`. Face stays as it is, never yellow. |
| disabled | `translateY(edge)` | edge `opacity: 0` (flat), face `--surface-sunken`, text `--ink-disabled`, `cursor: not-allowed` |

- Never use `transition: all`. Transition `transform` only. Background changes are instant.

### 3.2 Piece (map node), `.map-node`

- **Anatomy:**
  - The button has `padding-bottom: --edge-h-piece` (6) and is positioned by `transform: translate(x, y)` on the button. Press, lift and land animate the inner cap, so position and feedback never fight over one transform.
  - Layers: `node-lift` (a static `--shadow-lift`, shown by opacity), `node-base` (`--edge`), `node-base-sel` (`--edge-selected`, opacity), `node-cap` (white, radius 18, padding 10).
  - The cap holds:
    - **Figure.** The drawing *stands* on the card: a 64-wide box, image up to 64×64, bottom-anchored on a "stand" ellipse in the character's tint. The image may rise up to 18px above the card's top edge. The hero is 76 wide (figure 76) and the boss figure 72. A wide drawing (Wafer) may be up to 84 wide.
    - **Name**: `--text-lg` 17/21, weight 600.
    - **Role**: `--text-sm`, `--ink-2`, 3 words or fewer.
    - **Does chips**: flat, not pressable. Pill, 24 tall, `--surface-sunken`, `--ink-2`, 13px weight 500. Show at most 2 (3 for the hero); the rest go in a "+n" chip and in the sheet.
  - **World piece**: a 4:3 picture (64×48, radius 10, `--image-outline`) instead of a figure, and 28px wider. It sits top-left and has no lines. It is a place, not a character, so it doesn't stand.
- **States:**

| State | Cap transform | Other |
|---|---|---|
| rest | `0` | |
| hover | `translateY(-2px)` | 140ms |
| pressed | `translateY(6px)` | 70ms |
| selected | `translateY(-6px)` ("picked up") | `::after` ring `inset 0 0 0 3px --select` (opacity), `node-base-sel` and `node-lift` fade to 1 over 140/320ms, z → `--z-node-lifted`, its lines and labels go `--line-strong` |
| focus-visible | | outline offset 4 |
| working (changing) | | dashed 2.5px `--working` ring around the figure, turning 2.4s linear (transform). Figure breathes 1→1.06 over 1.4s alternating. The kid's words sit above it in a **speech bubble** (3.4). |
| planned (ghost, during a build) | flat (`translateY(edge)`) | no edge, `2px dashed --line` outline, name and role only, an empty stand where the figure will land, chips hidden except ones answered by the kid (3.8) |
| added later (viewing an old version) | | ghost style, role reads "added later", lines hidden, not pressable |
| changed (just now) | | the new chip is added *first* (it never overwrites an old one) and flashes `--good-soft` → `--surface-sunken` over 1.6s |

- **Lines, `.map-line`.** Straight, 3px, `--line` (3.46:1 on the mat), round caps, running from piece edge to piece edge (clipped to each rect + 6px). An **arrowhead** (10px) points at the object of the verb. Direction is subject → object: Jelly → Berry "grabs", Cream → Jelly "bumps".
  - Use HTML strips (a rotated div with an inner stroke) so draw-in is `scaleX` on a composited layer. If you keep SVG `<line>`, draw in with opacity only; SVG transforms repaint on Chromebooks.
- **Labels, `.map-line-label`.** Pill, `--surface-raised`, `inset 0 0 0 1.5px --line`, 13px, "verb: effect". The effect is weight 600, `.effect-good` `--good` / `.effect-bad` `--bad`.
  - Placement: try t = 0.58, 0.66, 0.5, 0.74, 0.42 along the visible segment, biased *away from the hub* (the end with more links). Take the first spot that overlaps no other label (4px margin) and no piece.
  - When the selected piece's lines are hot: rim 2px `--line-strong`, text ink.
- **Layout.** The existing `gridLayout` (cells, world top-left, neighbours side by side) is fine. Add four rules:
  1. Keep 18px headroom above the top row for figures.
  2. Keep cells while a build streams in, then do one glide of 320ms `--ease-in-out`. Lines fade out (140ms) before the glide and redraw after it.
  3. Never put two labels on one spot (rule above).
  4. The map never pans to make room for UI. The sheet doesn't cover it any more (3.6).

### 3.3 Change bar, `.change-bar`

- **Anatomy**, a raised card (radius 24, padding 8):
  - Row 1, `.change-next`: a "Try next" label (`--ink-2`, 13/500) and 3 `.change-idea` chips (`.key--chip`, no icon).
  - Row 2: the field and the Change key.
    - The field is `--surface-raised`, `inset 0 0 0 2px --rim-strong`, radius 16 (24 − 8 padding), 52 tall. Input text is 17px, placeholder `--ink-3`.
    - Inside the field, from left to right: the **aim pill** `.change-aim` (when aimed), the input, and a **mic** icon key (36, extended hit 40/48). The mic uses the Web Speech API and hides when the teacher turns voice off or the API is missing.
    - The Change key: `.key--accent`, min-width 116, label "Change".
- **States:**

| Element | States |
|---|---|
| Field | rest. Hover rim `--ink-3`. Focus rim 2px ink, plus the blue ring on keyboard focus. Disabled during a build: shows the words being built in `--ink-2`. |
| Aim pill | Tint mini figure (30), name 15/600, × (30, hit 40). Hover × → `--surface-sunken`. Pressing × scales it 0.96. |
| Change key | Always raised when idle. **Empty submit is not disabled**: the field shakes (translateX 0 → −6 → 5 → −3 → 0, 320ms), the placeholder becomes "Type a change, or tap an idea" for 2.4s, and the input gets focus. **Disabled only while building**, labelled "Building…". During a 3–5s edit it stays "Change" but disabled; the piece and stage show the progress. |
| Idea chips | Key states. Hidden quietly during a build or edit (opacity and `translateY(2px)`, 140ms ease-in); the row keeps its height. One tap starts the change straight away. |

- **Aiming:**
  - Selecting a piece aims the bar. The placeholder changes to "Change Jelly…" ("Change the world…" for the world piece), and `aria-label` follows.
  - × or Escape clears the aim, and so does deselecting.
  - A change typed with no aim but naming a character ("make the cream slower") targets that character.
  - `/` focuses the field from anywhere outside a text input.

### 3.4 Speech bubble (edit in flight)

- A raised card (radius 14) with a 10px tail pointing at the piece, 15px ink, max-width 220px, `text-wrap: balance`. It sits 8px above the target piece, in the map layer.
- It holds the kid's own words until the change lands, so their words never just vanish. For a whole-game change (no target) it sits over the stage's top edge instead.

### 3.5 Stage bezel and play controls

- **Bezel**: `--surface-device` (ink, darker than any surface in both themes), radius 18, padding 8, `--shadow-panel`. It reads as a console screen: playing lives here, making lives on the mat.
- **Stage**: radius 10 (18 − 8), `--surface-device-2` behind the canvas. 480×360 logical; scale = `--stage-w`/480.
- **Head (40)**: `[Play | Restart]` `[Stop]` `status` `[Full screen]`.

| Control | Stopped | Playing | Building |
|---|---|---|---|
| Play key | `.key--accent` "▶ Play" | becomes `.key--device` "↻ Restart" | disabled (flat) |
| Stop | disabled (flat) | `.key--device` icon ■ | disabled |
| Status (13px `--ink-on-device-2`) | "Stopped" | live dot plus the how-to-play line ("← → to steer, Space to boost") | the build step ("Drawing **Cream**… 5 of 9"), plus a 4px progress bar (`--accent` on `--surface-device-2`, `scaleX`, 600ms `--ease-out`) |
| Full screen | `.key--device.key--icon` | same | same |

- The old "▶ Playing" next to "● Playing" said the same thing twice, so the latched Play key is gone.
- **Selected character on the stage**: every instance of the selected sprite gets a **feet ring**, an ellipse 1.2× the sprite width and 16 tall at its base. It's a 3px white line with a 2px ink outline (RTS-style). It pops in (scale 0.6→1, 460ms `--ease-pop`) and stays on the ground while the sprite moves.
- **Clicking a sprite**: while stopped it selects its piece. While playing, clicks go to the game; Alt-click selects.
- **Started / changed**: a 4px `--accent` inset ring on the stage fades 0→1→0 (800ms start, 700ms change). On start only, 12 sparks burst from the stage centre (r 120, 520ms).

### 3.6 Side panel: Versions and the character sheet (placement)

**At 1366×768 the character sheet lives in the right column, under the stage, in the 497×271 side panel. It is a tab beside Versions and never covers the map.** The current `.sheet` overlay on the map's right side hides the selected character's own lines and the right column of cards, so it moves.

- **Tabs**: a sunken track (like a segmented control) with the tab buttons inside: `[Versions n]` `[● Jelly]`.
  - The selected tab is a raised white thumb with a `--select` 2px ring.
  - The character tab appears when a piece is selected and pops in (scale 0.9→1, 460ms `--ease-pop`). Selecting a piece switches to it.
  - Clicking Versions keeps the selection, the aim and the feet ring.
  - Deselecting removes the character tab and returns to Versions.
  - When a new version lands while the sheet is showing, the Versions count pops (scale 1→1.2→1, `--ease-land`).
- **Sheet anatomy** (the panel's padding is 12):
  - **Head**: figure 48 on its stand; name `--text-xl` 20/600; role `--ink-2`; a **Look inside** key (`.key--sm`, blocks icon, "Look inside"); a close key (×).
  - **Does row**: only when the piece has hidden chips ("+n") or the map is compact. It shows the full list.
  - **Two columns** (`grid auto-fit minmax(200px, 1fr)`; they stack at 1024):
    - Costumes (Backdrops for the world): a heading with a count and a `Draw` `.key--sm`, then a 4-up grid of tiles (cap 64, figure 40). The current costume is latched.
    - Sounds: rows of `[▶ 32 key] name  duration`. Playing turns the icon into 3 equaliser bars (scaleY loop, stopped under reduced motion).
  - **World sheet extras**: an "Art style" row (2.5).
  - It fits in 271 at 1366. Anything longer scrolls inside the panel (`overscroll-behavior: contain`).
- **Version row**, `.version`: grid of a 76px thumbnail (4:3, radius 10, `--image-outline` inset) and the text.
  - Text: the words (15/20, 2-line clamp, `text-wrap: pretty`), then a meta line (12px): who it was aimed at (mini figure plus name, or "Your idea" / "Whole game"), "Now" on the current row, and the time (tabular numbers) right-aligned.
  - Newest is on top.
  - States:

| State | Treatment |
|---|---|
| hover | `--surface-hover` |
| pressed | scale 0.985 |
| current ("Now") | 2px `--select` ring, and a 4×54 `--select` marker on the left that **slides** between rows (`translateY`, 320ms `--ease-soft`) |
| keyboard cursor | 3px `--focus` inset ring |
| later (when you've gone back) | words in `--ink-2` |
| locked (during a build or edit) | `cursor: not-allowed`, no hover, thumbnails `grayscale(0.7)` (static), and the hint "Wait for this change to finish" |

  - Empty state: "Every change you make shows up here. Click one to go back to it."
- **Going back**:
  - Click a row or press Enter. There is no dialog, because nothing is thrown away.
  - A **map banner** pops in at the top centre of the map: "You're looking at 11 min ago" plus an accent `.key--sm` "Back to newest".
  - Changing something from an old version adds a new version on top. The newer ones stay.

### 3.7 Top bar

- **Back**: a `.key--sm` "← My games".
- **Title**: an input, 17/600, `field-sizing: content`, max 28ch, with a 16px pencil (`--ink-3`) right after the text.
  - Hover: `--surface-sunken` behind it. Focus: 2px ink rim, plus the blue ring on keyboard focus.
  - During a build the title arrives by itself, with a 220ms fade up from 4px.
- **2D**: a label (2.5).
- **Share**: a `.key--sm` with the share icon. **More**: a `.key--sm.key--icon` ⋯.

### 3.8 Question card ("While I build it…")

- **Placement**: during a build it covers the side panel, right under the stage (`grid-row` of the side panel, `align-self: start`, `--z-ask`). It never covers the map, where characters are landing, or the bar.
- **Anatomy**:
  - A lead line, "While I build it…" (13/500 `--ink-2`), and progress dots (8px; done = ink, current = accent with its edge, scale 1.25).
  - The question (`--text-xl` 20/600).
  - 3–4 answer keys (default variant, `inset 1.5px --rim-strong` on the cap, padding 12, optional 18px swatch).
  - Two `.link` buttons: "You choose" and "Just make it".
- **Content rule**: ask only about things that aren't decided yet, and ask before the drawing or rule they change. Good questions: "How many hearts does Jelly get?" [1, 3, 5], "How many floors should the castle have?", "How tough is the boss?" [5, 9, 15 hits]. Never ask what something looks like after it is named or drawn.
- **The answer is visibly used**:
  - The picked label flies, as a small words flyer (420ms arc), from the key into its planned piece and becomes a real chip there ("3 hearts"), flashing `--good-soft`.
  - Then the next question crossfades in. The old one leaves with a 6px rise and fades over 140ms ease-in; the new one comes up from 6px over 220ms ease-out.
- **Thanks state**: "Got it. Drawing it your way." with a check in `--good`, for 1.6s, then the card closes. It also closes by itself once the last drawing it could affect has started.

### 3.9 Toast

Ink pill, `--ink-inverse` text, bottom centre 128px above the window edge (above the bar), `--z-toast`. It rises 12px over 320ms `--ease-pop`, holds 2.4s, then fades over 140ms ease-in. Use it only for things with no place of their own ("Link copied").

---

## 4. Motion choreography

Tokens:

| Token | Value |
|---|---|
| `--dur-press` | 70ms |
| `--dur-quick` | 140ms |
| `--dur-base` | 220ms |
| `--dur-move` | 320ms |
| `--dur-pop` | 460ms |
| `--dur-draw` | 420ms |
| `--dur-fly` | 640ms |
| `--dur-land` | 300ms |
| `--dur-breathe` | 1400ms |
| `--stagger-tight` | 40ms |
| `--stagger` | 70ms |
| `--stagger-loose` | 120ms |

Curves:

| Token | Curve | Use |
|---|---|---|
| `--ease-out` | `cubic-bezier(.2,0,0,1)` | arriving, answering a touch |
| `--ease-in` | `(.4,0,1,1)` | leaving; exits are shorter and quieter |
| `--ease-in-out` | `(.65,0,.35,1)` | moving between two resting places |
| `--ease-anticipate` | `(.5,−.45,.7,1)` | wind-up |
| `--ease-pop` | damped-spring `linear()`, 14.5% overshoot | pop-ins |
| `--ease-land` | spring, 8% overshoot | landings |
| `--ease-soft` | spring, 2% overshoot | lifts |

Every spring has a `cubic-bezier` fallback. Use CSS transitions for interactive state, because they can be interrupted. Use WAAPI or keyframes only for one-shot sequences. Every moving thing animates `transform` and `opacity` only.

### 4.1 Build a new game (about 20s real; the prototype compresses it to about 14s)

The build is driven by events, not by a clock. Each step fires when its data arrives. Durations are per element.

| When | What moves |
|---|---|
| Submit | The bar holds the idea (disabled, `--ink-2`). The Change key goes flat ("Building…"). Idea chips hide. The map shows the idea large in the centre (24/600, balanced, `--ink-1`) over "Planning it…" (`--ink-2`). Stage status: "Planning your game…", progress 4%. |
| +0.6s | The question card rises: `translateY(12px)`→0 over `--dur-pop` `--ease-pop`, opacity over 220ms. |
| Plan arrives (title, how to play, cast) | Title fades up into the top bar (220ms). The stage shows a title card: the name 34/600, then the how-to-play line 16px, each rising 8px over 320ms, staggered 120ms. The idea on the map fades and rises 6px (140ms ease-in). **Ghost pieces** appear: opacity plus scale 0.94→1, 220ms, staggered 40ms in reading order. |
| Backdrop arrives | Stage backdrop: opacity 0→1 over 400ms, scale 1.04→1 over 700ms `--ease-out`. The title card fades out (220ms). Then the backdrop's image flies to the world piece: `--dur-fly` 640ms, arc −40px, no rotation. |
| Each drawing arrives | (1) The character pops onto the stage at its spot: scale 0.6→1 plus opacity, 460ms `--ease-pop`, origin at its feet. (2) After a 520ms hold, a copy flies to its piece. It follows a quadratic Bézier arc (control point 110px above the higher end), sampled as 12 WAAPI keyframes, 640ms `cubic-bezier(.55,0,.3,1)`. Its rotation swings by `sin(πt)·−12°` and its scale lerps from stage size to figure size, plus `sin(πt)·0.12`. (3) Landing: the ghost turns solid instantly. The cap squashes to `scale(1.06,.92)`, then `(.98,1.03)` at 45%, then rest, over 300ms ease-out with the origin at the bottom. Chips show as blank pills. Arrivals are about 640ms apart in the prototype; in the real build they follow the drawings as they come. |
| Rules written | Lines draw in: `scaleX` 0→1 from the subject's end, 420ms `--ease-out`, staggered 90ms. Each arrowhead pops after its line (scale 0.6→1, 220ms). Labels pop at line delay + 260ms: scale 0.7→1 plus opacity, 460ms `--ease-pop`. Status: "Writing the rules…" 84%. |
| Chips | Text fades up 6px over 220ms, staggered 40ms per piece and 70ms per chip within a piece. Chips the kid answered stay as they are. |
| Start | Characters not on the first screen fade out (220ms ease-in). The game starts. The Play key becomes Restart. The stage ring and spark burst play. Version 1 enters at the top of Versions (opacity plus `translateY(-12px)` plus scale 0.96→1, 460ms `--ease-pop`). Idea chips pop in (`translateY(8px)` plus scale 0.9→1, 460ms `--ease-pop`, delay 120 + i×70ms). The bar empties and enables. |

The real build streams cells in, then does one 320ms re-arrange glide. If that happens, do it **between** "Each drawing" and "Rules written", while no lines exist yet.

### 4.2 Select a piece

| t | What moves |
|---|---|
| press | cap +6px, 70ms |
| release | cap −6px (lifted), 320ms `--ease-soft`. Ring, selected edge and lift shadow fade in (140/140/320ms). Its lines' strong strokes cross-fade (140ms). |
| +0 | The feet ring pops on the stage (460ms `--ease-pop`). The side panel switches to the character tab: the pane crossfades with a 6px rise, 220ms, children staggered 40ms. |
| +0 | **Aiming** (4.3) |

Deselecting reverses with quick durations: 140ms ease-in, and the tab leaves with scale 0.9 and fade over 140ms.

### 4.3 Aim a change

The aim pill appears: scale 0.6→1 plus opacity, 460ms `--ease-pop`. If it was already showing, it pulses (scale 0.94→1). At the same time, a copy of the piece's figure flies to the pill's mini slot: 460ms, arc −60px, −6° swing. The slot is hidden until the copy lands. The placeholder text changes instantly.

### 4.4 An edit lands (3–5s)

| t | What moves |
|---|---|
| 0 | Change key presses (70ms). Your words lift off: a pill-shaped words flyer (`--accent` face) dips 6px (anticipation, the first 18%), arcs 40px over, and shrinks to 0.3 into the bubble spot above the target. 620ms `cubic-bezier(.45,0,.3,1)`. |
| 0.62s | The speech bubble pops (460ms `--ease-pop`, origin at the tail). The piece goes **working** (dashed ring turning, figure breathing). Idea chips hide. Status shows "Changing **Jelly**…" plus progress (15% → 55% → 85% on server steps). Versions lock. |
| land | The bubble leaves (scale 0.9 plus fade, 140ms ease-in). Working ends. The **new chip enters first** (text rises from 14px, 460ms `--ease-pop`; flash `--good-soft` → sunken over 1.6s). The cap pulses (scale 1 → 1.06 at 35% → 1, 520ms `--ease-land`). Ten 6–8px sparks (ink and accent) burst 44px from the figure (520ms). The stage ring fades 0→1→0 (700ms). The new version enters at the top of Versions and the "Now" marker slides to it. The Versions tab count pops if the sheet is showing. New idea chips pop in. Status: "✓ Changed **Jelly**" for 2.6s, then back to the how-to-play line. |

### 4.5 Restore a version

| t | What moves |
|---|---|
| 0 | The "Now" marker slides (320ms `--ease-soft`). The row scrolls into view (smooth; instant under reduced motion). |
| 0 | Pieces not in that version become **added later** ghosts: the cap scales 1→0.9 and fades over 140ms ease-in, then comes back as a ghost (220ms fade). Their lines fade (140ms). Changed chips swap: the old text leaves upward (−14px, 140ms ease-in), the new text rises (+14px, 460ms `--ease-pop`, 60ms later). The piece the version was aimed at pulses (520ms). |
| 0 | The stage reloads that version: opacity 1 → 0.35 at 40% → 1, over 360ms. |
| 0 | The map banner pops in (460ms `--ease-pop`). |

Back to newest plays the reverse: ghosts pop back solid (scale 0.6→1, 460ms `--ease-pop`).

### 4.6 A chip appearing (anywhere)

Opacity 0→1 and `translateY(6px)`→0, 220ms `--ease-out`, staggered 70ms within a group. Idea chips use the pop version: also scale 0.9→1, `--ease-pop`, 460ms.

### 4.7 Map pan and zoom

The map layer is a single transform (`translate(pan) scale(fit × zoom)`). It changes over 320ms `--ease-in-out`.

- Zoom with Ctrl/⌘ + wheel, pinch, or +, −, 0 while the map has focus. The range is 0.6–1.5.
- A "Show everyone" `.key--sm` appears bottom-right only when zoom ≠ 1: rise 6px plus fade, 320ms `--ease-pop`.

---

## 5. Feedback without sound

Classrooms run muted. Sound is optional seasoning. Every acknowledgement is visual first and arrives within 100ms of the input.

1. **Every press moves the thing pressed** (the edge sinks) within one frame (70ms).
2. **Every change shows where it happened.** The changed piece pulses, the new chip flashes, and the stage ring flashes. Never use only a toast.
3. **Every wait shows what is happening and how far along it is.** The stage status names the step and the character, with a progress bar. The working piece shows a ring and the kid's own words in a bubble. Never use a spinner without words.
4. **A refusal is a nudge, not a block.** An empty Change shakes the field (320ms) and says what to do. A failed build puts "Didn't build. Try again?" in the status, in `--bad`, with a retry key, and the piece shakes once. Nothing turns red across the whole screen.
5. **Celebrate in proportion.** First start: ring plus 12 sparks. An edit: pulse plus 10 sparks. Everything else: nothing.
6. **Safety.** Nothing flashes more than 3 times a second. No full-screen flashes. Loops (breathing, the turning ring, the game's own idle sprites) stop under reduced motion.
7. **Optional sounds** (off by default in classroom mode, used only when the device isn't muted): a soft tick on press, a pop on land, a three-note rise on start. All of them are under 300ms.

---

## 6. Copy voice

Short, warm, plain, sentence case. Use the kid's words for things: "characters", "costumes", "sounds", "versions", "change". Don't use "sprite", "asset", "compile" or "node".

| Situation | Copy |
|---|---|
| Field, idle | "Change something…" |
| Field, aimed | "Change Jelly…" (the world piece: "Change the world…") |
| Empty submit | "Type a change, or tap an idea" |
| Idea row label | "Try next" |
| Building | "Planning your game…", "Painting the world…", "Drawing **Cream**… 5 of 9", "Writing the rules…", "Starting…" |
| Edit | "Changing **Jelly**…", "Checking it works…", "✓ Changed **Jelly**" |
| Restore | "You're looking at 11 min ago" / "Back to newest" |
| Versions empty | "Every change you make shows up here. Click one to go back to it." |
| Versions locked | "Wait for this change to finish" |
| Map empty | the kid's idea, then "Planning it…" |
| Question | "While I build it…" / "You choose" / "Just make it" / "Got it. Drawing it your way." |
| Line labels | "verb: effect" with arrow direction ("grabs: +1 berry", "bumps: −1 heart") |
| Roles | 3 words or fewer ("you, the hero", "floor 1 guard", "checkpoint") |
| Does chips | plain verbs, 3 words or fewer ("← → to steer", "lifts you a floor") |

Rules:

- One name per action through the whole flow: the key says Change, the result says "Changed".
- Errors say what happened and what to do. They don't apologise and they're never vague.
- No exclamation marks in the UI. The game can have them.
- No ALL CAPS labels. No meta strings joined with "·".

---

## 7. Accessibility

- **Contrast.**
  - Every token text/background pair is ≥ 4.5:1 in both themes (script: 0 failures).
  - All 772 rendered text elements in the prototype, across 5 states × 2 themes, measure ≥ 4.5:1; the lowest is 4.87.
  - Non-text parts are ≥ 3:1: lines 3.46 light / 3.68 dark, focus ≥ 4.1, the accent key's edge 3.84.
  - Rerun both scripts (`scripts/contrast-tokens.mjs`, `scripts/contrast-dom.cjs` in the scratchpad) whenever tokens change.
- **Focus.** Always a 3px `--focus` outline, offset 2 (4 on pieces), `--focus-on-device` on the bezel. Never removed, and never used for anything but focus.
- **Focus order.** Top bar (back, title, Share, More) → **map** (one tab stop) → change bar (aim ×, field, mic, Change, idea chips) → stage head (Play/Restart, Stop, Full screen) → question card (when open) → side panel tabs → the open pane (the sheet's keys, or the version list as one stop).
- **Keyboard path through the map.** Tab lands on the selected piece, or the last focused one (roving `tabindex`, starting at the hero).
  - Arrow keys move to the nearest piece in that direction (score = distance along + 2.2 × distance across, within a 90° cone).
  - Enter or Space selects (the piece is a toggle button with `aria-pressed`).
  - Escape deselects and keeps focus on the piece. `+` / `−` / `0` zoom. `/` jumps to the change field.
- **Versions keyboard.** A `role="listbox"` with `aria-activedescendant`. Arrow keys move the cursor and Enter goes back to that version.
- **Screen readers.**
  - Each piece has `aria-describedby` text: role, all its does chips, and its relationships in words ("Cream bumps Jelly: −1 heart"), so lines are never visual-only.
  - Status and progress are in an `aria-live="polite"` region. The question card is a labelled group. The side tabs use `role=tablist`.
- **Reduced motion** (`prefers-reduced-motion` or the teacher's `data-motion="reduce"`):
  - The theme zeroes travel distances, springs and loops, and keeps short fades (180ms), so changes are still noticed.
  - Flights become a fade-in at the destination. Lines fade instead of drawing. Squash and pulse become nothing; the chip flash stays.
- **Touch.** Targets are ≥ 48px on coarse pointers, with no hover-only or drag-only actions.
- **Reading.** Lexend (designed to reduce visual stress), at least 13px anywhere, 15px body, line length capped by layout, `text-wrap: balance` on headings and `pretty` on version words.

---

## 8. Weak-GPU budget (a $250 Chromebook)

- Animate `transform` and `opacity` only. Shadows are static: a lifted piece fades in a pre-drawn shadow layer. Backgrounds and colours switch instantly.
- `will-change: transform` only on flyers while they're flying, then remove the element.
- No backdrop-filter. No filter animations. No animated gradients. No `transition: all`. No layout properties in transitions.
- At most about 12 simultaneous WAAPI animations during the build's busiest moment. Flights overlap by about 120ms at most.
- Lines are HTML strips (composited) or SVG with opacity-only animation.
- The stage canvas is the expensive layer. Nothing animates on top of it except the ring (opacity) and the feet ring (transform).
- Test: Chrome DevTools at 4× CPU throttle at 1366×768 should hold 60fps through a replayed build (Performance panel: no long frames over 16ms during flights).

---

## 9. What to delete from the old look

- **The Scratch palette tokens in `styles.css`**: `--motion-primary`, `--motion-tertiary`, `--looks-secondary(-dark)`, `--looks-transparent`, `--looks-light-transparent`, `--sound-*`, `--data-primary`, `--extensions-*`, `--ui-primary/secondary/tertiary`, `--ui-modal-overlay` (sky blue at 90%), `--menu-bar`, `--drop-highlight`, `--text-primary`, `--radius-*` ×1.47, `--raise` / `--float`. Replace them with `theme.css` names.
- **Helvetica.** Use `--font-ui` (Lexend, self-hosted woff2, OFL).
- **The purple menu bar and its File/Edit dropdowns.** See 2.5.
- **The Code / Costumes / Sounds tabs as the main navigation** (`.gui-tabs`). Costumes and sounds move to the sheet, and code moves behind Look inside.
- **Blockly as the main area.** It stays as the Look inside view. Restyle its chrome with the tokens; the block colours can stay inside it.
- **The sprite selector grid**: dashed-border tiles, the round slide-up ActionMenu "add" buttons, the stage selector column, and the x / y / size / direction-dial info row (that belongs in Look inside).
- **The small/large stage toggle.** The stage size follows the window.
- **The green flag and red stop icons.** Use Play/Restart and Stop keys on the bezel.
- **The MakingGame overlay over the stage.** The build now happens across the stage, the map and the side panel.
- **WishBox under the stage.** The change bar goes under the map.
- **The `.sheet` overlay on the map.** It moves to the side panel tab (3.6).
- **The Best/Efficient switch, spend meter and art-style knob in the top bar.**
- **Scratch's soft-square buttons with no edge, and the blue-tinted modal overlay.**

---

## 10. Outside critique: what changed because of it

An outside judge was shown only the screenshots and the brief. Its 10 points, and what I did with them:

| Judge point | Decision |
|---|---|
| The sheet covers the selected character's own lines; 1024 clips | **Taken.** The sheet moves to a side-panel tab under the stage (3.6). |
| The map and stage don't connect | **Taken.** Feet ring on the stage; click a sprite to select its piece (3.5). |
| Yellow overloaded; dark mode all yellow; two blues | **Taken.** Yellow only for actions; selection is ink/chalk; working is ink; focus stays the one blue (3.1, tokens). |
| Press states too subtle | **Taken.** 5px edge, full sink, spring release (3.1). |
| Words vanish during an edit; chip overwritten | **Taken.** Speech bubble; the new chip is added first; status in 2 places (3.4, 4.4). |
| Questions ask about decided things | **Taken.** Only undecided things; answers become chips (3.8). |
| Going back is silent; holes in the map | **Taken.** Map banner, "added later" ghosts, the changed piece pulses (4.5). |
| Lines have no direction; labels crowd the hub | **Taken.** Arrowheads; labels biased away from the hub (3.2). |
| Opens on a dead map; filler copy; grey Change looks broken | **Taken.** The idea shows large; filler cut; Change stays pressable and shakes when empty (3.3, 4.1). |
| Drawings too small; all cards the same weight | **Taken.** Figures stand on the cards and rise above them; the hero and boss are bigger; chips capped with "+n" (3.2). |
| Reveal chips only on select | **Not taken.** The brief makes chips part of every piece. |
| Let the kid play the hero before the build finishes | **Not taken.** There's no code to run until the rules are written. |
| The world as the map's backdrop | **Not taken.** Art behind lines hurts legibility. It stays a piece, styled as a place. |
| Add a mic | **Taken**, with a teacher off switch. |

The prototype already shows the token-level fixes (selection, edge depth, working colour). The structural ones are specified here and not yet in the prototype: the sheet tab, bubble, arrows, feet ring, figurines, banner and question chips.
