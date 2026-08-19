"use client";

import { Calculator, Plus, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { useMemo, useRef, useState } from "react";
import { calculateScratchCost, type CostLineInput } from "@/modules/costing/domain/calculator";
import { canonicalUnitFor, getUnit, type InventoryDimension } from "@/modules/catalog/domain/units";
import type { DecimalString } from "@/modules/inventory/domain/decimal";
import { formatMoney } from "@/platform/i18n/format";

export type CalculatorItemOption = Readonly<{
	id: string;
	name: string;
	dimension: InventoryDimension;
	averageUnitCost: DecimalString | null;
}>;

type CalculatorRow = Readonly<{ rowId: string; input: CostLineInput }>;

function directLine( rowId: string, item?: CalculatorItemOption ): CalculatorRow {
	return {
		rowId,
		input: {
			type: "direct",
			stockItemId: item?.id ?? "",
			quantity: "1",
			unitCode: canonicalUnitFor( item?.dimension ?? "mass" ),
		},
	};
}

function yieldLine( rowId: string, item?: CalculatorItemOption ): CalculatorRow {
	return {
		rowId,
		input: {
			type: "yield",
			stockItemId: item?.id ?? "",
			sourceQuantity: "1",
			sourceUnitCode: canonicalUnitFor( item?.dimension ?? "mass" ),
			outputQuantity: "1",
			outputUnitCode: "ml",
			outputUsed: "1",
			outputUsedUnitCode: "ml",
		},
	};
}

const unitOptions = ["mg", "g", "kg", "ml", "l", "each"] as const;

export function ScratchCalculator( {
	items,
	initialLines,
	fixtureLabel,
}: Readonly<{
	items: readonly CalculatorItemOption[];
	initialLines?: readonly CostLineInput[];
	fixtureLabel?: string;
}> ) {
	const t = useTranslations( "calculator" );
	const nextId = useRef( 1 );
	const [rows, setRows] = useState<readonly CalculatorRow[]>( () => {
		if ( initialLines?.length ) {
			return initialLines.map( ( input, index ) => ( { rowId: `initial-${index}`, input } ) );
		}

		return [directLine( "initial-0", items[0] )];
	} );
	const calculation = useMemo( () => {
		try {
			return {
				result: calculateScratchCost(
					rows.map( ( row ) => row.input ),
					items.map( ( item ) => ( {
						stockItemId: item.id,
						dimension: item.dimension,
						averageUnitCost: item.averageUnitCost,
					} ) ),
				),
				error: null,
			};
		} catch {
			return { result: null, error: t( "invalidInput" ) };
		}
	}, [items, rows, t] );

	function replaceRow( rowId: string, input: CostLineInput ) {
		setRows( ( current ) => current.map( ( row ) => ( row.rowId === rowId ? { rowId, input } : row ) ) );
	}

	function addLine() {
		const rowId = `line-${nextId.current++}`;
		setRows( ( current ) => [...current, directLine( rowId, items[0] )] );
	}

	function removeLine( rowId: string ) {
		setRows( ( current ) => current.filter( ( row ) => row.rowId !== rowId ) );
	}

	return (
		<section className="calculator-panel" aria-labelledby="calculator-heading">
			<div className="surface-heading">
				<span className="surface-icon">
					<Calculator size={20} aria-hidden="true" />
				</span>
				<div>
					<p className="state-kicker">{fixtureLabel ?? t( "readOnlyLabel" )}</p>
					<h2 id="calculator-heading">{t( "heading" )}</h2>
					<p>{t( "description" )}</p>
				</div>
			</div>

			<form className="calculator-form" onSubmit={( event ) => event.preventDefault()} noValidate>
				<div className="calculator-lines">
					{rows.map( ( row, index ) => {
						const item = items.find( ( option ) => option.id === row.input.stockItemId );
						const lineResult = calculation.result?.lines[index];

						return (
							<fieldset className="calculator-line" key={row.rowId}>
								<legend>{t( "lineLegend", { number: index + 1 } )}</legend>
								<div className="form-grid">
									<label>
										<span>{t( "lineType" )}</span>
										<select
											aria-label={t( "lineTypeLabel", { number: index + 1 } )}
											value={row.input.type}
											onChange={( event ) =>
												replaceRow(
													row.rowId,
													event.target.value === "yield"
														? yieldLine( row.rowId, item ?? items[0] ).input
														: directLine( row.rowId, item ?? items[0] ).input,
												)
											}
										>
											<option value="direct">{t( "direct" )}</option>
											<option value="yield">{t( "yield" )}</option>
										</select>
									</label>
									<label>
										<span>{t( "stockItem" )}</span>
										<select
											value={row.input.stockItemId}
											onChange={( event ) => {
												const selected = items.find( ( option ) => option.id === event.target.value );
												const base =
													row.input.type === "direct"
														? directLine( row.rowId, selected ).input
														: yieldLine( row.rowId, selected ).input;
												replaceRow( row.rowId, base );
											}}
										>
											{items.map( ( option ) => (
												<option key={option.id} value={option.id}>
													{option.name}
												</option>
											) )}
										</select>
									</label>
									{row.input.type === "direct" ? (
										<QuantityFields
											label={t( "quantityUsed" )}
											quantity={row.input.quantity}
											unitCode={row.input.unitCode}
											allowedDimension={item?.dimension ?? "mass"}
											errorId={calculation.error ? "calculator-error" : undefined}
											onChange={( quantity, unitCode ) =>
												replaceRow( row.rowId, {
													type: "direct",
													stockItemId: row.input.stockItemId,
													quantity,
													unitCode,
												} )
											}
										/>
									) : (
										<YieldFields
											input={row.input}
											sourceDimension={item?.dimension ?? "mass"}
											errorId={calculation.error ? "calculator-error" : undefined}
											onChange={( input ) => replaceRow( row.rowId, input )}
										/>
									)}
								</div>
								<div className="line-footer">
									<strong>
										{lineResult?.cost === null
											? t( "incomplete" )
											: formatMoney( lineResult?.cost ?? "0" )}
									</strong>
									<button
										className="icon-button danger"
										type="button"
										aria-label={t( "removeLine", { number: index + 1 } )}
										onClick={() => removeLine( row.rowId )}
									>
										<Trash2 size={18} aria-hidden="true" />
									</button>
								</div>
							</fieldset>
						);
					} )}
				</div>
				<button className="button secondary" type="button" onClick={addLine}>
					<Plus size={18} aria-hidden="true" />
					{t( "addLine" )}
				</button>
				{calculation.error ? (
					<p className="field-error" id="calculator-error" role="alert">
						{calculation.error}
					</p>
				) : null}
				<div className="calculator-total" aria-live="polite">
					<span>
						{calculation.result?.status === "incomplete" ? t( "knownSubtotal" ) : t( "total" )}
					</span>
					<strong>
						{calculation.result ? formatMoney( calculation.result.knownSubtotal ) : t( "unavailable" )}
					</strong>
					{calculation.result?.status === "incomplete" ? (
						<small>{t( "incompleteTotal" )}</small>
					) : null}
				</div>
			</form>
		</section>
	);
}

function QuantityFields( {
	label,
	quantity,
	unitCode,
	allowedDimension,
	errorId,
	onChange,
}: Readonly<{
	label: string;
	quantity: DecimalString;
	unitCode: string;
	allowedDimension?: InventoryDimension;
	errorId?: string;
	onChange: ( quantity: string, unitCode: string ) => void;
}> ) {
	const t = useTranslations( "calculator" );
	const compatibleUnits = allowedDimension
		? unitOptions.filter( ( unit ) => getUnit( unit ).dimension === allowedDimension )
		: unitOptions;

	return (
		<div className="quantity-fields">
			<label>
				<span>{label}</span>
				<input
					aria-describedby={errorId}
					aria-invalid={Boolean( errorId )}
					inputMode="decimal"
					value={quantity}
					onChange={( event ) => onChange( event.target.value, unitCode )}
				/>
			</label>
			<label>
				<span>{t( "unit" )}</span>
				<select value={unitCode} onChange={( event ) => onChange( quantity, event.target.value )}>
					{compatibleUnits.map( ( unit ) => (
						<option key={unit}>{unit}</option>
					) )}
				</select>
			</label>
		</div>
	);
}

function YieldFields( {
	input,
	sourceDimension,
	errorId,
	onChange,
}: Readonly<{
	input: Extract<CostLineInput, { type: "yield" }>;
	sourceDimension: InventoryDimension;
	errorId?: string;
	onChange: ( input: Extract<CostLineInput, { type: "yield" }> ) => void;
}> ) {
	const t = useTranslations( "calculator" );
	const outputDimension = getUnit( input.outputUnitCode ).dimension;

	return (
		<>
			<QuantityFields
				label={t( "sourceQuantity" )}
				quantity={input.sourceQuantity}
				unitCode={input.sourceUnitCode}
				allowedDimension={sourceDimension}
				errorId={errorId}
				onChange={( sourceQuantity, sourceUnitCode ) =>
					onChange( { ...input, sourceQuantity, sourceUnitCode } )
				}
			/>
			<QuantityFields
				label={t( "outputYield" )}
				quantity={input.outputQuantity}
				unitCode={input.outputUnitCode}
				errorId={errorId}
				onChange={( outputQuantity, outputUnitCode ) => {
					const nextDimension = getUnit( outputUnitCode ).dimension;
					const outputUsedUnitCode =
						getUnit( input.outputUsedUnitCode ).dimension === nextDimension
							? input.outputUsedUnitCode
							: canonicalUnitFor( nextDimension );
					onChange( { ...input, outputQuantity, outputUnitCode, outputUsedUnitCode } );
				}}
			/>
			<QuantityFields
				label={t( "outputUsed" )}
				quantity={input.outputUsed}
				unitCode={input.outputUsedUnitCode}
				allowedDimension={outputDimension}
				errorId={errorId}
				onChange={( outputUsed, outputUsedUnitCode ) =>
					onChange( { ...input, outputUsed, outputUsedUnitCode } )
				}
			/>
		</>
	);
}
