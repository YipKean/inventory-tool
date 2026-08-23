import { z } from "zod";
import type { ProductionBatchDraftInput } from "@/modules/production/application/batches";

const positiveDecimal = z
	.string()
	.regex( /^(?:0|[1-9]\d*)(?:\.\d+)?$/, "Enter a positive decimal." )
	.refine( ( value ) => Number( value ) > 0, "Enter a value greater than zero." );

const draftSchema = z.object( {
	shopId: z.string().uuid(),
	productionBatchId: z.string().uuid().optional(),
	producedAt: z.string().min( 1, "Enter the production time." ),
	notes: z.string().max( 2_000, "Notes must be 2,000 characters or fewer." ).optional(),
	outputStockItemId: z.string().uuid(),
	outputQuantity: positiveDecimal,
	outputUnitCode: z.string().min( 1 ),
	inputStockItemIds: z.array( z.string().uuid() ).min( 1, "Add at least one input." ),
	inputQuantities: z.array( positiveDecimal ),
	inputUnitCodes: z.array( z.string().min( 1 ) ),
} );

export type ProductionDraftFormResult =
	| Readonly<{
			success: true;
			data: ProductionBatchDraftInput & Readonly<{ productionBatchId?: string }>;
		}>
	| Readonly<{ success: false; fieldErrors: Readonly<Record<string, readonly string[]>> }>;

function value( formData: FormData, name: string ) {
	return String( formData.get( name ) ?? "" );
}

export function parseProductionDraftForm( formData: FormData ): ProductionDraftFormResult {
	const productionBatchId = value( formData, "productionBatchId" );
	const result = draftSchema.safeParse( {
		shopId: value( formData, "shopId" ),
		productionBatchId: productionBatchId || undefined,
		producedAt: value( formData, "producedAt" ),
		notes: value( formData, "notes" ) || undefined,
		outputStockItemId: value( formData, "outputStockItemId" ),
		outputQuantity: value( formData, "outputQuantity" ),
		outputUnitCode: value( formData, "outputUnitCode" ),
		inputStockItemIds: formData.getAll( "inputStockItemId" ).map( String ),
		inputQuantities: formData.getAll( "inputQuantity" ).map( String ),
		inputUnitCodes: formData.getAll( "inputUnitCode" ).map( String ),
	} );

	if ( !result.success ) {
		return { success: false, fieldErrors: result.error.flatten().fieldErrors };
	}

	if (
		result.data.inputStockItemIds.length !== result.data.inputQuantities.length ||
		result.data.inputStockItemIds.length !== result.data.inputUnitCodes.length
	) {
		return { success: false, fieldErrors: { inputs: ["Every input needs an item, quantity, and unit."] } };
	}

	return {
		success: true,
		data: {
			shopId: result.data.shopId,
			productionBatchId: result.data.productionBatchId,
			producedAt: result.data.producedAt,
			notes: result.data.notes,
			output: {
				stockItemId: result.data.outputStockItemId,
				quantity: result.data.outputQuantity,
				unitCode: result.data.outputUnitCode,
			},
			inputs: result.data.inputStockItemIds.map( ( stockItemId, index ) => {
				const quantity = result.data.inputQuantities[index];
				const unitCode = result.data.inputUnitCodes[index];

				if ( !quantity || !unitCode ) {
					throw new Error( "Validated production inputs must remain aligned." );
				}

				return { stockItemId, quantity, unitCode };
			} ),
		},
	};
}
