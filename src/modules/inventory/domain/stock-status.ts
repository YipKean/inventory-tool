import { ExactDecimal, type DecimalString } from "@/modules/inventory/domain/decimal";

export type StockStatus = "negative" | "out" | "low" | "ok";

export function deriveStockStatus(
	quantity: DecimalString,
	lowStockThreshold: DecimalString | null,
): StockStatus {
	const current = new ExactDecimal( quantity );

	if ( current.isNegative() ) {
		return "negative";
	}

	if ( current.isZero() ) {
		return "out";
	}

	if ( lowStockThreshold !== null && current.lte( new ExactDecimal( lowStockThreshold ) ) ) {
		return "low";
	}

	return "ok";
}
