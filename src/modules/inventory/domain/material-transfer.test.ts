import { describe, expect, it } from "vitest";
import { applyMaterialTransfer } from "@/modules/inventory/domain/material-transfer";

describe( "material transfer valuation", () => {
	it( "moves exact consumed value into the actual output yield", () => {
		const result = applyMaterialTransfer(
			[
				{
					stockItemId: "first",
					quantity: "3",
					balance: {
						quantity: "10",
						inventoryValue: "20",
						averageUnitCost: "2",
						version: 1,
					},
				},
				{
					stockItemId: "second",
					quantity: "2",
					balance: {
						quantity: "5",
						inventoryValue: "15",
						averageUnitCost: "3",
						version: 1,
					},
				},
			],
			{
				stockItemId: "output",
				quantity: "4",
				balance: {
					quantity: "2",
					inventoryValue: "10",
					averageUnitCost: "5",
					version: 1,
				},
			},
		);

		expect( result.inventoryValue ).toBe( "12" );
		expect( result.inputs.map( ( line ) => line.valued.inventoryValueDelta ) ).toEqual( [
			"-6",
			"-6",
		] );
		expect( result.output.valued ).toMatchObject( {
			inventoryValueDelta: "12",
			balance: {
				quantity: "6",
				inventoryValue: "22",
				averageUnitCost: "3.666666666667",
			},
		} );
	} );
} );
