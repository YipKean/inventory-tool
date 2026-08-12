import {
	ExactDecimal,
	InvalidDecimalError,
	parseQuantity,
	serializeExactQuantity,
	serializePlainDecimal,
	type DecimalString,
} from "@/modules/inventory/domain/decimal";

export type InventoryDimension = "mass" | "volume" | "count";
export type UnitCode = "mg" | "g" | "kg" | "ml" | "l" | "each";

export type UnitDefinition = Readonly<{
	code: UnitCode;
	dimension: InventoryDimension;
	toBaseFactor: DecimalString;
	isCanonical: boolean;
}>;

export const unitDefinitions: Readonly<Record<UnitCode, UnitDefinition>> = {
	mg: { code: "mg", dimension: "mass", toBaseFactor: "0.001", isCanonical: false },
	g: { code: "g", dimension: "mass", toBaseFactor: "1", isCanonical: true },
	kg: { code: "kg", dimension: "mass", toBaseFactor: "1000", isCanonical: false },
	ml: { code: "ml", dimension: "volume", toBaseFactor: "1", isCanonical: true },
	l: { code: "l", dimension: "volume", toBaseFactor: "1000", isCanonical: false },
	each: { code: "each", dimension: "count", toBaseFactor: "1", isCanonical: true },
};

export class UnitConversionError extends Error {
	readonly code = "unit_conversion_error";

	constructor( message: string ) {
		super( message );
		this.name = "UnitConversionError";
	}
}

export function getUnit( unitCode: string ): UnitDefinition {
	const unit = unitDefinitions[unitCode as UnitCode];

	if ( !unit ) {
		throw new UnitConversionError( `Unsupported unit: ${unitCode}.` );
	}

	return unit;
}

export function canonicalUnitFor( dimension: InventoryDimension ): UnitCode {
	if ( dimension === "mass" ) {
		return "g";
	}

	if ( dimension === "volume" ) {
		return "ml";
	}

	return "each";
}

export function assertUnitDimension( unitCode: string, dimension: InventoryDimension ) {
	const unit = getUnit( unitCode );

	if ( unit.dimension !== dimension ) {
		throw new UnitConversionError( `${unitCode} is not compatible with ${dimension}.` );
	}

	return unit;
}

export function convertToBase(
	quantity: DecimalString,
	unitCode: string,
	dimension: InventoryDimension,
	options: { allowZero?: boolean } = {},
) {
	try {
		const parsedQuantity = parseQuantity( quantity, { allowZero: options.allowZero ?? false } );
		const unit = assertUnitDimension( unitCode, dimension );
		const converted = parsedQuantity.mul( new ExactDecimal( unit.toBaseFactor ) );

		return serializeExactQuantity( converted );
	} catch ( error ) {
		if ( error instanceof InvalidDecimalError ) {
			throw new UnitConversionError( "The exact canonical quantity cannot be persisted." );
		}

		throw error;
	}
}

export function convertFromBase(
	baseQuantity: DecimalString,
	unitCode: string,
	dimension: InventoryDimension,
) {
	const parsedQuantity = parseQuantity( baseQuantity );
	const unit = assertUnitDimension( unitCode, dimension );
	const converted = parsedQuantity.div( new ExactDecimal( unit.toBaseFactor ) );

	return serializePlainDecimal( converted );
}
