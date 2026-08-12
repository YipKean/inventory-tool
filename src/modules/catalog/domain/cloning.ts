import {
	assertUnitDimension,
	convertToBase,
	type InventoryDimension,
} from "@/modules/catalog/domain/units";
import {
	ExactDecimal,
	parseMoney,
	parseQuantity,
	parseUnitCost,
	serializeExactMoney,
	serializePlainDecimal,
	serializeUnitCost,
	type DecimalString,
} from "@/modules/inventory/domain/decimal";

export type CloneOpeningInput = Readonly<{
	quantity: DecimalString;
	unitCode: string;
	totalValue?: DecimalString | null;
	unitCost?: DecimalString | null;
	costConfirmed?: boolean;
}>;

export type NormalizedCloneOpening = Readonly<{
	quantity: DecimalString;
	unitCode: string;
	baseQuantity: DecimalString;
	inventoryValue: DecimalString | null;
	unitCostSnapshot: DecimalString | null;
	costConfirmed: boolean;
}>;

export class CloneOpeningError extends Error {
	readonly code = "clone_opening_invalid";

	constructor( message: string ) {
		super( message );
		this.name = "CloneOpeningError";
	}
}

export function normalizeCloneOpening(
	input: CloneOpeningInput,
	dimension: InventoryDimension,
): NormalizedCloneOpening {
	try {
		const quantity = parseQuantity( input.quantity );
		const unit = assertUnitDimension( input.unitCode, dimension );
		const baseQuantity = convertToBase( input.quantity, input.unitCode, dimension, {
			allowZero: true,
		} );
		const hasTotalValue = input.totalValue !== undefined && input.totalValue !== null;
		const hasUnitCost = input.unitCost !== undefined && input.unitCost !== null;

		if ( quantity.isZero() ) {
			if ( hasTotalValue || hasUnitCost || input.costConfirmed ) {
				throw new CloneOpeningError( "A zero opening must not carry a confirmed cost." );
			}

			return {
				quantity: serializePlainDecimal( quantity ),
				unitCode: unit.code,
				baseQuantity,
				inventoryValue: null,
				unitCostSnapshot: null,
				costConfirmed: false,
			};
		}

		if ( !input.costConfirmed || hasTotalValue === hasUnitCost ) {
			throw new CloneOpeningError(
				"A positive opening requires one explicitly confirmed total or base-unit cost.",
			);
		}

		const base = new ExactDecimal( baseQuantity );
		const inventoryValue = hasTotalValue
			? serializePlainDecimal( parseMoney( input.totalValue as string ) )
			: serializeExactMoney( base.mul( parseUnitCost( input.unitCost as string ) ) );
		const unitCostSnapshot = serializeUnitCost( new ExactDecimal( inventoryValue ).div( base ) );

		return {
			quantity: serializePlainDecimal( quantity ),
			unitCode: unit.code,
			baseQuantity,
			inventoryValue,
			unitCostSnapshot,
			costConfirmed: true,
		};
	} catch ( error ) {
		if ( error instanceof CloneOpeningError ) {
			throw error;
		}

		throw new CloneOpeningError(
			error instanceof Error ? error.message : "The clone opening is invalid.",
		);
	}
}
