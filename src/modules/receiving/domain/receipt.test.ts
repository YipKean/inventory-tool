import { describe, expect, it } from "vitest";
import {
	normalizeReceiptLine,
	ReceiptNormalizationError,
} from "@/modules/receiving/domain/receipt";

describe( "receipt line normalization", () => {
	it( "normalizes fractional packs and retains exact entered snapshots", () => {
		expect(
			normalizeReceiptLine(
				{
					stockItemId: "item-one",
					packCount: "1.5",
					amountPerPack: "2",
					unitCode: "kg",
					pricePerPack: "4",
				},
				"mass",
			),
		).toMatchObject( {
			packCount: "1.5",
			amountPerPack: "2",
			unitCode: "kg",
			pricePerPack: "4",
			normalizedBaseQuantity: "3000",
			totalValue: "6",
		} );
	} );

	it( "keeps RM0 as known value", () => {
		expect(
			normalizeReceiptLine(
				{
					stockItemId: "item-free",
					packCount: "2",
					amountPerPack: "1",
					unitCode: "l",
					pricePerPack: "0",
				},
				"volume",
			).totalValue,
		).toBe( "0" );
	} );

	it( "rejects dimensions, nonpositive amounts, unrepresentable products, and bounds", () => {
		const line = {
			stockItemId: "item-one",
			packCount: "1",
			amountPerPack: "1",
			unitCode: "kg",
			pricePerPack: "1",
		};

		expect( () => normalizeReceiptLine( line, "volume" ) ).toThrow( ReceiptNormalizationError );
		expect( () => normalizeReceiptLine( { ...line, packCount: "0" }, "mass" ) ).toThrow(
			ReceiptNormalizationError,
		);
		expect( () =>
			normalizeReceiptLine( { ...line, amountPerPack: "0.0005", unitCode: "mg" }, "mass" ),
		).toThrow( ReceiptNormalizationError );
		expect( () =>
			normalizeReceiptLine( { ...line, packCount: "0.333333", pricePerPack: "0.000001" }, "mass" ),
		).toThrow( ReceiptNormalizationError );
		expect( () =>
			normalizeReceiptLine( { ...line, packCount: "999999999999999999" }, "mass" ),
		).toThrow( ReceiptNormalizationError );
	} );
} );
