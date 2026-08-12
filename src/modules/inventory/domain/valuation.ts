import type Decimal from "decimal.js";
import {
	ExactDecimal,
	parseMoney,
	parseQuantity,
	serializeMoney,
	serializeQuantity,
	serializeUnitCost,
	type DecimalString,
} from "@/modules/inventory/domain/decimal";

export type InventoryBalanceState = Readonly<{
	quantity: DecimalString;
	inventoryValue: DecimalString | null;
	averageUnitCost: DecimalString | null;
	version: number;
}>;

export type ValuedMovement = Readonly<{
	quantityDelta: DecimalString;
	inventoryValueDelta: DecimalString | null;
	unitCostSnapshot: DecimalString | null;
	balance: InventoryBalanceState;
}>;

export class NegativeInventoryError extends Error {
	readonly code = "negative_inventory";

	constructor() {
		super( "Foundation inventory commands cannot create a negative balance." );
		this.name = "NegativeInventoryError";
	}
}

export class UnknownInventoryCostError extends Error {
	readonly code = "unknown_inventory_cost";

	constructor() {
		super( "An outbound movement cannot be valued while the current inventory cost is unknown." );
		this.name = "UnknownInventoryCostError";
	}
}

export class InvalidInventoryBalanceError extends Error {
	readonly code = "invalid_inventory_balance";

	constructor() {
		super( "The stored inventory balance does not satisfy the weighted-cost contract." );
		this.name = "InvalidInventoryBalanceError";
	}
}

function validateBalance( balance: InventoryBalanceState ) {
	const quantity = parseQuantity( balance.quantity );
	const inventoryValue =
		balance.inventoryValue === null ? null : parseMoney( balance.inventoryValue );

	if ( quantity.isZero() && ( inventoryValue === null || !inventoryValue.isZero() ) ) {
		throw new InvalidInventoryBalanceError();
	}

	if ( quantity.gt( 0 ) && inventoryValue !== null && balance.averageUnitCost === null ) {
		throw new InvalidInventoryBalanceError();
	}

	if ( quantity.gt( 0 ) && inventoryValue === null && balance.averageUnitCost !== null ) {
		throw new InvalidInventoryBalanceError();
	}

	return { quantity, inventoryValue };
}

function averageCost( quantity: Decimal, inventoryValue: Decimal | null ) {
	if ( quantity.isZero() || inventoryValue === null ) {
		return null;
	}

	return serializeUnitCost( inventoryValue.div( quantity ) );
}

export function applyInventoryDelta(
	balance: InventoryBalanceState,
	quantityDeltaInput: DecimalString,
	inventoryValueDeltaInput: DecimalString | null,
): ValuedMovement {
	const current = validateBalance( balance );
	const quantityDelta = parseQuantity( quantityDeltaInput, {
		allowNegative: true,
		allowZero: false,
	} );
	const nextQuantity = current.quantity.add( quantityDelta );

	if ( nextQuantity.isNegative() ) {
		throw new NegativeInventoryError();
	}

	if ( quantityDelta.gt( 0 ) ) {
		const suppliedValue =
			inventoryValueDeltaInput === null ? null : parseMoney( inventoryValueDeltaInput );
		const movementValue = suppliedValue === null ? null : serializeMoney( suppliedValue );
		const nextValue =
			current.inventoryValue === null || suppliedValue === null
				? null
				: current.inventoryValue.add( suppliedValue );
		const quantity = serializeQuantity( nextQuantity );
		const inventoryValue = nextValue === null ? null : serializeMoney( nextValue );

		return {
			quantityDelta: serializeQuantity( quantityDelta ),
			inventoryValueDelta: movementValue,
			unitCostSnapshot:
				suppliedValue === null ? null : serializeUnitCost( suppliedValue.div( quantityDelta ) ),
			balance: {
				quantity,
				inventoryValue,
				averageUnitCost: averageCost( nextQuantity, nextValue ),
				version: balance.version + 1,
			},
		};
	}

	if ( inventoryValueDeltaInput !== null ) {
		throw new InvalidInventoryBalanceError();
	}

	if ( current.inventoryValue === null ) {
		throw new UnknownInventoryCostError();
	}

	const currentAverage = current.inventoryValue.div( current.quantity );
	const movementValueDecimal = nextQuantity.isZero()
		? current.inventoryValue.neg()
		: currentAverage.mul( quantityDelta );
	const movementValue = serializeMoney( movementValueDecimal );
	const nextValue = nextQuantity.isZero()
		? new ExactDecimal( 0 )
		: current.inventoryValue.add( new ExactDecimal( movementValue ) );

	return {
		quantityDelta: serializeQuantity( quantityDelta ),
		inventoryValueDelta: movementValue,
		unitCostSnapshot: serializeUnitCost( currentAverage ),
		balance: {
			quantity: serializeQuantity( nextQuantity ),
			inventoryValue: serializeMoney( nextValue ),
			averageUnitCost: averageCost( nextQuantity, nextValue ),
			version: balance.version + 1,
		},
	};
}
