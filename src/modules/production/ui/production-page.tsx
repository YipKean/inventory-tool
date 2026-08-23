import { randomUUID } from "node:crypto";
import { getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";
import { AuthenticatedControls } from "@/components/authenticated-controls";
import {
	ActionLink,
	PageHeader,
	ResponsiveRecords,
	SetupState,
	Surface,
} from "@/components/page-layout";
import {
	ProductionBatchForm,
	type ProductionBatchInitialValue,
} from "@/modules/production/ui/production-batch-form";
import { loadProductionRoute, type ProductionRoute } from "@/platform/web/production-view-models";
import { formatMoney } from "@/platform/i18n/format";

function inputDateTime( date: Date ) {
	return date.toISOString().slice( 0, 16 );
}

export async function ProductionPage( {
	route,
	shopId,
	productionBatchId,
}: Readonly<{
	route: ProductionRoute;
	shopId: string;
	productionBatchId?: string;
}> ) {
	const t = await getTranslations( "production" );
	const web = await getTranslations( "web" );
	const viewModel = await loadProductionRoute( route, shopId, productionBatchId );

	if ( viewModel.status === "not_found" ) {
		notFound();
	}

	if ( viewModel.status !== "ready" ) {
		return (
			<div className="page-stack">
				<PageHeader
					eyebrow={t( "eyebrow" )}
					title={t( "title" )}
					description={t( "description" )}
				/>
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
			</div>
		);
	}

	const controls = (
		<AuthenticatedControls
			currentShopId={shopId}
			shops={viewModel.shops.map( ( shop ) => ( {
				id: shop.id,
				name: shop.name,
				href: `/shops/${shop.id}`,
			} ) )}
		/>
	);

	if ( route === "list" ) {
		return (
			<div className="page-stack">
				{controls}
				<PageHeader
					eyebrow={t( "eyebrow" )}
					title={t( "title" )}
					description={t( "description" )}
					shopContext={t( "shopContext", { shopId: shopId.slice( 0, 8 ) } )}
					actions={<ActionLink href={`/shops/${shopId}/production/new`}>{t( "newBatch" )}</ActionLink>}
				/>
				<Surface title={t( "batches" )} description={t( "batchesDescription" )}>
					{viewModel.batches.length ? (
						<ResponsiveRecords
							caption={t( "batches" )}
							columns={[t( "output" ), t( "state" ), t( "producedAt" )]}
							rows={viewModel.batches.map( ( batch ) => ( {
								id: batch.id,
								values: [
									`${batch.output_stock_item_name} · ${batch.output_quantity} ${batch.output_unit_code}`,
									t( `states.${batch.state}` ),
									batch.produced_at.toISOString(),
								],
								href: `/shops/${shopId}/production/${batch.id}`,
								actionLabel: t( "openBatch" ),
							} ) )}
						/>
					) : <p className="empty-state">{t( "empty" )}</p>}
				</Surface>
			</div>
		);
	}

	if ( route === "new" ) {
		const output = viewModel.items[1] ?? viewModel.items[0];
		const input = viewModel.items.find( ( item ) => item.id !== output?.id );

		if ( !output || !input ) {
			return (
				<div className="page-stack">
					{controls}
					<PageHeader
						eyebrow={t( "newEyebrow" )}
						title={t( "newTitle" )}
						description={t( "newDescription" )}
					/>
					<SetupState
						title={t( "catalogRequired" )}
						description={t( "catalogRequiredDescription" )}
						actionHref={`/shops/${shopId}/catalog`}
						actionLabel={t( "openCatalog" )}
					/>
				</div>
			);
		}

		const initialValue: ProductionBatchInitialValue = {
			producedAt: inputDateTime( new Date() ),
			notes: "",
			outputStockItemId: output.id,
			outputQuantity: "1",
			outputUnitCode: output.unitCode,
			inputs: [{ stockItemId: input.id, quantity: "1", unitCode: input.unitCode }],
		};

		return (
			<div className="page-stack">
				{controls}
				<PageHeader
					eyebrow={t( "newEyebrow" )}
					title={t( "newTitle" )}
					description={t( "newDescription" )}
				/>
				<Surface title={t( "draftDetails" )} description={t( "draftDescription" )}>
					<ProductionBatchForm
						shopId={shopId}
						items={viewModel.items}
						initialValue={initialValue}
						commandId={randomUUID()}
						idempotencyKey={randomUUID()}
					/>
				</Surface>
			</div>
		);
	}

	const detail = viewModel.detail;

	if ( !detail ) {
		return null;
	}

	const initialValue: ProductionBatchInitialValue = {
		producedAt: inputDateTime( detail.batch.produced_at ),
		notes: detail.batch.notes ?? "",
		outputStockItemId: detail.batch.output_stock_item_id,
		outputQuantity: detail.batch.output_quantity,
		outputUnitCode: detail.batch.output_unit_code,
		inputs: detail.inputs.map( ( input ) => ( {
			stockItemId: input.stock_item_id,
			quantity: input.quantity,
			unitCode: input.unit_code,
		} ) ),
	};

	return (
		<div className="page-stack">
			{controls}
			<PageHeader
				eyebrow={t( `states.${detail.batch.state}` )}
				title={detail.outputStockItemName}
				description={t( detail.batch.state === "draft" ? "draftDetailDescription" : "postedDetailDescription" )}
				actions={<ActionLink href={`/shops/${shopId}/production`}>{t( "allBatches" )}</ActionLink>}
			/>
			{detail.batch.state === "draft" ? (
				<Surface title={t( "draftDetails" )} description={t( "draftDescription" )}>
					<ProductionBatchForm
						shopId={shopId}
						productionBatchId={detail.batch.id}
						items={viewModel.items}
						initialValue={initialValue}
						commandId={detail.batch.posting_command_id ?? randomUUID()}
						idempotencyKey={detail.batch.posting_idempotency_key ?? randomUUID()}
					/>
				</Surface>
			) : (
				<Surface title={t( "postedSummary" )} description={t( "immutableDescription" )}>
					<dl className="production-summary">
						<div><dt>{t( "output" )}</dt><dd>{detail.outputStockItemName}</dd></div>
						<div><dt>{t( "actualYield" )}</dt><dd>{detail.batch.output_quantity} {detail.batch.output_unit_code}</dd></div>
						<div><dt>{t( "materialValue" )}</dt><dd>{detail.estimate.inventoryValue ? formatMoney( detail.estimate.inventoryValue ) : "—"}</dd></div>
						<div><dt>{t( "postedUnitCost" )}</dt><dd>{detail.estimate.outputUnitCost ? formatMoney( detail.estimate.outputUnitCost, 6 ) : "—"}</dd></div>
					</dl>
					<div className="production-posted-inputs">
						<h3>{t( "inputs" )}</h3>
						<ul>{detail.inputs.map( ( input ) => <li key={input.id}>{input.stock_item_name} · {input.quantity} {input.unit_code}</li> )}</ul>
					</div>
				</Surface>
			)}
		</div>
	);
}
