# Stock Tooling — Stitch Product and Screen Brief

## Purpose of this document

Use this document as the source brief for generating a reference design in Stitch. The result is a design exploration, not production code and not a replacement for the product rules in `PROJECT.md` or the system rules in `ARCHITECTURE.md`.

Stitch should choose a coherent visual direction while preserving every operational, accessibility, role, and responsive constraint below. Do not copy the current preview literally. Improve hierarchy, scanability, touch use, and workflow clarity.

## Product summary

Stock Tooling is an invitation-only inventory and costing web application for small food and beverage businesses in Malaysia. A business can operate multiple shops. Each shop owns independent stock records, balances, receipts, stocktakes, and costs.

The system helps a shop team answer five daily questions:

1. What stock do we currently have?
2. What did we receive and what did it cost?
3. Is the physical count different from the recorded balance?
4. Which ingredients are low or out of stock?
5. How much does one drink or food item cost based on current stock costs?

The primary users are micro-business owners and shop staff working quickly on phones and tablets. Administration must remain fully usable on desktop.

## Current product boundary

### Foundation — implemented product scope

- Invitation-only identity and access.
- Organizations, shops, roles, and multi-shop staff assignments.
- Shop-owned stock catalog.
- Exact inventory balances and movement history.
- Pack-aware receiving and weighted-average costs.
- Independent stock cloning between shops.
- Full and cycle stocktakes.
- Derived `negative`, `out`, `low`, and `ok` stock states.
- Read-only direct and yield-based cost calculator.
- Dark, light, and system themes.

The implementation exists, but the latest authenticated flows still require final live-provider and end-to-end certification. Stitch should design the intended product experience, not provider-setup screens as the primary experience.

### Phase 2 — proposed design scope

Phase 2 is not implemented or architecture-approved yet. Treat these screens as concept exploration:

- Prepared ingredients such as brewed tea and sugar syrup.
- Preparation formulas and expected yields.
- Production batches that consume raw stock and create prepared stock.
- Yield loss and waste capture.
- Saved products and recipes.
- Recipes using both raw and prepared ingredients.
- Live product cost based on current weighted ingredient costs.

### Explicitly later — do not mix into the main design

- Point of sale.
- Offline sales.
- Expiry and lot tracking.
- Reports and analytics.
- Persistent notifications.
- Automatic synchronization of cloned stock records.

## Roles and permissions

| Capability                                 | Owner | Assigned manager | Assigned staff |
| ------------------------------------------ | ----: | ---------------: | -------------: |
| Access every organization shop             |   Yes |               No |             No |
| Manage shops, invitations, and assignments |   Yes |               No |             No |
| Manage catalog in assigned shops           |   Yes |              Yes |             No |
| Receive and post stock                     |   Yes |              Yes |            Yes |
| Clone or archive stock items               |   Yes |              Yes |             No |
| Enter stocktake counts                     |   Yes |              Yes |            Yes |
| Finalize stocktakes                        |   Yes |              Yes |             No |
| View stock and use calculator              |   Yes |              Yes |            Yes |

Never show a forbidden primary action and rely only on an error after selection. Hide or clearly disable actions according to the current role, with a concise explanation where useful.

## Information architecture

### Organization level

- Shops
- Staff assignments
- Invitations
- Organization switcher for users belonging to multiple organizations
- Account and theme controls

### Selected-shop level

- Overview
- Stock
- Receive
- Stocktake
- Calculator
- Movements

The selected organization and shop must always be unambiguous. A remembered shop is only a convenience; the current page is authoritative.

### Navigation model

On mobile and tablet, prioritize a bottom navigation with:

1. Overview
2. Stock
3. Receive
4. Count
5. Calculator

Put less frequent organization and administration actions behind a clear account/settings entry. On desktop, use a collapsible sidebar and retain the same terminology and order.

## Screen inventory

### A. Access and onboarding

#### 1. Sign in

**Job:** Let an existing verified user enter the application.

**Content and actions:**

- Email.
- Password.
- Sign in.
- Link to create an identity for an invited user.
- Provider-unavailable state that clearly explains configuration is incomplete.
- Invalid credentials and field-level validation.

#### 2. Create invited identity

**Job:** Let a new invited person create an authentication identity without granting application access prematurely.

**Content and actions:**

- Name.
- Invited email.
- Password.
- Create identity.
- Email-verification instruction.
- Clear next step: verify, sign in, then accept invitation.

#### 3. Accept invitation

**Job:** Bind a verified identity to the application membership and assigned shops.

**Content and actions:**

- Invitation token or invitation-link context.
- Organization name.
- Role.
- Assigned shops.
- Accept invitation.
- Expired, used, wrong-email, invalid, and success states.

#### 4. No access

**Job:** Explain that authentication succeeded but no valid application membership exists.

**Content and actions:**

- Plain-language reason.
- Enter invitation token.
- Sign out.
- Contact-owner guidance.

### B. Organization administration

#### 5. Organization and shop selector

**Job:** Let multi-organization owners choose the organization they are administering, then enter a shop.

**Content and actions:**

- Current organization control.
- Shop cards with name, time zone, stock health summary, and last activity.
- Create shop for owners.
- Clear empty state for the first shop.

#### 6. Create or edit shop

**Job:** Maintain shop identity and operational time zone.

**Content and actions:**

- Shop name.
- Time zone, defaulting to `Asia/Kuala_Lumpur`.
- Save.
- Archive only when business rules allow it.

#### 7. Staff assignments

**Job:** Assign a manager or staff member to zero, one, or many shops.

**Content and actions:**

- Member list with email, role, and assigned shops.
- Member selector.
- Multi-shop checkbox group.
- Replace complete assignment set on save.
- Owner membership shown as organization-wide and not editable as an ordinary assignment.

#### 8. Invitations

**Job:** Invite a person with a role and optional shop assignments.

**Content and actions:**

- Invitee email.
- Manager or staff role.
- Zero-to-many shop checkbox group.
- Create invitation.
- Single-use token shown once with a prominent copy action.
- Existing invitations with role, shops, expiry, accepted/unused state.

### C. Shop operations

#### 9. Shop overview

**Job:** Show what needs attention and provide the fastest paths into daily work.

**Content and actions:**

- Selected shop identity.
- Stock health totals: low, out, okay; reserve negative for future sale behavior.
- Total active stock items.
- Recent receipts and stock movements.
- Draft receipts and stocktakes requiring action.
- Primary actions: receive stock, start stocktake, use calculator.
- Avoid vanity charts. Every summary must lead to an operational list.

#### 10. Stock catalog

**Job:** Find, scan, and maintain ingredients in the selected shop.

**Content and actions:**

- Search.
- Status filters: all, low, out, okay, archived.
- Stock item name and optional SKU.
- Current quantity with unit.
- Current weighted unit cost or `Incomplete cost`.
- Low-stock threshold and status.
- Add stock item for owner/manager.
- Mobile cards and desktop table must carry equivalent information.

#### 11. Create stock item

**Job:** Add a new shop-owned ingredient.

**Content and actions:**

- Name.
- Optional SKU and description.
- Dimension: mass, volume, or count.
- Preferred display unit.
- Optional low-stock threshold.
- Save.
- Explain that quantity is added through receiving or an approved opening movement, not by silently editing balance.

#### 12. Stock item detail

**Job:** Understand one ingredient's current position and history.

**Content and actions:**

- Name, SKU, description, status.
- Current quantity.
- Inventory value.
- Weighted average cost.
- Preferred unit and threshold.
- Recent movements with source, delta, cost, actor, and time.
- Edit and archive for owner/manager.
- Clone to another shop for owner/manager only.
- Receive this item shortcut.

#### 13. Clone stock item

**Job:** Create an independent catalog item in another shop without copying history.

**Content and actions:**

- Source item summary.
- Destination shop.
- Metadata that will be copied.
- Optional current opening quantity in the destination.
- Unit.
- Suggested source average cost, visibly labelled as a suggestion.
- Explicit cost confirmation.
- Warning that future edits and balances do not synchronize.
- Duplicate-family destination state recommending the existing item.

#### 14. Inventory movements

**Job:** Audit why balances changed.

**Content and actions:**

- Date and time.
- Stock item.
- Source type: receipt, stocktake, clone opening, correction, or seed.
- Quantity delta.
- Inventory-value delta.
- Unit-cost snapshot.
- Actor.
- Filters by date, item, and source.
- Movement facts are immutable; corrections are new compensating entries.

### D. Receiving

#### 15. Receipt list

**Job:** Find draft and posted stock receipts.

**Content and actions:**

- Supplier.
- Reference.
- Received date.
- Draft or posted state.
- Total line count and total value.
- Create receipt.
- Status and date filters.

#### 16. Create or edit receipt

**Job:** Capture one delivery using the supplier's pack units.

**Content and actions:**

- Supplier, reference, notes, received date/time.
- One or more receipt lines.
- Stock item.
- Pack count.
- Amount per pack.
- Compatible unit.
- Price per pack in MYR.
- Calculated normalized quantity and total line value.
- Add/remove line.
- Save draft.
- Strong summary before posting.

#### 17. Receipt detail and post confirmation

**Job:** Review a receipt and atomically add its stock.

**Content and actions:**

- Immutable entered pack snapshots.
- Normalized quantities.
- Line totals and receipt total.
- Draft edit/delete actions.
- Post receipt confirmation.
- Posted state with inventory transaction link.
- Idempotent retry should not look like a duplicate success.

### E. Stocktakes

#### 18. Stocktake list

**Job:** Find counts in progress and completed counts.

**Content and actions:**

- Full or cycle type.
- Counted date/time.
- Draft or finalized state.
- Variance summary.
- Start full stocktake.
- Start cycle stocktake.

#### 19. Start stocktake

**Job:** Capture physical quantities for all active items or an explicit subset.

**Content and actions:**

- Full or cycle choice.
- Reason and counted time.
- Full count automatically includes every active item.
- Cycle count lets the user select items.
- Expected quantity shown as context.
- Counted quantity and correct display unit.
- Optional explicit inventory value when current cost is unknown.
- Efficient numeric entry and next-field behavior for tablets.

#### 20. Stocktake review and finalize

**Job:** Review variances and post one atomic adjustment.

**Content and actions:**

- Item-by-item expected, counted, and variance values.
- Positive, negative, and zero variance styling that does not rely on color alone.
- Total variance value when known.
- Staff can update counts but cannot finalize.
- Owner/manager finalization confirmation.
- Stale-count state requiring refresh or recount when stock changed after counting.
- Finalized immutable state with transaction link.

### F. Costing

#### 21. Scratch cost calculator

**Job:** Calculate a one-off product cost using current stock costs without saving a recipe or changing inventory.

**Content and actions:**

- Selected shop and clear `Read-only` label.
- Add direct ingredient line.
- Add transient yield-conversion line.
- Ingredient selector using active stock items.
- Quantity and unit inputs.
- Per-line cost.
- Known subtotal.
- Final total when every cost is known.
- `Incomplete cost` when any ingredient cost is unknown; RM0 remains a valid known cost.
- Remove and reorder lines.
- No save, consume, or post-stock action in Foundation.

## Phase 2 concept screens

Keep these visually connected to Foundation, but label them as future concepts.

#### 22. Prepared ingredient catalog

List brewed tea, sugar syrup, cooked pearls, and similar prepared stock with current quantity, unit, average cost, last batch, and low-stock state.

#### 23. Preparation formula detail

Define the prepared output and raw inputs, expected output yield, compatible units, estimated cost, and expected loss. Show a clear distinction between the reusable formula and an actual production batch.

#### 24. Record production batch

Select a preparation formula, enter actual raw quantities, actual output, waste, date/time, and operator. Preview the raw-stock consumption and prepared-stock creation before posting atomically.

#### 25. Product and recipe catalog

List sellable products with category, serving size, current estimated cost, incomplete-cost status, and last recipe update.

#### 26. Recipe builder

Build a product from direct stock ingredients and prepared ingredients. Support quantities, units, variants, optional toppings, per-line costs, and current total cost. Keep saved recipe definition separate from inventory consumption.

#### 27. Product cost detail

Show current ingredient breakdown, preparation dependencies, known subtotal, incomplete inputs, total cost, selling-price reference, and margin simulation. Margin is advisory until POS exists.

## Essential flows for the prototype

### Flow 1 — First owner setup

Sign in → accept owner invitation → create first shop → add first stock item → enter shop overview.

### Flow 2 — Receive stock

Overview → Receive → New receipt → add pack-aware lines → review → post → item balance and weighted cost update.

### Flow 3 — Clone into another shop

Stock item detail → Clone → choose destination → enter destination opening quantity → explicitly confirm cost → open independent destination item.

### Flow 4 — Count stock

Overview → Start stocktake → enter counts → review variances → manager finalizes → open immutable movement history.

### Flow 5 — Calculate one boba tea

Calculator → add direct creamer → add sugar-to-syrup yield line → add tea-leaf-to-brewed-tea yield line → view exact RM0.86 known subtotal.

## Boba fixture for realistic designs

Use this data consistently in calculator and future preparation screens:

| Ingredient        |     Stock cost | Usage or yield                                 |             Calculated cost |
| ----------------- | -------------: | ---------------------------------------------- | --------------------------: |
| Creamer           |  RM6.00 per kg | Use 20 g                                       |                      RM0.12 |
| Cane sugar        |  RM6.00 per kg | 1 kg produces 500 ml syrup; use 40 ml          |                      RM0.48 |
| Red tea leaves    | RM26.00 per kg | 100 g produces 3,000 ml brewed tea; use 300 ml |                      RM0.26 |
| Brown sugar syrup | RM20.00 per kg | Usage not specified                            | Exclude from known subtotal |

Known subtotal: **RM0.86**.

Do not invent a brown-sugar-syrup quantity to force a completed total.

## Required screen states

Every major workflow should demonstrate the relevant states instead of only the ideal populated state:

- Loading or skeleton.
- First-use empty state with one clear action.
- Populated typical state.
- Long names and dense lists.
- Field validation.
- Permission-restricted state.
- Provider unavailable.
- Signed out.
- No application access.
- Save/post in progress.
- Success with a link to the created record.
- Idempotent retry result.
- Unknown cost versus valid RM0 cost.
- Low, out, okay, and future negative stock status.
- Stale stocktake conflict.
- Archived record.
- Network or server failure that preserves entered form data.

## Responsive requirements

Design all priority screens at:

- Mobile: `390 × 844`.
- Tablet: `820 × 1180`.
- Desktop: `1440 × 900`.

Rules:

- Mobile and tablet are the primary operational devices.
- Desktop remains fully functional for operations and administration.
- Minimum interactive target is 44 × 44 px.
- Do not allow horizontal page overflow.
- Replace desktop tables with information-equivalent cards on narrow screens.
- Keep primary submit actions reachable during long tablet forms.
- Respect safe areas around fixed bottom navigation.
- Keep numeric entry fast and obvious.
- Preserve visible keyboard focus and logical tab order.
- Dialogs must have accessible names, initial focus, Escape close, and focus restoration.
- Support reduced motion.

## Visual guardrails

Stitch may choose the creative direction, palette character, typography personality, elevation philosophy, and component expression within these constraints:

- Dark mode is the default.
- Light and system themes are available.
- Operational clarity outranks decoration.
- The interface should feel calm, precise, modern, and trustworthy rather than corporate or enterprise-heavy.
- Use strong hierarchy and restrained density suitable for quick shop-floor work.
- Avoid generic dashboard grids filled with decorative metrics.
- Avoid excessive gradients, glass effects, glowing borders, and floating cards.
- Avoid tiny text, low-contrast muted text, and color-only statuses.
- Avoid permanent confirmation dialogs for reversible edits; use dialogs for destructive or posting/finalization boundaries.
- Use familiar icons with visible text labels for primary navigation.
- Use MYR formatting and `en-MY` language.
- Default operational time zone is `Asia/Kuala_Lumpur`.

## Product rules the design must communicate

- Shop context is always explicit.
- Organization context is selectable for multi-organization users.
- Each cloned item becomes independent in the destination shop.
- Posted receipts and finalized stocktakes are immutable.
- Corrections create new movements; history is never silently edited.
- Stocktake finalization may reject the entire count if stock changed during counting.
- Unknown cost is not RM0.
- The Foundation calculator is read-only and does not consume stock.
- Phase 2 preparation formulas are not the same thing as production batches.
- Phase 2 saved recipes calculate cost but do not automatically imply a sale or stock movement.

## Requested Stitch output

Create a coherent reference project containing:

1. A compact design-system page with color, typography, spacing, shapes, form controls, buttons, status treatments, cards, tables, mobile navigation, desktop navigation, dialogs, and feedback states.
2. High-fidelity responsive designs for screens 5, 9, 10, 12, 16, 20, and 21.
3. Supporting screens for the remaining Foundation flow so the prototype can navigate end to end.
4. A separate future-concept section for screens 22–27.
5. Clickable prototypes for the five essential flows.
6. Annotations for role visibility, responsive transformations, empty/error states, and immutable posting boundaries.

Do not generate POS, offline sales, expiry, reports, or notification-center screens as if they are part of Foundation.
