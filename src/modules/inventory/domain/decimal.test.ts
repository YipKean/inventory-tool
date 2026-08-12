import { describe, expect, it } from "vitest";
import {
	InvalidDecimalError,
	parseMoney,
	parseQuantity,
	parseUnitCost,
} from "@/modules/inventory/domain/decimal";

describe( "bounded decimals", () => {
	it( "accepts exact database bounds without converting through number", () => {
		expect( parseQuantity( "999999999999999999.999999" ).toFixed() ).toBe( "999999999999999999.999999" );
		expect( parseMoney( "99999999999999.999999" ).toFixed() ).toBe( "99999999999999.999999" );
		expect( parseUnitCost( "999999999999.999999999999" ).toFixed() ).toBe( "999999999999.999999999999" );
	} );

	it.each( ["1e3", "+1", "01", "1.0000001", "1000000000000000000"] )(
		"rejects an invalid quantity boundary value: %s",
		( value ) => {
			expect( () => parseQuantity( value ) ).toThrow( InvalidDecimalError );
		},
	);

	it( "enforces sign and zero policies", () => {
		expect( () => parseQuantity( "-1" ) ).toThrow( InvalidDecimalError );
		expect( parseQuantity( "-1", { allowNegative: true } ).toFixed() ).toBe( "-1" );
		expect( () => parseQuantity( "0", { allowZero: false } ) ).toThrow( InvalidDecimalError );
	} );
} );
