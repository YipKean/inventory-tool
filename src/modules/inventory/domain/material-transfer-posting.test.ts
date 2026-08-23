import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	InvalidPostingCommandError,
	normalizeMaterialTransferPostingCommand,
} from "@/modules/inventory/domain/posting";

function command() {
	return {
		commandId: randomUUID(),
		idempotencyKey: "production-test",
		shopId: randomUUID(),
		sourceType: "production_batch",
		sourceId: randomUUID(),
		effectiveAt: "2026-08-23T00:00:00.000Z",
		inputs: [
			{ stockItemId: randomUUID(), quantity: "2" },
			{ stockItemId: randomUUID(), quantity: "3" },
		],
		output: { stockItemId: randomUUID(), quantity: "4" },
	};
}

describe( "material transfer posting command", () => {
	it( "normalizes positive quantities in stable item order", () => {
		const normalized = normalizeMaterialTransferPostingCommand( command() );
		const itemIds = normalized.inputs.map( ( line ) => line.stockItemId );

		expect( itemIds ).toEqual( [...itemIds].sort() );
	} );

	it( "rejects duplicate inputs and an output reused as an input", () => {
		const duplicate = command();
		const firstInput = duplicate.inputs[0];

		if ( !firstInput ) {
			throw new Error( "The fixture requires its first input." );
		}

		expect( () =>
			normalizeMaterialTransferPostingCommand( {
				...duplicate,
				inputs: [firstInput, firstInput],
			} ),
		).toThrow( InvalidPostingCommandError );
		expect( () =>
			normalizeMaterialTransferPostingCommand( {
				...duplicate,
				output: { stockItemId: firstInput.stockItemId, quantity: "1" },
			} ),
		).toThrow( InvalidPostingCommandError );
	} );
} );
