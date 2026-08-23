"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import {
	createProductionBatchDraft,
	deleteProductionBatchDraft,
	postProductionBatch,
	ProductionBatchDraftError,
	ProductionBatchNotFoundError,
	ProductionBatchPostingConflictError,
	updateProductionBatchDraft,
} from "@/modules/production/application/batches";
import { NegativeInventoryError, UnknownInventoryCostError } from "@/modules/inventory/domain/valuation";
import { parseProductionDraftForm } from "@/modules/production/ui/form-data";
import { runAuthenticatedShop } from "@/platform/auth/request-boundary";
import { createRequestId } from "@/platform/request/id";
import type { FieldErrors } from "@/platform/request/result";

export type ProductionActionState = Readonly<{
	status: "idle" | "success" | "error";
	code?: string;
	messageKey?: string;
	fieldErrors?: FieldErrors;
	requestId?: string;
	resultHref?: string;
}>;

const commandSchema = z.object( {
	shopId: z.string().uuid(),
	productionBatchId: z.string().uuid(),
	commandId: z.string().uuid().optional(),
	idempotencyKey: z.string().min( 1 ).max( 200 ).optional(),
} );

function value( formData: FormData, name: string ) {
	return String( formData.get( name ) ?? "" );
}

function revalidateProduction( shopId: string, productionBatchId?: string ) {
	revalidatePath( `/shops/${shopId}` );
	revalidatePath( `/shops/${shopId}/production` );
	revalidatePath( `/shops/${shopId}/catalog` );
	revalidatePath( `/shops/${shopId}/movements` );

	if ( productionBatchId ) {
		revalidatePath( `/shops/${shopId}/production/${productionBatchId}` );
	}
}

function errorCode( error: unknown ) {
	if ( error instanceof NegativeInventoryError ) return "insufficient_stock";
	if ( error instanceof UnknownInventoryCostError ) return "unknown_cost";
	if ( error instanceof ProductionBatchPostingConflictError ) return error.code;
	if ( error instanceof ProductionBatchNotFoundError ) return error.code;
	if ( error instanceof ProductionBatchDraftError ) return error.code;

	return "production_failed";
}

function messageKey( code: string ) {
	if ( code === "insufficient_stock" ) return "insufficientStock";
	if ( code === "unknown_cost" ) return "unknownCost";
	if ( code === "production_batch_posting_conflict" ) return "postingConflict";
	if ( code === "production_batch_not_found" ) return "notFound";
	if ( code === "production_batch_invalid" ) return "invalid";

	return "failed";
}

function isRedirectError( error: unknown ) {
	if ( typeof error !== "object" || error === null || !( "digest" in error ) ) {
		return false;
	}

	return String( error.digest ).startsWith( "NEXT_REDIRECT" );
}

export async function productionAction(
	_previous: ProductionActionState,
	formData: FormData,
): Promise<ProductionActionState> {
	const requestId = createRequestId();
	const intent = value( formData, "intent" );

	try {
		if ( intent === "production.create" || intent === "production.update" ) {
			const parsed = parseProductionDraftForm( formData );

			if ( !parsed.success ) {
				return {
					status: "error",
					code: "validation_error",
					messageKey: "invalid",
					fieldErrors: parsed.fieldErrors,
					requestId,
				};
			}

			if ( intent === "production.create" ) {
				const created = await runAuthenticatedShop(
					parsed.data.shopId,
					( { actor, transaction } ) =>
						createProductionBatchDraft( transaction, actor, parsed.data ),
				);
				revalidateProduction( parsed.data.shopId, created.batch.id );
				redirect( `/shops/${parsed.data.shopId}/production/${created.batch.id}` );
			}

			const productionBatchId = parsed.data.productionBatchId;

			if ( !productionBatchId ) {
				return {
					status: "error",
					code: "validation_error",
					messageKey: "invalid",
					fieldErrors: { productionBatchId: ["The production batch is required."] },
					requestId,
				};
			}

			await runAuthenticatedShop( parsed.data.shopId, ( { actor, transaction } ) =>
				updateProductionBatchDraft( transaction, actor, {
					...parsed.data,
					productionBatchId,
				} ),
			);
			revalidateProduction( parsed.data.shopId, productionBatchId );

			return { status: "success", messageKey: "saved", requestId };
		}

		const command = commandSchema.safeParse( {
			shopId: value( formData, "shopId" ),
			productionBatchId: value( formData, "productionBatchId" ),
			commandId: value( formData, "commandId" ) || undefined,
			idempotencyKey: value( formData, "idempotencyKey" ) || undefined,
		} );

		if ( !command.success ) {
			return {
				status: "error",
				code: "validation_error",
				messageKey: "invalid",
				fieldErrors: command.error.flatten().fieldErrors,
				requestId,
			};
		}

		if ( intent === "production.delete" ) {
			await runAuthenticatedShop( command.data.shopId, ( { actor, transaction } ) =>
				deleteProductionBatchDraft(
					transaction,
					actor,
					command.data.shopId,
					command.data.productionBatchId,
				),
			);
			revalidateProduction( command.data.shopId );
			redirect( `/shops/${command.data.shopId}/production` );
		}

		if (
			intent === "production.post" &&
			command.data.commandId &&
			command.data.idempotencyKey
		) {
			const commandId = command.data.commandId;
			const idempotencyKey = command.data.idempotencyKey;

			await runAuthenticatedShop( command.data.shopId, ( { actor, transaction } ) =>
				postProductionBatch( transaction, actor, {
					shopId: command.data.shopId,
					productionBatchId: command.data.productionBatchId,
					commandId,
					idempotencyKey,
				} ),
			);
			revalidateProduction( command.data.shopId, command.data.productionBatchId );

			return { status: "success", messageKey: "posted", requestId };
		}

		return {
			status: "error",
			code: "unsupported_intent",
			messageKey: "failed",
			requestId,
		};
	} catch ( error ) {
		if ( isRedirectError( error ) ) {
			throw error;
		}

		const code = errorCode( error );

		return { status: "error", code, messageKey: messageKey( code ), requestId };
	}
}
