import { assertUnitDimension, type InventoryDimension } from "@/modules/catalog/domain/units";
import {
	ExactDecimal,
	parseQuantity,
	serializeExactQuantity,
	serializePlainDecimal,
	type DecimalString,
} from "@/modules/inventory/domain/decimal";

export type ProductionQuantityInput = Readonly<{
	stockItemId: string;
	quantity: DecimalString;
	unitCode: string;
}>;

export type NormalizedProductionQuantity = ProductionQuantityInput &
	Readonly<{
		dimension: InventoryDimension;
		baseQuantity: DecimalString;
	}>;

export class ProductionNormalizationError extends Error {
	readonly code = "production_normalization_error";

	constructor( message: string ) {
		super( message );
		this.name = "ProductionNormalizationError";
	}
}

export function normalizeProductionQuantity(
	input: ProductionQuantityInput,
	dimension: InventoryDimension,
): NormalizedProductionQuantity {
	try {
		const quantity = parseQuantity( input.quantity, { allowZero: false } );
		const unit = assertUnitDimension( input.unitCode, dimension );
		const baseQuantity = quantity.mul( new ExactDecimal( unit.toBaseFactor ) );

		return {
			stockItemId: input.stockItemId,
			quantity: serializePlainDecimal( quantity ),
			unitCode: unit.code,
			dimension,
			baseQuantity: serializeExactQuantity( baseQuantity ),
		};
	} catch ( error ) {
		throw new ProductionNormalizationError(
			error instanceof Error ? error.message : "The production quantity is invalid.",
		);
	}
}
