import { createHash } from "node:crypto";
import {
	ExactDecimal,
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

export type MaterialTransferPostingCommand = Readonly<{
	commandId: string;
	idempotencyKey: string;
	shopId: string;
	sourceType: string;
	sourceId: string;
	effectiveAt: string;
	inputs: readonly Readonly<{
		stockItemId: string;
		quantity: DecimalString;
	}>[];
	output: Readonly<{
		stockItemId: string;
		quantity: DecimalString;
	}>;
}>;

export type NormalizedInventoryPostingCommand = InventoryPostingCommand;
export type NormalizedMaterialTransferPostingCommand = MaterialTransferPostingCommand;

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

export function normalizeMaterialTransferPostingCommand(
	command: MaterialTransferPostingCommand,
): NormalizedMaterialTransferPostingCommand {
	if ( command.inputs.length === 0 ) {
		throw new InvalidPostingCommandError( "A material transfer requires at least one input." );
	}

	const inputs = command.inputs
		.map( ( line ) => ( {
			stockItemId: assertUuid( line.stockItemId, "stockItemId" ),
			quantity: serializeQuantity( parseQuantity( line.quantity, { allowZero: false } ) ),
		} ) )
		.sort( ( left, right ) => left.stockItemId.localeCompare( right.stockItemId ) );
	const output = {
		stockItemId: assertUuid( command.output.stockItemId, "stockItemId" ),
		quantity: serializeQuantity( parseQuantity( command.output.quantity, { allowZero: false } ) ),
	};

	if ( new Set( inputs.map( ( line ) => line.stockItemId ) ).size !== inputs.length ) {
		throw new InvalidPostingCommandError( "A material transfer can use each input only once." );
	}

	if ( inputs.some( ( line ) => line.stockItemId === output.stockItemId ) ) {
		throw new InvalidPostingCommandError( "The material output must differ from every input." );
	}

	const normalized = normalizeCommand(
		{
			commandId: command.commandId,
			idempotencyKey: command.idempotencyKey,
			shopId: command.shopId,
			sourceType: command.sourceType,
			sourceId: command.sourceId,
			effectiveAt: command.effectiveAt,
			lines: [
				...inputs.map( ( line ) => ( {
					stockItemId: line.stockItemId,
					quantityDelta: serializeQuantity( new ExactDecimal( line.quantity ).neg() ),
					inventoryValueDelta: null,
				} ) ),
				{
					stockItemId: output.stockItemId,
					quantityDelta: output.quantity,
					inventoryValueDelta: "0",
				},
			],
		},
		false,
	);

	return {
		commandId: normalized.commandId,
		idempotencyKey: normalized.idempotencyKey,
		shopId: normalized.shopId,
		sourceType: normalized.sourceType,
		sourceId: normalized.sourceId,
		effectiveAt: normalized.effectiveAt,
		inputs,
		output,
	};
}

function fingerprintPayload( payload: object ) {
	return createHash( "sha256" ).update( JSON.stringify( payload ) ).digest( "hex" );
}

export function fingerprintPostingCommand( command: NormalizedInventoryPostingCommand ) {
	return fingerprintPayload( { version: 1, ...command } );
}

export function fingerprintMaterialTransferPostingCommand(
	command: NormalizedMaterialTransferPostingCommand,
) {
	return fingerprintPayload( { version: 1, kind: "material_transfer", ...command } );
}
