import { describe, expect, it } from "vitest";
import { parseProductionDraftForm } from "@/modules/production/ui/form-data";

const shopId = "00000000-0000-4000-8000-000000000001";
const outputId = "00000000-0000-4000-8000-000000000002";
const inputId = "00000000-0000-4000-8000-000000000003";

function validForm() {
	const form = new FormData();
	form.set( "shopId", shopId );
	form.set( "producedAt", "2026-08-23T08:00:00.000Z" );
	form.set( "outputStockItemId", outputId );
	form.set( "outputQuantity", "4" );
	form.set( "outputUnitCode", "l" );
	form.append( "inputStockItemId", inputId );
	form.append( "inputQuantity", "1.5" );
	form.append( "inputUnitCode", "kg" );

	return form;
}

describe( "production draft form data", () => {
	it( "maps parallel input fields into one trusted draft shape", () => {
		expect( parseProductionDraftForm( validForm() ) ).toEqual( {
			success: true,
			data: {
				shopId,
				productionBatchId: undefined,
				producedAt: "2026-08-23T08:00:00.000Z",
				notes: undefined,
				output: { stockItemId: outputId, quantity: "4", unitCode: "l" },
				inputs: [{ stockItemId: inputId, quantity: "1.5", unitCode: "kg" }],
			},
		} );
	} );

	it( "returns field errors for incomplete rows", () => {
		const form = validForm();
		form.delete( "inputUnitCode" );
		const result = parseProductionDraftForm( form );

		expect( result.success ).toBe( false );
		if ( !result.success ) {
			expect( result.fieldErrors.inputs ).toBeDefined();
		}
	} );
} );
