import { createHash } from "node:crypto";
import {
	parseMoney,
	parseQuantity,
	serializeMoney,
	serializeQuantity,
	type DecimalString,
} from "@/modules/inventory/domain/decimal";

export type InventoryPostingLineInput = Readonly<{
	stockItemId: string;
	quantityDelta: DecimalString;
	inventoryValueDelta: DecimalString | null;
}>;

export type InventoryPostingCommand = Readonly<{
	commandId: string;
	idempotencyKey: string;
	shopId: string;
	sourceType: string;
	sourceId: string;
	effectiveAt: string;
	lines: readonly InventoryPostingLineInput[];
}>;

export type StocktakeInventoryPostingCommand = Readonly<
	Omit<InventoryPostingCommand, "sourceType">
>;

export type NormalizedInventoryPostingCommand = InventoryPostingCommand;

export class InvalidPostingCommandError extends Error {
	readonly code = "invalid_posting_command";

	constructor( message: string ) {
		super( message );
		this.name = "InvalidPostingCommandError";
	}
}

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const sourceTypePattern = /^[a-z][a-z0-9_.-]{0,63}$/;

function assertUuid( value: string, fieldName: string ) {
	if ( !uuidPattern.test( value ) ) {
		throw new InvalidPostingCommandError( `${fieldName} must be a UUID.` );
	}

	return value.toLowerCase();
}

function normalizeBoundedText( value: string, fieldName: string, maximumLength: number ) {
	const normalized = value.trim();

	if ( !normalized || normalized.length > maximumLength ) {
		throw new InvalidPostingCommandError( `${fieldName} is invalid.` );
	}

	return normalized;
}

function normalizeLine( line: InventoryPostingLineInput ): InventoryPostingLineInput {
	const quantityDelta = parseQuantity( line.quantityDelta, {
		allowNegative: true,
		allowZero: false,
	} );

	if ( quantityDelta.isNegative() && line.inventoryValueDelta !== null ) {
		throw new InvalidPostingCommandError(
			"Outbound inventory value is derived from the current weighted cost.",
		);
	}

	const inventoryValueDelta =
		line.inventoryValueDelta === null ? null : serializeMoney( parseMoney( line.inventoryValueDelta ) );

	return {
		stockItemId: assertUuid( line.stockItemId, "stockItemId" ),
		quantityDelta: serializeQuantity( quantityDelta ),
		inventoryValueDelta,
	};
}

function normalizeCommand(
	command: InventoryPostingCommand,
	allowEmpty: boolean,
): NormalizedInventoryPostingCommand {
	if ( command.lines.length === 0 && !allowEmpty ) {
		throw new InvalidPostingCommandError( "At least one inventory movement is required." );
	}

	const lines = command.lines
		.map( normalizeLine )
		.sort( ( left, right ) => left.stockItemId.localeCompare( right.stockItemId ) );

	if ( new Set( lines.map( ( line ) => line.stockItemId ) ).size !== lines.length ) {
		throw new InvalidPostingCommandError( "A posting can contain only one line per stock item." );
	}

	const sourceType = normalizeBoundedText( command.sourceType, "sourceType", 64 );

	if ( !sourceTypePattern.test( sourceType ) ) {
		throw new InvalidPostingCommandError( "sourceType has an unsupported format." );
	}

	const effectiveAt = new Date( command.effectiveAt );

	if ( Number.isNaN( effectiveAt.getTime() ) ) {
		throw new InvalidPostingCommandError( "effectiveAt must be a valid timestamp." );
	}

	return {
		commandId: assertUuid( command.commandId, "commandId" ),
		idempotencyKey: normalizeBoundedText( command.idempotencyKey, "idempotencyKey", 200 ),
		shopId: assertUuid( command.shopId, "shopId" ),
		sourceType,
		sourceId: normalizeBoundedText( command.sourceId, "sourceId", 200 ),
		effectiveAt: effectiveAt.toISOString(),
		lines,
	};
}

export function normalizePostingCommand( command: InventoryPostingCommand ) {
	return normalizeCommand( command, false );
}

export function normalizeStocktakePostingCommand( command: StocktakeInventoryPostingCommand ) {
	return normalizeCommand( { ...command, sourceType: "stocktake" }, true );
}

export function fingerprintPostingCommand( command: NormalizedInventoryPostingCommand ) {
	const canonicalPayload = JSON.stringify( { version: 1, ...command } );

	return createHash( "sha256" ).update( canonicalPayload ).digest( "hex" );
}
