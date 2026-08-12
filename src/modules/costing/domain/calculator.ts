import { getUnit, type InventoryDimension } from "@/modules/catalog/domain/units";
import {
	ExactDecimal,
	parseUnitCost,
	serializePlainDecimal,
	type DecimalString,
} from "@/modules/inventory/domain/decimal";

type DirectCostLineInput = Readonly<{
	type: "direct";
	stockItemId: string;
	quantity: DecimalString;
	unitCode: string;
}>;

type YieldCostLineInput = Readonly<{
	type: "yield";
	stockItemId: string;
	sourceQuantity: DecimalString;
	sourceUnitCode: string;
	outputQuantity: DecimalString;
	outputUnitCode: string;
	outputUsed: DecimalString;
	outputUsedUnitCode: string;
}>;

export type CostLineInput = DirectCostLineInput | YieldCostLineInput;

export type CostingStockItem = Readonly<{
	stockItemId: string;
	dimension: InventoryDimension;
	averageUnitCost: DecimalString | null;
}>;

export type CostLineResult = Readonly<{
	index: number;
	type: CostLineInput["type"];
	stockItemId: string;
	status: "known" | "incomplete";
	cost: DecimalString | null;
}>;

export type ScratchCostResult = Readonly<{
	status: "complete" | "incomplete";
	lines: readonly CostLineResult[];
	knownSubtotal: DecimalString;
	completeTotal: DecimalString | null;
}>;

export class CostingInputError extends Error {
	readonly code = "costing_input_error";

	constructor( message: string ) {
		super( message );
		this.name = "CostingInputError";
	}
}

const positiveDecimalPattern = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;

function positiveDecimal( value: DecimalString, fieldName: string ) {
	if ( !positiveDecimalPattern.test( value ) ) {
		throw new CostingInputError( `${fieldName} must be a plain positive decimal.` );
	}

	const parsed = new ExactDecimal( value );

	if ( parsed.lte( 0 ) ) {
		throw new CostingInputError( `${fieldName} must be positive.` );
	}

	return parsed;
}

function quantityInBase(
	value: DecimalString,
	unitCode: string,
	expectedDimension: InventoryDimension | null,
	fieldName: string,
) {
	const quantity = positiveDecimal( value, fieldName );
	const unit = getUnit( unitCode );

	if ( expectedDimension && unit.dimension !== expectedDimension ) {
		throw new CostingInputError( `${fieldName} uses an incompatible unit.` );
	}

	return {
		dimension: unit.dimension,
		quantity: quantity.mul( new ExactDecimal( unit.toBaseFactor ) ),
	};
}

function calculateKnownLine( line: CostLineInput, item: CostingStockItem ) {
	if ( item.averageUnitCost === null ) {
		return null;
	}

	const unitCost = parseUnitCost( item.averageUnitCost );

	if ( line.type === "direct" ) {
		const used = quantityInBase( line.quantity, line.unitCode, item.dimension, "quantity" );

		return unitCost.mul( used.quantity );
	}

	const source = quantityInBase(
		line.sourceQuantity,
		line.sourceUnitCode,
		item.dimension,
		"sourceQuantity",
	);
	const output = quantityInBase( line.outputQuantity, line.outputUnitCode, null, "outputQuantity" );
	const outputUsed = quantityInBase(
		line.outputUsed,
		line.outputUsedUnitCode,
		output.dimension,
		"outputUsed",
	);

	return unitCost.mul( source.quantity ).mul( outputUsed.quantity ).div( output.quantity );
}

export function calculateScratchCost(
	lines: readonly CostLineInput[],
	stockItems: readonly CostingStockItem[],
): ScratchCostResult {
	const itemById = new Map( stockItems.map( ( item ) => [item.stockItemId, item] ) );
	let knownSubtotal = new ExactDecimal( 0 );
	let incomplete = false;
	const results = lines.map( ( line, index ): CostLineResult => {
		const item = itemById.get( line.stockItemId );

		if ( !item ) {
			throw new CostingInputError( "A stock item is unavailable in the authoritative shop." );
		}

		const cost = calculateKnownLine( line, item );

		if ( cost === null ) {
			incomplete = true;

			return { index, type: line.type, stockItemId: line.stockItemId, status: "incomplete", cost };
		}

		knownSubtotal = knownSubtotal.add( cost );

		return {
			index,
			type: line.type,
			stockItemId: line.stockItemId,
			status: "known",
			cost: serializePlainDecimal( cost ),
		};
	} );
	const serializedSubtotal = serializePlainDecimal( knownSubtotal );

	return {
		status: incomplete ? "incomplete" : "complete",
		lines: results,
		knownSubtotal: serializedSubtotal,
		completeTotal: incomplete ? null : serializedSubtotal,
	};
}
