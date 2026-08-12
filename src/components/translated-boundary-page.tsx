import { randomUUID } from "node:crypto";
import { getTranslations } from "next-intl/server";
import { AuthenticatedControls } from "@/components/authenticated-controls";
import { BoundaryPage, type BoundaryCard } from "@/components/boundary-page";
import { FoundationActionForm, type FoundationFormKind } from "@/components/foundation-action-form";
import {
	InvitationAcceptanceForm,
	InvitationIdentityForm,
	SignInForm,
} from "@/components/auth-forms";
import { ResponsiveRecords, SetupState, Surface } from "@/components/page-layout";
import { ScratchCalculator } from "@/modules/costing/ui/scratch-calculator";
import type { InventoryDimension } from "@/modules/catalog/domain/units";
import {
	loadOperationalRoute,
	loadOrganizationRoute,
	type OperationalRoute,
} from "@/platform/web/foundation-view-models";
import { resolveAuthenticatedRequest } from "@/platform/auth/request-boundary";

export type BoundaryPageKey =
	| "signIn"
	| "noAccess"
	| "onboarding"
	| "shops"
	| "assignments"
	| "invitations"
	| "overview"
	| "catalog"
	| "item"
	| "clone"
	| "movements"
	| "receiving"
	| "receiptNew"
	| "receiptDetail"
	| "stocktakes"
	| "stocktakeDetail"
	| "calculator";

export async function TranslatedBoundaryPage( {
	pageKey,
	shopId,
	entityId,
	actionHref,
}: Readonly<{
	pageKey: BoundaryPageKey;
	shopId?: string;
	entityId?: string;
	actionHref?: string;
}> ) {
	const t = await getTranslations( `pages.${pageKey}` );
	const common = await getTranslations( "common" );
	const web = await getTranslations( "web" );
	const operationalRoutes = new Set<BoundaryPageKey>( [
		"overview",
		"catalog",
		"item",
		"clone",
		"movements",
		"receiving",
		"receiptNew",
		"receiptDetail",
		"stocktakes",
		"stocktakeDetail",
		"calculator",
	] );
	const organizationRoutes = new Set<BoundaryPageKey>( ["shops", "assignments", "invitations"] );
	const boundaryRequest = ["signIn", "onboarding", "noAccess"].includes( pageKey )
		? await resolveAuthenticatedRequest()
		: null;
	const viewModel =
		shopId && operationalRoutes.has( pageKey )
			? await loadOperationalRoute( pageKey as OperationalRoute, shopId, entityId )
			: organizationRoutes.has( pageKey )
				? await loadOrganizationRoute( pageKey as "shops" | "assignments" | "invitations" )
				: null;

	if ( pageKey === "signIn" ) {
		return (
			<div className="page-stack">
				<BoundaryPage
					eyebrow={t( "eyebrow" )}
					title={t( "title" )}
					description={t( "description" )}
					cards={t.raw( "cards" ) as readonly BoundaryCard[]}
					sectionTitle={t( "sectionTitle" )}
					sectionDescription={t( "sectionDescription" )}
					setupTitle={common( "providerSetup" )}
					setupDescription={common( "providerDescription" )}
					showSetup={boundaryRequest?.status === "provider_unconfigured"}
				/>
				<Surface title={web( "signInTitle" )} description={web( "signInDescription" )}>
					<SignInForm
						labels={{
							email: web( "email" ),
							password: web( "password" ),
							submit: web( "signIn" ),
							providerUnconfigured: web( "providerUnconfigured" ),
							invalidCredentials: web( "invalidCredentials" ),
							signInFailed: web( "signInFailed" ),
						}}
					/>
				</Surface>
			</div>
		);
	}

	if ( pageKey === "onboarding" ) {
		return (
			<div className="page-stack">
				<BoundaryPage
					eyebrow={t( "eyebrow" )}
					title={t( "title" )}
					description={t( "description" )}
					cards={t.raw( "cards" ) as readonly BoundaryCard[]}
					sectionTitle={t( "sectionTitle" )}
					sectionDescription={t( "sectionDescription" )}
					setupTitle={common( "providerSetup" )}
					setupDescription={common( "providerDescription" )}
					showSetup={boundaryRequest?.status === "provider_unconfigured"}
				/>
				<Surface title={web( "acceptTitle" )} description={web( "acceptDescription" )}>
					<InvitationAcceptanceForm
						labels={{
							token: web( "token" ),
							submit: web( "accept" ),
							invalidInvitation: web( "invalidInvitation" ),
							invitationFailed: web( "invitationFailed" ),
						}}
					/>
				</Surface>
				<Surface title={web( "identityTitle" )} description={web( "identityDescription" )}>
					<InvitationIdentityForm
						labels={{
							name: web( "name" ),
							email: web( "email" ),
							password: web( "password" ),
							submit: web( "createIdentity" ),
							providerUnconfigured: web( "providerUnconfigured" ),
							invalidRegistration: web( "invalidRegistration" ),
							registrationFailed: web( "registrationFailed" ),
							registrationPending: web( "registrationPending" ),
						}}
					/>
				</Surface>
			</div>
		);
	}

	const boundary = (
		<BoundaryPage
			eyebrow={t( "eyebrow" )}
			title={t( "title" )}
			description={t( "description" )}
			shopContext={shopId ? common( "shopContext", { shopId: shopId.slice( 0, 8 ) } ) : undefined}
			cards={t.raw( "cards" ) as readonly BoundaryCard[]}
			sectionTitle={t( "sectionTitle" )}
			sectionDescription={t( "sectionDescription" )}
			setupTitle={common( "providerSetup" )}
			setupDescription={common( "providerDescription" )}
			showSetup={
				boundaryRequest
					? boundaryRequest.status === "provider_unconfigured"
					: !viewModel || viewModel.status === "provider_unconfigured"
			}
			action={actionHref ? { href: actionHref, label: t( "action" ) } : undefined}
		/>
	);

	if ( !viewModel ) return boundary;

	if ( viewModel.status !== "ready" ) {
		return (
			<div className="page-stack">
				{boundary}
				{viewModel.status !== "provider_unconfigured" ? (
					<SetupState
						title={web(
							viewModel.status === "signed_out"
								? "signedOut"
								: viewModel.status === "no_access"
									? "noAccess"
									: "providerUnconfigured",
						)}
						description={web( "requestBoundaryDescription" )}
						actionHref="/sign-in"
						actionLabel={web( "goToSignIn" )}
					/>
				) : null}
			</div>
		);
	}

	const formKind = formKindFor( pageKey, viewModel.role );
	const labels = {
		formTitle: web( "formTitle" ),
		name: web( "name" ),
		email: web( "email" ),
		role: web( "role" ),
		manager: web( "manager" ),
		staff: web( "staff" ),
		membership: web( "membership" ),
		shop: web( "shop" ),
		shops: web( "shops" ),
		item: web( "item" ),
		sku: web( "sku" ),
		description: web( "description" ),
		dimension: web( "dimension" ),
		mass: web( "mass" ),
		volume: web( "volume" ),
		count: web( "count" ),
		cycle: web( "cycle" ),
		full: web( "full" ),
		unit: web( "unit" ),
		threshold: web( "threshold" ),
		supplier: web( "supplier" ),
		reference: web( "reference" ),
		notes: web( "notes" ),
		receivedAt: web( "receivedAt" ),
		packCount: web( "packCount" ),
		amountPerPack: web( "amountPerPack" ),
		pricePerPack: web( "pricePerPack" ),
		openingQuantity: web( "openingQuantity" ),
		totalCost: web( "totalCost" ),
		confirmCost: web( "confirmCost" ),
		reason: web( "reason" ),
		countedAt: web( "countedAt" ),
		countedQuantity: web( "countedQuantity" ),
		explicitInventoryValue: web( "explicitInventoryValue" ),
		confirmValuation: web( "confirmValuation" ),
		submit: web( "submit" ),
		post: web( "post" ),
		archive: web( "archive" ),
		delete: web( "delete" ),
		finalize: web( "finalize" ),
		saved: web( "saved" ),
		posted: web( "posted" ),
		archived: web( "archived" ),
		deleted: web( "deleted" ),
		cloned: web( "cloned" ),
		finalized: web( "finalized" ),
		invitationCreated: web( "invitationCreated" ),
		failed: web( "failed" ),
		rawToken: web( "rawToken" ),
		openResult: web( "openResult" ),
	};

	return (
		<div className="page-stack">
			<AuthenticatedControls
				currentShopId={shopId}
				shops={viewModel.shops.map( ( shop ) => ( {
					id: shop.id,
					name: shop.name,
					href: `/shops/${shop.id}`,
				} ) )}
			/>
			{boundary}
			{pageKey === "calculator" ? (
				<ScratchCalculator
					items={viewModel.options.map( ( option ) => ( {
						id: option.id,
						name: option.label,
						dimension: ( option.meta ?? "count" ) as InventoryDimension,
						averageUnitCost: "cost" in option ? ( option.cost ?? null ) : null,
					} ) )}
				/>
			) : (
				<Surface
					title={web( "liveDataTitle" )}
					description={web( "liveDataDescription", { role: viewModel.role } )}
				>
					{viewModel.records.length ? (
						<ResponsiveRecords
							caption={web( "recordsCaption" )}
							columns={[web( "record" ), web( "value" ), web( "detail" )]}
							rows={viewModel.records.map( ( entry ) => ( {
								id: entry.id,
								values: [entry.primary, entry.secondary, entry.meta],
								href: entry.href,
								actionLabel: entry.actionLabel ? web( entry.actionLabel ) : undefined,
							} ) )}
						/>
					) : (
						<p className="empty-state">{web( "empty" )}</p>
					)}
				</Surface>
			)}
			{formKind ? (
				<Surface title={web( "commandTitle" )} description={web( "commandDescription" )}>
					<FoundationActionForm
						kind={formKind}
						shopId={shopId}
						organizationId={viewModel.organizationId}
						entityId={entityId}
						options={viewModel.options}
						commandId={randomUUID()}
						idempotencyKey={randomUUID()}
						labels={labels}
						canFinalize={viewModel.role === "owner" || viewModel.role === "manager"}
					/>
				</Surface>
			) : null}
		</div>
	);
}

function formKindFor( pageKey: BoundaryPageKey, role: string ): FoundationFormKind | null {
	const forms: Partial<Record<BoundaryPageKey, FoundationFormKind>> = {
		shops: "shops",
		assignments: "assignments",
		invitations: "invitations",
		catalog: "catalog",
		item: "item",
		receiptNew: "receiptNew",
		receiptDetail: "receiptDetail",
		clone: "clone",
		stocktakes: "stocktakes",
		stocktakeDetail: "stocktakeDetail",
	};

	const form = forms[pageKey] ?? null;

	if ( !form ) return null;
	if ( ["shops", "assignments", "invitations"].includes( form ) ) return role === "owner" ? form : null;
	if ( ["catalog", "item", "clone"].includes( form ) )
		return role === "owner" || role === "manager" ? form : null;
	if ( form === "stocktakeDetail" && role === "staff" ) return form;

	return form;
}
