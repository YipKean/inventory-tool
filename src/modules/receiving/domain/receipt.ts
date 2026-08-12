import { assertUnitDimension, type InventoryDimension } from "@/modules/catalog/domain/units";
import {
	ExactDecimal,
	parseMoney,
	parseQuantity,
	serializeExactMoney,
	serializeExactQuantity,
	serializePlainDecimal,
	type DecimalString,
} from "@/modules/inventory/domain/decimal";

export type ReceiptLineInput = Readonly<{
	stockItemId: string;
	packCount: DecimalString;
	amountPerPack: DecimalString;
	unitCode: string;
	pricePerPack: DecimalString;
}>;

export type NormalizedReceiptLine = ReceiptLineInput &
	Readonly<{
		dimension: InventoryDimension;
		normalizedBaseQuantity: DecimalString;
		totalValue: DecimalString;
	}>;

export class ReceiptNormalizationError extends Error {
	readonly code = "receipt_normalization_error";

	constructor( message: string ) {
		super( message );
		this.name = "ReceiptNormalizationError";
	}
}

export function normalizeReceiptLine(
	input: ReceiptLineInput,
	dimension: InventoryDimension,
): NormalizedReceiptLine {
	try {
		const packCount = parseQuantity( input.packCount, { allowZero: false } );
		const amountPerPack = parseQuantity( input.amountPerPack, { allowZero: false } );
		const pricePerPack = parseMoney( input.pricePerPack );
		const unit = assertUnitDimension( input.unitCode, dimension );
		const normalizedBaseQuantity = packCount
			.mul( amountPerPack )
			.mul( new ExactDecimal( unit.toBaseFactor ) );
		const totalValue = packCount.mul( pricePerPack );

		return {
			stockItemId: input.stockItemId,
			packCount: serializePlainDecimal( packCount ),
			amountPerPack: serializePlainDecimal( amountPerPack ),
			unitCode: unit.code,
			pricePerPack: serializePlainDecimal( pricePerPack ),
			dimension,
			normalizedBaseQuantity: serializeExactQuantity( normalizedBaseQuantity ),
			totalValue: serializeExactMoney( totalValue ),
		};
	} catch ( error ) {
		throw new ReceiptNormalizationError(
			error instanceof Error ? error.message : "The receipt line is invalid.",
		);
	}
}
