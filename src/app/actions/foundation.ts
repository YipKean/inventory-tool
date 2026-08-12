"use server";

import { revalidatePath } from "next/cache";
import {
	createStockItem,
	archiveStockItem,
	updateStockItem,
} from "@/modules/catalog/application/catalog";
import { cloneStockItem } from "@/modules/catalog/application/cloning";
import { createInvitation } from "@/modules/identity/application/invitations";
import {
	createReceiptDraft,
	deleteReceiptDraft,
	postReceipt,
	updateReceiptDraft,
} from "@/modules/receiving/application/receipts";
import { assignMembershipToShops, createShop } from "@/modules/shops/application/shops";
import {
	createStocktakeDraft,
	finalizeStocktake,
	updateStocktakeCount,
} from "@/modules/stocktakes/application/stocktakes";
import { runAuthenticatedActor, runAuthenticatedShop } from "@/platform/auth/request-boundary";

export type FoundationActionState = Readonly<{
	status: "idle" | "success" | "error";
	messageKey?: string;
	resultId?: string;
	resultHref?: string;
	rawToken?: string;
}>;

function required( formData: FormData, name: string ) {
	const value = formData.get( name );

	if ( typeof value !== "string" || !value.trim() ) {
		throw new Error( `${name} is required.` );
	}

	return value.trim();
}

function optional( formData: FormData, name: string ) {
	const value = formData.get( name );
	return typeof value === "string" && value.trim() ? value.trim() : null;
}

function command( formData: FormData ) {
	return {
		commandId: required( formData, "commandId" ),
		idempotencyKey: required( formData, "idempotencyKey" ),
	};
}

export async function foundationAction(
	_previous: FoundationActionState,
	formData: FormData,
): Promise<FoundationActionState> {
	const intent = required( formData, "intent" );

	try {
		if ( intent === "shop.create" ) {
			const organizationId = required( formData, "organizationId" );
			const result = await runAuthenticatedActor( organizationId, ( { actor, transaction } ) =>
				createShop( transaction, actor, required( formData, "name" ) ),
			);
			revalidatePath( "/shops" );
			return {
				status: "success",
				messageKey: "saved",
				resultId: result.shopId,
				resultHref: `/shops/${result.shopId}`,
			};
		}

		if ( intent === "invitation.create" ) {
			const organizationId = required( formData, "organizationId" );
			const result = await runAuthenticatedActor( organizationId, ( { actor, transaction } ) =>
				createInvitation( transaction, actor, {
					invitedEmail: required( formData, "email" ),
					role: required( formData, "role" ) as "owner" | "manager" | "staff",
					shopIds: formData.getAll( "shopId" ).map( String ),
				} ),
			);
			revalidatePath( "/settings/invitations" );
			return {
				status: "success",
				messageKey: "invitationCreated",
				resultId: result.invitationId,
				rawToken: result.rawToken,
			};
		}

		if ( intent === "assignment.update" ) {
			const organizationId = required( formData, "organizationId" );
			await runAuthenticatedActor( organizationId, ( { actor, transaction } ) =>
				assignMembershipToShops(
					transaction,
					actor,
					required( formData, "membershipId" ),
					formData.getAll( "shopId" ).map( String ),
				),
			);
			revalidatePath( "/settings/assignments" );
			return { status: "success", messageKey: "saved" };
		}

		const shopId = required( formData, "shopId" );

		return await runAuthenticatedShop( shopId, async ( { actor, transaction } ) => {
			if ( intent === "catalog.create" ) {
				const result = await createStockItem( transaction, actor, {
					shopId,
					name: required( formData, "name" ),
					sku: optional( formData, "sku" ),
					description: optional( formData, "description" ),
					dimension: required( formData, "dimension" ) as "mass" | "volume" | "count",
					preferredDisplayUnitCode: required( formData, "unitCode" ),
					lowStockThreshold: optional( formData, "threshold" )
						? {
							quantity: required( formData, "threshold" ),
							unitCode: required( formData, "unitCode" ),
						}
						: null,
				} );
				revalidatePath( `/shops/${shopId}/catalog` );
				return {
					status: "success",
					messageKey: "saved",
					resultId: result.id,
					resultHref: `/shops/${shopId}/catalog/${result.id}`,
				};
			}

			if ( intent === "catalog.update" ) {
				const result = await updateStockItem( transaction, actor, {
					shopId,
					stockItemId: required( formData, "stockItemId" ),
					name: required( formData, "name" ),
					sku: optional( formData, "sku" ),
					description: optional( formData, "description" ),
					preferredDisplayUnitCode: required( formData, "unitCode" ),
				} );
				revalidatePath( `/shops/${shopId}/catalog` );
				return { status: "success", messageKey: "saved", resultId: result?.id };
			}

			if ( intent === "catalog.archive" ) {
				await archiveStockItem( transaction, actor, shopId, required( formData, "stockItemId" ) );
				revalidatePath( `/shops/${shopId}/catalog` );
				return { status: "success", messageKey: "archived" };
			}

			if ( intent === "receipt.create" || intent === "receipt.update" ) {
				const input = {
					shopId,
					supplier: optional( formData, "supplier" ),
					reference: optional( formData, "reference" ),
					notes: optional( formData, "notes" ),
					receivedAt: required( formData, "receivedAt" ),
					lines: [
						{
							stockItemId: required( formData, "stockItemId" ),
							packCount: required( formData, "packCount" ),
							amountPerPack: required( formData, "amountPerPack" ),
							unitCode: required( formData, "unitCode" ),
							pricePerPack: required( formData, "pricePerPack" ),
						},
					],
				};
				const result =
					intent === "receipt.create"
						? await createReceiptDraft( transaction, actor, input )
						: await updateReceiptDraft( transaction, actor, {
							...input,
							receiptId: required( formData, "receiptId" ),
						} );
				revalidatePath( `/shops/${shopId}/receiving` );
				return {
					status: "success",
					messageKey: "saved",
					resultId: "receipt" in result ? result.receipt.id : result.receiptId,
					resultHref: `/shops/${shopId}/receiving/${"receipt" in result ? result.receipt.id : result.receiptId}`,
				};
			}

			if ( intent === "receipt.delete" ) {
				await deleteReceiptDraft( transaction, actor, shopId, required( formData, "receiptId" ) );
				revalidatePath( `/shops/${shopId}/receiving` );
				return { status: "success", messageKey: "deleted" };
			}

			if ( intent === "receipt.post" ) {
				const result = await postReceipt( transaction, actor, {
					shopId,
					receiptId: required( formData, "receiptId" ),
					...command( formData ),
				} );
				revalidatePath( `/shops/${shopId}/receiving/${required( formData, "receiptId" )}` );
				return { status: "success", messageKey: "posted", resultId: result.posting.transactionId };
			}

			if ( intent === "clone.create" ) {
				const openingQuantity = required( formData, "openingQuantity" );
				const result = await cloneStockItem( transaction, actor, {
					sourceShopId: shopId,
					sourceStockItemId: required( formData, "stockItemId" ),
					destinationShopId: required( formData, "destinationShopId" ),
					opening: {
						quantity: openingQuantity,
						unitCode: required( formData, "unitCode" ),
						totalValue: optional( formData, "totalCost" ),
						unitCost: optional( formData, "unitCost" ),
						costConfirmed: formData.get( "costConfirmed" ) === "on",
					},
					openingCommand: openingQuantity === "0" ? undefined : command( formData ),
				} );
				revalidatePath( `/shops/${required( formData, "destinationShopId" )}/catalog` );
				return {
					status: "success",
					messageKey: "cloned",
					resultId: result.destinationStockItemId,
					resultHref: `/shops/${required( formData, "destinationShopId" )}/catalog/${result.destinationStockItemId}`,
				};
			}

			if ( intent === "stocktake.create" ) {
				const type = required( formData, "type" ) as "cycle" | "full";
				const stockItemIds = formData.getAll( "stockItemId" ).map( String );
				const selectedItems = await transaction.query<{
					id: string;
					preferred_display_unit_code: string;
				}>(
					`SELECT id, preferred_display_unit_code FROM stock_items
					 WHERE organization_id = $1 AND shop_id = $2 AND id = ANY($3::uuid[])
					 AND archived_at IS NULL`,
					[actor.organizationId, shopId, stockItemIds],
				);
				const unitByItem = new Map(
					selectedItems.rows.map( ( item ) => [item.id, item.preferred_display_unit_code] ),
				);
				const lines = stockItemIds.map( ( stockItemId ) => ( {
					stockItemId,
					countedQuantity:
						type === "full"
							? required( formData, `countedQuantity_${stockItemId}` )
							: required( formData, "countedQuantity" ),
					countedUnitCode: unitByItem.get( stockItemId ) ?? "invalid",
					explicitInventoryValue:
						type === "full"
							? optional( formData, `explicitInventoryValue_${stockItemId}` )
							: optional( formData, "explicitInventoryValue" ),
					valuationConfirmed:
						formData.get(
							type === "full" ? `valuationConfirmed_${stockItemId}` : "valuationConfirmed",
						) === "on",
				} ) );
				const result = await createStocktakeDraft( transaction, actor, {
					shopId,
					type,
					reason: optional( formData, "reason" ),
					countedAt: required( formData, "countedAt" ),
					lines,
				} );
				revalidatePath( `/shops/${shopId}/stocktakes` );
				return {
					status: "success",
					messageKey: "saved",
					resultId: result.stocktake.id,
					resultHref: `/shops/${shopId}/stocktakes/${result.stocktake.id}`,
				};
			}

			if ( intent === "stocktake.count" ) {
				const stockItemId = required( formData, "stockItemId" );
				const countedItem = await transaction.query<{ preferred_display_unit_code: string }>(
					`SELECT preferred_display_unit_code FROM stock_items
					 WHERE organization_id = $1 AND shop_id = $2 AND id = $3 AND archived_at IS NULL`,
					[actor.organizationId, shopId, stockItemId],
				);
				await updateStocktakeCount( transaction, actor, {
					shopId,
					stocktakeId: required( formData, "stocktakeId" ),
					line: {
						stockItemId,
						countedQuantity: required( formData, "countedQuantity" ),
						countedUnitCode: countedItem.rows[0]?.preferred_display_unit_code ?? "invalid",
						explicitInventoryValue: optional( formData, "explicitInventoryValue" ),
						valuationConfirmed: formData.get( "valuationConfirmed" ) === "on",
					},
				} );
				revalidatePath( `/shops/${shopId}/stocktakes/${required( formData, "stocktakeId" )}` );
				return { status: "success", messageKey: "saved" };
			}

			if ( intent === "stocktake.finalize" ) {
				const result = await finalizeStocktake( transaction, actor, {
					shopId,
					stocktakeId: required( formData, "stocktakeId" ),
					...command( formData ),
				} );
				revalidatePath( `/shops/${shopId}/stocktakes/${required( formData, "stocktakeId" )}` );
				return {
					status: "success",
					messageKey: "finalized",
					resultId: result.posting.transactionId,
				};
			}

			throw new Error( "Unsupported Foundation action." );
		} );
	} catch {
		return { status: "error", messageKey: "failed" };
	}
}
