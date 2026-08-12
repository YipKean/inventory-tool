import { describe, expect, it } from "vitest";
import {
	canonicalUnitFor,
	convertFromBase,
	convertToBase,
	UnitConversionError,
} from "@/modules/catalog/domain/units";

describe( "canonical inventory units", () => {
	it.each( [
		["1000", "mg", "mass", "1"],
		["1.25", "kg", "mass", "1250"],
		["500", "g", "mass", "500"],
		["2.5", "l", "volume", "2500"],
		["125", "ml", "volume", "125"],
		["7", "each", "count", "7"],
	] as const )( "converts %s %s to its canonical base", ( quantity, unit, dimension, expected ) => {
		expect( convertToBase( quantity, unit, dimension ) ).toBe( expected );
	} );

	it( "converts from canonical base units", () => {
		expect( convertFromBase( "2500", "kg", "mass" ) ).toBe( "2.5" );
		expect( convertFromBase( "2500", "l", "volume" ) ).toBe( "2.5" );
		expect( convertFromBase( "0.000001", "kg", "mass" ) ).toBe( "0.000000001" );
		expect( convertFromBase( "0.000001", "l", "volume" ) ).toBe( "0.000000001" );
		expect( convertFromBase( "0.000001", "kg", "mass" ) ).not.toMatch( /[eE]/ );
	} );

	it( "defines exactly one canonical unit per dimension", () => {
		expect( canonicalUnitFor( "mass" ) ).toBe( "g" );
		expect( canonicalUnitFor( "volume" ) ).toBe( "ml" );
		expect( canonicalUnitFor( "count" ) ).toBe( "each" );
	} );

	it( "rejects dimension mismatches and converted overflow", () => {
		expect( () => convertToBase( "1", "l", "mass" ) ).toThrow( UnitConversionError );
		expect( () => convertToBase( "999999999999999999", "kg", "mass" ) ).toThrow( UnitConversionError );
	} );

	it( "rejects unrepresentable canonical fractions instead of rounding", () => {
		expect( () => convertToBase( "0.000001", "mg", "mass" ) ).toThrow( UnitConversionError );
		expect( () => convertToBase( "0.0005", "mg", "mass" ) ).toThrow( UnitConversionError );
		expect( convertToBase( "0.001", "mg", "mass" ) ).toBe( "0.000001" );
	} );
} );
