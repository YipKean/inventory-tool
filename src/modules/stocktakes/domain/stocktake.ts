import { convertToBase, type InventoryDimension } from "@/modules/catalog/domain/units";
import {
	ExactDecimal,
	parseMoney,
	parseQuantity,
	parseUnitCost,
	serializeExactQuantity,
	serializeMoney,
	serializePlainDecimal,
	type DecimalString,
} from "@/modules/inventory/domain/decimal";

export type StocktakeCountInput = Readonly<{
	stockItemId: string;
	countedQuantity: DecimalString;
	countedUnitCode: string;
	explicitInventoryValue?: DecimalString | null;
	valuationConfirmed?: boolean;
}>;

export type NormalizedStocktakeCount = StocktakeCountInput &
	Readonly<{
		dimension: InventoryDimension;
		expectedBaseQuantity: DecimalString;
		expectedBalanceVersion: number;
		countedBaseQuantity: DecimalString;
		variance: DecimalString;
		explicitInventoryValue: DecimalString | null;
		valuationConfirmed: boolean;
	}>;

export class StocktakeValidationError extends Error {
	readonly code = "stocktake_validation_error";

	constructor( message: string ) {
		super( message );
		this.name = "StocktakeValidationError";
	}
}

export class UnknownStocktakeValuationError extends Error {
	readonly code = "stocktake_valuation_required";

	constructor() {
		super( "Positive discovered stock requires an existing known cost or confirmed valuation." );
		this.name = "UnknownStocktakeValuationError";
	}
}

export function normalizeStocktakeCount(
	input: StocktakeCountInput,
	context: Readonly<{
		dimension: InventoryDimension;
		expectedBaseQuantity: DecimalString;
		expectedBalanceVersion: number;
	}>,
): NormalizedStocktakeCount {
	try {
		if (
			!Number.isSafeInteger( context.expectedBalanceVersion ) ||
			context.expectedBalanceVersion < 0
		) {
			throw new StocktakeValidationError( "The captured balance version is invalid." );
		}

		const countedQuantity = parseQuantity( input.countedQuantity );
		const expected = parseQuantity( context.expectedBaseQuantity );
		const countedBaseQuantity = convertToBase(
			input.countedQuantity,
			input.countedUnitCode,
			context.dimension,
			{ allowZero: true },
		);
		const variance = serializeExactQuantity( new ExactDecimal( countedBaseQuantity ).sub( expected ) );
		const varianceDecimal = new ExactDecimal( variance );
		const hasExplicitValue =
			input.explicitInventoryValue !== undefined && input.explicitInventoryValue !== null;

		if ( varianceDecimal.lte( 0 ) && ( hasExplicitValue || input.valuationConfirmed ) ) {
			throw new StocktakeValidationError(
				"Explicit valuation is valid only for a positive stocktake variance.",
			);
		}

		if ( varianceDecimal.gt( 0 ) && hasExplicitValue !== Boolean( input.valuationConfirmed ) ) {
			throw new StocktakeValidationError( "Explicit valuation must be confirmed." );
		}

		return {
			stockItemId: input.stockItemId,
			countedQuantity: serializePlainDecimal( countedQuantity ),
			countedUnitCode: input.countedUnitCode,
			explicitInventoryValue: hasExplicitValue
				? serializePlainDecimal( parseMoney( input.explicitInventoryValue as string ) )
				: null,
			valuationConfirmed: hasExplicitValue,
			dimension: context.dimension,
			expectedBaseQuantity: serializePlainDecimal( expected ),
			expectedBalanceVersion: context.expectedBalanceVersion,
			countedBaseQuantity,
			variance,
		};
	} catch ( error ) {
		if ( error instanceof StocktakeValidationError ) {
			throw error;
		}

		throw new StocktakeValidationError(
			error instanceof Error ? error.message : "The stocktake count is invalid.",
		);
	}
}

export function valuePositiveStocktakeVariance(
	variance: DecimalString,
	currentAverageUnitCost: DecimalString | null,
	explicitInventoryValue: DecimalString | null,
	valuationConfirmed: boolean,
) {
	const positiveVariance = parseQuantity( variance, { allowZero: false } );

	if ( explicitInventoryValue !== null && valuationConfirmed ) {
		return serializePlainDecimal( parseMoney( explicitInventoryValue ) );
	}

	if ( currentAverageUnitCost === null ) {
		throw new UnknownStocktakeValuationError();
	}

	const average = parseUnitCost( currentAverageUnitCost );

	return serializeMoney( positiveVariance.mul( average ) );
}
