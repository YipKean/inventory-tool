import { describe, expect, it } from "vitest";
import {
	normalizeStocktakeCount,
	StocktakeValidationError,
	UnknownStocktakeValuationError,
	valuePositiveStocktakeVariance,
} from "@/modules/stocktakes/domain/stocktake";

describe( "stocktake count and valuation", () => {
	it( "normalizes positive, negative, and zero variance without inferring omissions", () => {
		const context = {
			dimension: "mass" as const,
			expectedBaseQuantity: "1000",
			expectedBalanceVersion: 4,
		};

		expect(
			normalizeStocktakeCount(
				{ stockItemId: "one", countedQuantity: "1.5", countedUnitCode: "kg" },
				context,
			).variance,
		).toBe( "500" );
		expect(
			normalizeStocktakeCount(
				{ stockItemId: "one", countedQuantity: "0.5", countedUnitCode: "kg" },
				context,
			).variance,
		).toBe( "-500" );
		expect(
			normalizeStocktakeCount(
				{ stockItemId: "one", countedQuantity: "1", countedUnitCode: "kg" },
				context,
			).variance,
		).toBe( "0" );
	} );

	it( "allows confirmed positive valuation only", () => {
		const context = {
			dimension: "count" as const,
			expectedBaseQuantity: "2",
			expectedBalanceVersion: 1,
		};
		const confirmed = normalizeStocktakeCount(
			{
				stockItemId: "one",
				countedQuantity: "3",
				countedUnitCode: "each",
				explicitInventoryValue: "0",
				valuationConfirmed: true,
			},
			context,
		);

		expect( confirmed.explicitInventoryValue ).toBe( "0" );
		expect( () =>
			normalizeStocktakeCount(
				{
					stockItemId: "one",
					countedQuantity: "1",
					countedUnitCode: "each",
					explicitInventoryValue: "1",
					valuationConfirmed: true,
				},
				context,
			),
		).toThrow( StocktakeValidationError );
	} );

	it( "uses a known average, preserves RM0, and rejects unknown positive cost", () => {
		expect( valuePositiveStocktakeVariance( "2", "3", null, false ) ).toBe( "6" );
		expect( valuePositiveStocktakeVariance( "2", "0", null, false ) ).toBe( "0" );
		expect( valuePositiveStocktakeVariance( "2", null, "5", true ) ).toBe( "5" );
		expect( () => valuePositiveStocktakeVariance( "2", null, null, false ) ).toThrow(
			UnknownStocktakeValuationError,
		);
	} );
} );
