import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
	fingerprintPostingCommand,
	InvalidPostingCommandError,
	normalizePostingCommand,
	normalizeStocktakePostingCommand,
} from "@/modules/inventory/domain/posting";

function command() {
	return {
		commandId: randomUUID(),
		idempotencyKey: " opening:one ",
		shopId: randomUUID(),
		sourceType: "opening",
		sourceId: " one ",
		effectiveAt: "2026-08-12T08:00:00+08:00",
		lines: [
			{ stockItemId: randomUUID(), quantityDelta: "2.0", inventoryValueDelta: "4.00" },
			{ stockItemId: randomUUID(), quantityDelta: "1", inventoryValueDelta: null },
		],
	};
}

describe( "posting command normalization", () => {
	it( "sorts movements and fingerprints equivalent payloads deterministically", () => {
		const firstInput = command();
		const secondInput = {
			...firstInput,
			idempotencyKey: "opening:one",
			sourceId: "one",
			effectiveAt: "2026-08-12T00:00:00.000Z",
			lines: [...firstInput.lines].reverse().map( ( line ) => ( {
				...line,
				quantityDelta: line.quantityDelta === "2.0" ? "2" : line.quantityDelta,
				inventoryValueDelta: line.inventoryValueDelta === "4.00" ? "4" : null,
			} ) ),
		};
		const first = normalizePostingCommand( firstInput );
		const second = normalizePostingCommand( secondInput );

		expect( second ).toEqual( first );
		expect( fingerprintPostingCommand( second ) ).toBe( fingerprintPostingCommand( first ) );
		expect( first.lines.map( ( line ) => line.stockItemId ) ).toEqual(
			[...first.lines.map( ( line ) => line.stockItemId )].sort(),
		);
	} );

	it( "changes the fingerprint when a material value changes", () => {
		const first = normalizePostingCommand( command() );
		const second = normalizePostingCommand( {
			...first,
			lines: first.lines.map( ( line, index ) =>
				index === 0 ? { ...line, quantityDelta: "3" } : line,
			),
		} );

		expect( fingerprintPostingCommand( second ) ).not.toBe( fingerprintPostingCommand( first ) );
	} );

	it( "rejects duplicate items and caller-valued outbounds", () => {
		const input = command();
		expect( () =>
			normalizePostingCommand( { ...input, lines: [input.lines[0], input.lines[0]] } ),
		).toThrow( InvalidPostingCommandError );
		expect( () =>
			normalizePostingCommand( {
				...input,
				lines: [{ stockItemId: randomUUID(), quantityDelta: "-1", inventoryValueDelta: "-2" }],
			} ),
		).toThrow( InvalidPostingCommandError );
	} );

	it( "reserves empty postings for the fixed stocktake source", () => {
		const input = { ...command(), lines: [] };

		expect( () => normalizePostingCommand( input ) ).toThrow( InvalidPostingCommandError );
		expect( normalizeStocktakePostingCommand( input ) ).toMatchObject( {
			sourceType: "stocktake",
			lines: [],
		} );
	} );
} );
