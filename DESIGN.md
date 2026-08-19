# Interface direction

## Operational ledger prototype

The prototype treats stock position as the primary interface, not a supporting dashboard metric. It is a bounded refinement of the incumbent dark-first application rather than a rebrand.

- Audience: food and beverage teams working on phones and tablets around stock rooms, with managers also reviewing on desktop.
- Primary state change: a physical delivery becomes an exact, reviewable stock movement in one authoritative shop.
- Hierarchy: shop context, items needing attention, current quantity, then immutable activity.
- Signature interaction: receiving shows the entered pack equation and resulting receipt value before review.
- Visual system: graphite canvas and raised surfaces, a peach operational accent, semantic red/amber/green status colours, tabular quantities, flat borders, and sparse elevation.
- Density: compact lists on desktop and touch-sized rows on mobile without changing the information available.
- Scope: `/foundation-preview`, including shop selection, overview, stock list/detail, receiving, stocktake review, and the existing scratch calculator.
- Navigation: retain the floating inset mobile bar as an intentional adaptation of the approved reference; use five equally weighted operational destinations.
- Navigation active state: both themes use a raised neutral surface with a filled primary-colour icon and label; dark mode steps up to a brighter graphite surface with a subtle inner border.
- Floating chrome: the mobile bottom bar uses the same translucent canvas and 18px backdrop blur as the sticky top bar.
- Theme control: one tap switches directly between the resolved dark and light themes, including when an older saved preference uses system mode.
- Action colour: white is reserved for the primary operational action, peach for text actions and small contextual markers, and semantic colours for explicitly labelled state.
- Calculator surface: use the same neutral surface hierarchy as receipt entry; its panel, icon, and persistence label do not use the peach accent.

The approved seven-screen graphite mobile reference supplied on 19 August 2026 is the visual source of truth. Shop selection and stocktake review follow its hierarchy while adapting layout across phone, tablet, and desktop widths.

### Dark palette

| Role                      | Value     |
| ------------------------- | --------- |
| Canvas                    | `#111214` |
| Raised surface/navigation | `#17181A` |
| Borders and dividers      | `#35373A` |
| Primary text              | `#F4F4F2` |
| Secondary text            | `#B7B8BA` |
| Tertiary text             | `#85878B` |
| Primary accent            | `#FFD5AB` |
| Out/error                 | `#FF6B5B` |
| Low/warning               | `#F4A62A` |
| Okay/success              | `#72B36A` |

The prototype uses labelled fixture data and never reads or writes application records. Approval is required before its patterns replace production route surfaces.

### Light palette

Light mode is a paper-and-graphite inversion of the dark system. It keeps the peach family for secondary emphasis instead of introducing a separate green accent.

Editable controls use white in light mode so they do not resemble disabled grey surfaces. In dark mode, nested work areas use a medium graphite and their editable controls step one shade brighter.

Destructive actions use the semantic red fill in both themes. Archive, delete, and remove-line controls share the same danger treatment; red is not used for ordinary secondary actions.

| Role                      | Value     |
| ------------------------- | --------- |
| Canvas                    | `#F1F0EC` |
| Surface                   | `#FBFAF7` |
| Raised surface/navigation | `#E7E5DF` |
| Borders and dividers      | `#C8C5BD` |
| Primary text              | `#202124` |
| Secondary text            | `#55585D` |
| Tertiary text             | `#686B70` |
| Peach-family accent       | `#8A4F1E` |
