import { ExactDecimal, serializeMoney, serializeQuantity } from "@/modules/inventory/domain/decimal";
import {
	applyInventoryDelta,
	InvalidInventoryBalanceError,
	type InventoryBalanceState,
} from "@/modules/inventory/domain/valuation";

export type MaterialTransferLine = Readonly<{
	stockItemId: string;
	quantity: string;
	balance: InventoryBalanceState;
}>;

export function applyMaterialTransfer(
	inputs: readonly MaterialTransferLine[],
	output: MaterialTransferLine,
) {
	let transferredValue = new ExactDecimal( 0 );
	const valuedInputs = inputs.map( ( input ) => {
		const valued = applyInventoryDelta(
			input.balance,
			serializeQuantity( new ExactDecimal( input.quantity ).neg() ),
			null,
		);

		if ( valued.inventoryValueDelta === null ) {
			throw new InvalidInventoryBalanceError();
		}

		transferredValue = transferredValue.sub( valued.inventoryValueDelta );

		return { stockItemId: input.stockItemId, valued };
	} );
	const inventoryValue = serializeMoney( transferredValue );

	return {
		inputs: valuedInputs,
		output: {
			stockItemId: output.stockItemId,
			valued: applyInventoryDelta( output.balance, output.quantity, inventoryValue ),
		},
		inventoryValue,
	};
}
