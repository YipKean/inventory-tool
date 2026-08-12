import { describe, expect, it } from "vitest";
import {
	calculateScratchCost,
	CostingInputError,
	type CostLineInput,
} from "@/modules/costing/domain/calculator";

const bobaLines: readonly CostLineInput[] = [
	{ type: "direct", stockItemId: "creamer", quantity: "20", unitCode: "g" },
	{
		type: "yield",
		stockItemId: "sugar",
		sourceQuantity: "1",
		sourceUnitCode: "kg",
		outputQuantity: "500",
		outputUnitCode: "ml",
		outputUsed: "40",
		outputUsedUnitCode: "ml",
	},
	{
		type: "yield",
		stockItemId: "tea",
		sourceQuantity: "100",
		sourceUnitCode: "g",
		outputQuantity: "3",
		outputUnitCode: "l",
		outputUsed: "300",
		outputUsedUnitCode: "ml",
	},
];

describe( "scratch calculator", () => {
	it( "matches the exact boba fixture without intermediate rounding", () => {
		const result = calculateScratchCost( bobaLines, [
			{ stockItemId: "creamer", dimension: "mass", averageUnitCost: "0.006" },
			{ stockItemId: "sugar", dimension: "mass", averageUnitCost: "0.006" },
			{ stockItemId: "tea", dimension: "mass", averageUnitCost: "0.026" },
		] );

		expect( result.lines.map( ( line ) => line.cost ) ).toEqual( ["0.12", "0.48", "0.26"] );
		expect( result ).toMatchObject( {
			status: "complete",
			knownSubtotal: "0.86",
			completeTotal: "0.86",
		} );
	} );

	it( "keeps RM0 known while unknown cost makes only the total incomplete", () => {
		const result = calculateScratchCost(
			[
				{ type: "direct", stockItemId: "free", quantity: "2", unitCode: "each" },
				{ type: "direct", stockItemId: "known", quantity: "250", unitCode: "g" },
				{ type: "direct", stockItemId: "unknown", quantity: "1", unitCode: "kg" },
			],
			[
				{ stockItemId: "free", dimension: "count", averageUnitCost: "0" },
				{ stockItemId: "known", dimension: "mass", averageUnitCost: "0.004" },
				{ stockItemId: "unknown", dimension: "mass", averageUnitCost: null },
			],
		);

		expect( result.lines.map( ( line ) => [line.status, line.cost] ) ).toEqual( [
			["known", "0"],
			["known", "1"],
			["incomplete", null],
		] );
		expect( result ).toMatchObject( {
			status: "incomplete",
			knownSubtotal: "1",
			completeTotal: null,
		} );
	} );

	it( "allows an arbitrary output ratio in a dimension independent from the source", () => {
		const result = calculateScratchCost(
			[
				{
					type: "yield",
					stockItemId: "concentrate",
					sourceQuantity: "2",
					sourceUnitCode: "l",
					outputQuantity: "4",
					outputUnitCode: "each",
					outputUsed: "5",
					outputUsedUnitCode: "each",
				},
			],
			[{ stockItemId: "concentrate", dimension: "volume", averageUnitCost: "0.01" }],
		);

		expect( result.completeTotal ).toBe( "25" );
	} );

	it.each( ["0", "-1", "1e3", " 1"] )( "rejects invalid positive quantity %s", ( quantity ) => {
		expect( () =>
			calculateScratchCost(
				[{ type: "direct", stockItemId: "item", quantity, unitCode: "g" }],
				[{ stockItemId: "item", dimension: "mass", averageUnitCost: "1" }],
			),
		).toThrow( CostingInputError );
	} );

	it( "rejects source and output dimension mismatches", () => {
		const item = [{ stockItemId: "item", dimension: "mass" as const, averageUnitCost: "1" }];

		expect( () =>
			calculateScratchCost(
				[{ type: "direct", stockItemId: "item", quantity: "1", unitCode: "ml" }],
				item,
			),
		).toThrow( CostingInputError );
		expect( () =>
			calculateScratchCost(
				[
					{
						type: "yield",
						stockItemId: "item",
						sourceQuantity: "1",
						sourceUnitCode: "g",
						outputQuantity: "1",
						outputUnitCode: "l",
						outputUsed: "1",
						outputUsedUnitCode: "each",
					},
				],
				item,
			),
		).toThrow( CostingInputError );
	} );
} );
