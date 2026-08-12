import { describe, expect, it } from "vitest";
import {
	applyInventoryDelta,
	InvalidInventoryBalanceError,
	NegativeInventoryError,
	UnknownInventoryCostError,
	type InventoryBalanceState,
} from "@/modules/inventory/domain/valuation";

const zeroBalance: InventoryBalanceState = {
	quantity: "0",
	inventoryValue: "0",
	averageUnitCost: null,
	version: 0,
};

describe( "weighted inventory valuation", () => {
	it( "calculates weighted average across differently priced inflows", () => {
		const first = applyInventoryDelta( zeroBalance, "10", "20" );
		const second = applyInventoryDelta( first.balance, "10", "40" );

		expect( first.balance ).toEqual( {
			quantity: "10",
			inventoryValue: "20",
			averageUnitCost: "2",
			version: 1,
		} );
		expect( second.balance ).toEqual( {
			quantity: "20",
			inventoryValue: "60",
			averageUnitCost: "3",
			version: 2,
		} );
	} );

	it( "keeps RM0 as a known weighted cost", () => {
		const result = applyInventoryDelta( zeroBalance, "5", "0" );

		expect( result.inventoryValueDelta ).toBe( "0" );
		expect( result.unitCostSnapshot ).toBe( "0" );
		expect( result.balance.inventoryValue ).toBe( "0" );
		expect( result.balance.averageUnitCost ).toBe( "0" );
	} );

	it( "keeps unknown cost distinct from zero", () => {
		const result = applyInventoryDelta( zeroBalance, "5", null );

		expect( result.inventoryValueDelta ).toBeNull();
		expect( result.unitCostSnapshot ).toBeNull();
		expect( result.balance.inventoryValue ).toBeNull();
		expect( result.balance.averageUnitCost ).toBeNull();
	} );

	it( "values outbound stock at the current average and clears value at zero", () => {
		const starting = applyInventoryDelta( zeroBalance, "10", "20" );
		const partial = applyInventoryDelta( starting.balance, "-4", null );
		const empty = applyInventoryDelta( partial.balance, "-6", null );

		expect( partial ).toMatchObject( {
			inventoryValueDelta: "-8",
			unitCostSnapshot: "2",
			balance: {
				quantity: "6",
				inventoryValue: "12",
				averageUnitCost: "2",
				version: 2,
			},
		} );
		expect( empty.balance ).toEqual( {
			quantity: "0",
			inventoryValue: "0",
			averageUnitCost: null,
			version: 3,
		} );
	} );

	it( "rejects negative stock and outbound unknown valuation", () => {
		expect( () => applyInventoryDelta( zeroBalance, "-1", null ) ).toThrow( NegativeInventoryError );
		const unknown = applyInventoryDelta( zeroBalance, "1", null );
		expect( () => applyInventoryDelta( unknown.balance, "-1", null ) ).toThrow(
			UnknownInventoryCostError,
		);
	} );

	it( "rejects caller-supplied outbound values and invalid zero state", () => {
		const starting = applyInventoryDelta( zeroBalance, "1", "1" );
		expect( () => applyInventoryDelta( starting.balance, "-1", "-1" ) ).toThrow(
			InvalidInventoryBalanceError,
		);
		expect( () =>
			applyInventoryDelta(
				{ quantity: "0", inventoryValue: null, averageUnitCost: null, version: 0 },
				"1",
				"1",
			),
		).toThrow( InvalidInventoryBalanceError );
	} );
} );
