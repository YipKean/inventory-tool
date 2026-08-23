"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useActionState, useEffect, useState } from "react";
import { productionAction, type ProductionActionState } from "@/app/actions/production";
import { getUnit, unitDefinitions } from "@/modules/catalog/domain/units";
import { ExactDecimal, parseQuantity } from "@/modules/inventory/domain/decimal";
import type { ProductionItemOption } from "@/platform/web/production-view-models";
import { formatMoney } from "@/platform/i18n/format";

type EditableLine = Readonly<{
	key: number;
	stockItemId: string;
	quantity: string;
	unitCode: string;
}>;

export type ProductionBatchInitialValue = Readonly<{
	producedAt: string;
	notes: string;
	outputStockItemId: string;
	outputQuantity: string;
	outputUnitCode: string;
	inputs: readonly Readonly<{
		stockItemId: string;
		quantity: string;
		unitCode: string;
	}>[];
}>;

const initialActionState: ProductionActionState = { status: "idle" };

function unitsFor( item: ProductionItemOption | undefined ) {
	return Object.values( unitDefinitions ).filter( ( unit ) => unit.dimension === item?.dimension );
}

function calculateEstimate(
	items: readonly ProductionItemOption[],
	lines: readonly EditableLine[],
	outputStockItemId: string,
	outputQuantity: string,
	outputUnitCode: string,
) {
	try {
		if ( new Set( lines.map( ( line ) => line.stockItemId ) ).size !== lines.length ) {
			return { status: "duplicate" as const };
		}

		if ( lines.some( ( line ) => line.stockItemId === outputStockItemId ) ) {
			return { status: "same_item" as const };
		}

		let materialValue = new ExactDecimal( 0 );

		for ( const line of lines ) {
			const item = items.find( ( candidate ) => candidate.id === line.stockItemId );

			if ( !item?.averageUnitCost ) {
				return { status: "unknown_cost" as const };
			}

			const quantity = parseQuantity( line.quantity, { allowZero: false } );
			const unit = getUnit( line.unitCode );
			const baseQuantity = quantity.mul( unit.toBaseFactor );

			if ( baseQuantity.gt( item.quantity ) ) {
				return { status: "insufficient_stock" as const };
			}

			materialValue = materialValue.add( baseQuantity.mul( item.averageUnitCost ) );
		}

		const outputBaseQuantity = parseQuantity( outputQuantity, { allowZero: false } ).mul(
			getUnit( outputUnitCode ).toBaseFactor,
		);

		return {
			status: "ready" as const,
			materialValue: materialValue.toString(),
			outputUnitCost: materialValue.div( outputBaseQuantity ).toString(),
		};
	} catch {
		return { status: "invalid" as const };
	}
}

export function ProductionBatchForm( {
	shopId,
	productionBatchId,
	items,
	initialValue,
	commandId,
	idempotencyKey,
}: Readonly<{
	shopId: string;
	productionBatchId?: string;
	items: readonly ProductionItemOption[];
	initialValue: ProductionBatchInitialValue;
	commandId: string;
	idempotencyKey: string;
}> ) {
	const t = useTranslations( "production" );
	const [state, action, pending] = useActionState( productionAction, initialActionState );
	const [dirty, setDirty] = useState( false );
	const [producedAt, setProducedAt] = useState( initialValue.producedAt );
	const [notes, setNotes] = useState( initialValue.notes );
	const [outputStockItemId, setOutputStockItemId] = useState( initialValue.outputStockItemId );
	const [outputQuantity, setOutputQuantity] = useState( initialValue.outputQuantity );
	const [outputUnitCode, setOutputUnitCode] = useState( initialValue.outputUnitCode );
	const [lines, setLines] = useState<readonly EditableLine[]>(
		initialValue.inputs.map( ( line, key ) => ( { ...line, key } ) ),
	);
	const outputItem = items.find( ( item ) => item.id === outputStockItemId );
	const estimate = calculateEstimate(
		items,
		lines,
		outputStockItemId,
		outputQuantity,
		outputUnitCode,
	);

	useEffect( () => {
		if ( state.status === "success" && state.messageKey === "saved" ) {
			setDirty( false );
		}
	}, [state] );

	const change = ( work: () => void ) => {
		work();
		setDirty( true );
	};
	const updateLine = ( key: number, update: Partial<EditableLine> ) => {
		change( () =>
			setLines( ( current ) =>
				current.map( ( line ) => ( line.key === key ? { ...line, ...update } : line ) ),
			),
		);
	};
	const addLine = () => {
		const item = items.find(
			( candidate ) =>
				candidate.id !== outputStockItemId &&
				!lines.some( ( line ) => line.stockItemId === candidate.id ),
		);

		if ( !item ) {
			return;
		}

		change( () =>
			setLines( ( current ) => [
				...current,
				{
					key: Math.max( -1, ...current.map( ( line ) => line.key ) ) + 1,
					stockItemId: item.id,
					quantity: "1",
					unitCode: item.unitCode,
				},
			] ),
		);
	};
	const message = state.messageKey ? t( state.messageKey ) : null;
	const estimateMessage = t( `estimate.${estimate.status}` );
	const fieldErrors = Object.values( state.fieldErrors ?? {} ).flat();
	const errorDescriptionId = fieldErrors.length ? "production-form-errors" : undefined;

	return (
		<form action={action} className="production-form">
			<input name="shopId" type="hidden" value={shopId} />
			{productionBatchId ? (
				<input name="productionBatchId" type="hidden" value={productionBatchId} />
			) : null}
			<input name="commandId" type="hidden" value={commandId} />
			<input name="idempotencyKey" type="hidden" value={idempotencyKey} />

			<div className="production-fields two-columns">
				<label>
					<span>{t( "producedAt" )}</span>
					<input
						aria-describedby={errorDescriptionId}
						aria-invalid={Boolean( state.fieldErrors?.producedAt )}
						name="producedAt"
						required
						type="datetime-local"
						value={producedAt}
						onChange={( event ) => change( () => setProducedAt( event.target.value ) )}
					/>
				</label>
				<label>
					<span>{t( "notes" )}</span>
					<input
						aria-describedby={errorDescriptionId}
						aria-invalid={Boolean( state.fieldErrors?.notes )}
						maxLength={2_000}
						name="notes"
						value={notes}
						onChange={( event ) => change( () => setNotes( event.target.value ) )}
					/>
				</label>
			</div>

			<fieldset className="production-output">
				<legend>{t( "output" )}</legend>
				<div className="production-fields">
					<label className="wide-field">
						<span>{t( "stockItem" )}</span>
						<select
							aria-describedby={errorDescriptionId}
							aria-invalid={Boolean( state.fieldErrors?.outputStockItemId )}
							name="outputStockItemId"
							required
							value={outputStockItemId}
							onChange={( event ) => {
								const item = items.find( ( option ) => option.id === event.target.value );
								change( () => {
									setOutputStockItemId( event.target.value );
									setOutputUnitCode( item?.unitCode ?? "each" );
								} );
							}}
						>
							{items.map( ( item ) => (
								<option key={item.id} value={item.id}>
									{item.name}
								</option>
							) )}
						</select>
					</label>
					<label>
						<span>{t( "actualYield" )}</span>
						<input
							aria-describedby={errorDescriptionId}
							aria-invalid={Boolean( state.fieldErrors?.outputQuantity )}
							inputMode="decimal"
							min="0.000001"
							name="outputQuantity"
							required
							step="any"
							type="number"
							value={outputQuantity}
							onChange={( event ) => change( () => setOutputQuantity( event.target.value ) )}
						/>
					</label>
					<label>
						<span>{t( "unit" )}</span>
						<select
							aria-describedby={errorDescriptionId}
							aria-invalid={Boolean( state.fieldErrors?.outputUnitCode )}
							name="outputUnitCode"
							value={outputUnitCode}
							onChange={( event ) => change( () => setOutputUnitCode( event.target.value ) )}
						>
							{unitsFor( outputItem ).map( ( unit ) => (
								<option key={unit.code} value={unit.code}>
									{unit.code}
								</option>
							) )}
						</select>
					</label>
				</div>
			</fieldset>

			<fieldset className="production-inputs">
				<legend>{t( "inputs" )}</legend>
				{lines.map( ( line, index ) => {
					const item = items.find( ( option ) => option.id === line.stockItemId );

					return (
						<div className="production-input-row" key={line.key}>
							<label className="wide-field">
								<span>{t( "inputNumber", { number: index + 1 } )}</span>
								<select
									aria-describedby={errorDescriptionId}
									aria-invalid={Boolean( state.fieldErrors?.inputStockItemIds )}
									name="inputStockItemId"
									value={line.stockItemId}
									onChange={( event ) => {
										const selected = items.find( ( option ) => option.id === event.target.value );
										updateLine( line.key, {
											stockItemId: event.target.value,
											unitCode: selected?.unitCode ?? "each",
										} );
									}}
								>
									{items.map( ( option ) => (
										<option key={option.id} value={option.id}>
											{option.name}
										</option>
									) )}
								</select>
							</label>
							<label>
								<span>{t( "quantityUsed" )}</span>
								<input
									aria-describedby={errorDescriptionId}
									aria-invalid={Boolean( state.fieldErrors?.inputQuantities )}
									inputMode="decimal"
									min="0.000001"
									name="inputQuantity"
									required
									step="any"
									type="number"
									value={line.quantity}
									onChange={( event ) => updateLine( line.key, { quantity: event.target.value } )}
								/>
							</label>
							<label>
								<span>{t( "unit" )}</span>
								<select
									aria-describedby={errorDescriptionId}
									aria-invalid={Boolean( state.fieldErrors?.inputUnitCodes )}
									name="inputUnitCode"
									value={line.unitCode}
									onChange={( event ) => updateLine( line.key, { unitCode: event.target.value } )}
								>
									{unitsFor( item ).map( ( unit ) => (
										<option key={unit.code} value={unit.code}>
											{unit.code}
										</option>
									) )}
								</select>
							</label>
							<button
								aria-label={t( "removeInput", { number: index + 1 } )}
								className="button danger"
								disabled={lines.length === 1}
								type="button"
								onClick={() => change( () => setLines( ( current ) => current.filter( ( row ) => row.key !== line.key ) ) )}
							>
								{t( "remove" )}
							</button>
						</div>
					);
				} )}
				<button className="button secondary" type="button" onClick={addLine}>
					{t( "addInput" )}
				</button>
			</fieldset>

			<aside className="production-estimate" aria-live="polite">
				<div>
					<span>{t( "currentEstimate" )}</span>
					<strong>
						{estimate.status === "ready" ? formatMoney( estimate.materialValue ) : "—"}
					</strong>
				</div>
				<div>
					<span>{t( "estimatedUnitCost" )}</span>
					<strong>
						{estimate.status === "ready"
							? `${formatMoney( estimate.outputUnitCost, 6 )} / ${outputItem?.dimension === "mass" ? "g" : outputItem?.dimension === "volume" ? "ml" : "each"}`
							: "—"}
					</strong>
				</div>
				<p>{estimateMessage}</p>
			</aside>

			{state.status !== "idle" ? (
				<div className={state.status === "error" ? "form-error" : "notice"} role={state.status === "error" ? "alert" : "status"}>
					<div>
						<strong>{message}</strong>
						{fieldErrors.length ? (
							<ul id="production-form-errors">
								{fieldErrors.map( ( error ) => <li key={error}>{error}</li> )}
							</ul>
						) : null}
					</div>
					{state.resultHref ? <Link href={state.resultHref}>{t( "openBatch" )}</Link> : null}
				</div>
			) : null}

			<div className="page-actions">
				<button
					className="button"
					disabled={pending || items.length < 2}
					name="intent"
					type="submit"
					value={productionBatchId ? "production.update" : "production.create"}
				>
					{pending ? t( "saving" ) : t( "saveDraft" )}
				</button>
				{productionBatchId ? (
					<>
						<button
							className="button secondary"
							disabled={pending || dirty || estimate.status !== "ready"}
							formNoValidate
							name="intent"
							type="submit"
							value="production.post"
						>
							{t( "postSavedDraft" )}
						</button>
						<button
							className="button danger"
							disabled={pending}
							formNoValidate
							name="intent"
							type="submit"
							value="production.delete"
						>
							{t( "deleteDraft" )}
						</button>
					</>
				) : null}
			</div>
			{dirty && productionBatchId ? <p className="form-hint">{t( "saveBeforePosting" )}</p> : null}
		</form>
	);
}
