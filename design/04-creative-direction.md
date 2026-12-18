# Creative direction

## Product personality

Steady, practical and humane. The interface should feel like a reliable dispatch desk: human consequences are clear, while work stays orderly and unemotional. Avoid rescue imagery, urgency theatrics and false scale claims.

## Directions considered

| Direction | Fit | Distinctiveness | Feasibility | A11y risk | Decision |
|---|---:|---:|---:|---:|---|
| **Field ledger** — paper-like operational register, teal state ink, fabric-fold motif | 5 | 5 | 5 | 4 | Pick: connects humanitarian record-keeping and tangible supplies without looking like a generic admin theme |
| Command centre — dark map canvas, high-contrast route overlays | 3 | 4 | 3 | 2 | Lost: implies live routing/vehicle tracking not supplied by backend; high colour and contrast burden |
| Warm editorial — large serif storytelling, wide imagery | 4 | 4 | 3 | 4 | Lost: suitable only for public landing; weak for dense stock and delivery work |

## Chosen system

- **Structure:** calm aligned ledger rows and compact, well-labelled operational summaries (seed-001, seed-009).
- **Typography:** Geist/Inter-like sans for UI; tabular numerals for quantity and date comparisons (seed-008). No oversized display headings in workspace.
- **Palette:** specified primary teal `#0F766E`, dark teal `#115E59`, warm accent `#E98A46`, neutral off-white surfaces. Semantic colour appears as a badge plus text/icon, never colour alone.
- **Material:** one signature element: a small folded-fabric mark whose fold becomes a location pin/connection dot. It appears in the logo and as a subtle route node motif; no fabric texture backgrounds.
- **Density:** moderate; information is aligned and grouped, not enclosed in a stack of rounded cards.
- **Motion:** short state transitions only; no decorative parallax or endless pulses. Reduced-motion disables nonessential motion.
- **Voice:** clear, warm, brief. Buttons use verb + object (“Create request”, “Accept allocation”). Errors say what changed and what to do next. No routine exclamation marks.

## Default suspects and rationale

- Teal used for primary actions because user requires the brand colour; state colours remain semantic and distinct.
- Cards used only for summaries/tasks where comparison by row is less useful; tables/list rows carry the dense work.
- The request destination picker may use OpenStreetMap attribution and a modest custom destination marker. Do not show provider/source markers or route geometry without coordinates from the API; never show ETAs.
- Graph visualizes backend allocation records only; node movement cannot mutate a request.
