import Decimal from "decimal.js";

export type DecimalString = string;

export const ExactDecimal = Decimal.clone( {
	precision: 60,
	rounding: Decimal.ROUND_HALF_UP,
	toExpNeg: -100,
	toExpPos: 100,
} );

type DecimalBounds = Readonly<{
	precision: number;
	scale: number;
	allowNegative: boolean;
	allowZero: boolean;
}>;

const decimalPattern = /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/;

export class InvalidDecimalError extends Error {
	readonly code = "invalid_decimal";

	constructor( message: string ) {
		super( message );
		this.name = "InvalidDecimalError";
	}
}

export function parseBoundedDecimal( value: DecimalString, bounds: DecimalBounds ) {
	if ( !decimalPattern.test( value ) ) {
		throw new InvalidDecimalError( "A plain decimal string is required." );
	}

	const unsigned = value.startsWith( "-" ) ? value.slice( 1 ) : value;
	const [integerPart, fractionalPart = ""] = unsigned.split( "." );
	const integerDigits = integerPart.replace( /^0+/, "" ).length || 1;

	if ( fractionalPart.length > bounds.scale ) {
		throw new InvalidDecimalError( `The decimal may have at most ${bounds.scale} decimal places.` );
	}

	if ( integerDigits > bounds.precision - bounds.scale ) {
		throw new InvalidDecimalError( "The decimal exceeds the database numeric bounds." );
	}

	const decimal = new ExactDecimal( value );

	if ( !bounds.allowNegative && decimal.isNegative() ) {
		throw new InvalidDecimalError( "The decimal cannot be negative." );
	}

	if ( !bounds.allowZero && decimal.isZero() ) {
		throw new InvalidDecimalError( "The decimal must be non-zero." );
	}

	return decimal;
}

export function parseQuantity(
	value: DecimalString,
	options: { allowNegative?: boolean; allowZero?: boolean } = {},
) {
	return parseBoundedDecimal( value, {
		precision: 24,
		scale: 6,
		allowNegative: options.allowNegative ?? false,
		allowZero: options.allowZero ?? true,
	} );
}

export function parseMoney(
	value: DecimalString,
	options: { allowNegative?: boolean; allowZero?: boolean } = {},
) {
	return parseBoundedDecimal( value, {
		precision: 20,
		scale: 6,
		allowNegative: options.allowNegative ?? false,
		allowZero: options.allowZero ?? true,
	} );
}

export function parseUnitCost( value: DecimalString, options: { allowZero?: boolean } = {} ) {
	return parseBoundedDecimal( value, {
		precision: 24,
		scale: 12,
		allowNegative: false,
		allowZero: options.allowZero ?? true,
	} );
}

export function serializeDecimal( value: Decimal, scale: number ): DecimalString {
	const fixed = value.toDecimalPlaces( scale ).toFixed( scale );
	const withoutTrailingZeros = fixed.replace( /(\.\d*?)0+$/, "$1" ).replace( /\.$/, "" );

	if ( withoutTrailingZeros === "-0" ) {
		return "0";
	}

	return withoutTrailingZeros;
}

export function serializePlainDecimal( value: Decimal ): DecimalString {
	const serialized = value.toFixed();

	if ( serialized === "-0" ) {
		return "0";
	}

	return serialized;
}

export function serializeExactQuantity( value: Decimal ) {
	const serialized = serializePlainDecimal( value );
	parseQuantity( serialized, { allowNegative: true } );

	return serialized;
}

export function serializeExactMoney( value: Decimal ) {
	const serialized = serializePlainDecimal( value );
	parseMoney( serialized, { allowNegative: true } );

	return serialized;
}

export function serializeQuantity( value: Decimal ) {
	const serialized = serializeDecimal( value, 6 );
	parseQuantity( serialized, { allowNegative: true } );

	return serialized;
}

export function serializeMoney( value: Decimal ) {
	const serialized = serializeDecimal( value, 6 );
	parseMoney( serialized, { allowNegative: true } );

	return serialized;
}

export function serializeUnitCost( value: Decimal ) {
	const serialized = serializeDecimal( value, 12 );
	parseUnitCost( serialized );

	return serialized;
}
