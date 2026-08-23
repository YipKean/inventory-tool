import { describe, expect, it } from "vitest";
import {
	normalizeProductionQuantity,
	ProductionNormalizationError,
} from "@/modules/production/domain/batch";

describe( "production batch quantity", () => {
	it( "normalizes an entered quantity to the item's canonical unit", () => {
		expect(
			normalizeProductionQuantity(
				{ stockItemId: "ingredient", quantity: "1.5", unitCode: "kg" },
				"mass",
			),
		).toEqual( {
			stockItemId: "ingredient",
			quantity: "1.5",
			unitCode: "kg",
			dimension: "mass",
			baseQuantity: "1500",
		} );
	} );

	it( "rejects zero and incompatible units", () => {
		expect( () =>
			normalizeProductionQuantity(
				{ stockItemId: "ingredient", quantity: "0", unitCode: "kg" },
				"mass",
			),
		).toThrow( ProductionNormalizationError );
		expect( () =>
			normalizeProductionQuantity(
				{ stockItemId: "ingredient", quantity: "1", unitCode: "ml" },
				"mass",
			),
		).toThrow( ProductionNormalizationError );
	} );
} );
