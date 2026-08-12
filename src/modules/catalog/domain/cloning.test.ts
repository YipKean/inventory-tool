import { describe, expect, it } from "vitest";
import { CloneOpeningError, normalizeCloneOpening } from "@/modules/catalog/domain/cloning";

describe( "clone opening normalization", () => {
	it( "supports zero and explicitly confirmed total or unit costs", () => {
		expect( normalizeCloneOpening( { quantity: "0", unitCode: "kg" }, "mass" ) ).toMatchObject( {
			baseQuantity: "0",
			inventoryValue: null,
			costConfirmed: false,
		} );
		expect(
			normalizeCloneOpening(
				{ quantity: "2", unitCode: "kg", totalValue: "10", costConfirmed: true },
				"mass",
			),
		).toMatchObject( {
			baseQuantity: "2000",
			inventoryValue: "10",
			unitCostSnapshot: "0.005",
			costConfirmed: true,
		} );
		expect(
			normalizeCloneOpening(
				{ quantity: "100", unitCode: "g", unitCost: "0", costConfirmed: true },
				"mass",
			).inventoryValue,
		).toBe( "0" );
	} );

	it( "never treats a suggestion as confirmation and rejects invalid inputs", () => {
		expect( () => normalizeCloneOpening( { quantity: "1", unitCode: "kg" }, "mass" ) ).toThrow(
			CloneOpeningError,
		);
		expect( () =>
			normalizeCloneOpening(
				{ quantity: "1", unitCode: "kg", totalValue: "2", costConfirmed: false },
				"mass",
			),
		).toThrow( CloneOpeningError );
		expect( () =>
			normalizeCloneOpening(
				{
					quantity: "1",
					unitCode: "kg",
					totalValue: "2",
					unitCost: "2",
					costConfirmed: true,
				},
				"mass",
			),
		).toThrow( CloneOpeningError );
		expect( () => normalizeCloneOpening( { quantity: "1", unitCode: "l" }, "mass" ) ).toThrow(
			CloneOpeningError,
		);
	} );
} );
