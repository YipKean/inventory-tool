"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { foundationAction, type FoundationActionState } from "@/app/actions/foundation";

export type FoundationFormKind =
	| "shops"
	| "assignments"
	| "invitations"
	| "catalog"
	| "item"
	| "receiptNew"
	| "receiptDetail"
	| "clone"
	| "stocktakes"
	| "stocktakeDetail";

export type FoundationFormLabels = Readonly<{
	formTitle: string;
	name: string;
	email: string;
	role: string;
	manager: string;
	staff: string;
	membership: string;
	shop: string;
	shops: string;
	item: string;
	sku: string;
	description: string;
	dimension: string;
	mass: string;
	volume: string;
	count: string;
	cycle: string;
	full: string;
	unit: string;
	threshold: string;
	supplier: string;
	reference: string;
	notes: string;
	receivedAt: string;
	packCount: string;
	amountPerPack: string;
	pricePerPack: string;
	openingQuantity: string;
	totalCost: string;
	confirmCost: string;
	reason: string;
	countedAt: string;
	countedQuantity: string;
	explicitInventoryValue: string;
	confirmValuation: string;
	submit: string;
	post: string;
	archive: string;
	delete: string;
	finalize: string;
	saved: string;
	posted: string;
	archived: string;
	deleted: string;
	cloned: string;
	finalized: string;
	invitationCreated: string;
	failed: string;
	rawToken: string;
	openResult: string;
}>;

type Option = Readonly<{ id: string; label: string; meta?: string }>;

const initialState: FoundationActionState = { status: "idle" };

export function FoundationActionForm( {
	kind,
	shopId,
	organizationId,
	entityId,
	options,
	commandId,
	idempotencyKey,
	labels,
	canFinalize = false,
}: Readonly<{
	kind: FoundationFormKind;
	shopId?: string;
	organizationId?: string;
	entityId?: string;
	options: readonly Option[];
	commandId: string;
	idempotencyKey: string;
	labels: FoundationFormLabels;
	canFinalize?: boolean;
}> ) {
	const [state, action, pending] = useActionState( foundationAction, initialState );
	const message = state.messageKey ? labels[state.messageKey as keyof FoundationFormLabels] : null;

	return (
		<form action={action} className="form-stack operational-form">
			<h3>{labels.formTitle}</h3>
			{shopId ? <input name="shopId" type="hidden" value={shopId} /> : null}
			{organizationId ? <input name="organizationId" type="hidden" value={organizationId} /> : null}
			<input name="commandId" type="hidden" value={commandId} />
			<input name="idempotencyKey" type="hidden" value={idempotencyKey} />
			<Fields kind={kind} entityId={entityId} labels={labels} options={options} />
			{state.status !== "idle" ? (
				<p
					className={state.status === "error" ? "form-error" : "notice"}
					role={state.status === "error" ? "alert" : "status"}
				>
					{message}
					{state.rawToken ? ` ${labels.rawToken}: ${state.rawToken}` : null}
					{state.resultHref ? <Link href={state.resultHref}>{labels.openResult}</Link> : null}
				</p>
			) : null}
			<ActionButtons kind={kind} labels={labels} pending={pending} canFinalize={canFinalize} />
		</form>
	);
}

function Input( {
	label,
	name,
	...properties
}: Readonly<{
	label: string;
	name: string;
	type?: string;
	required?: boolean;
	defaultValue?: string;
}> ) {
	return (
		<label>
			<span>{label}</span>
			<input name={name} {...properties} />
		</label>
	);
}

function Select( {
	label,
	name,
	options,
}: Readonly<{
	label: string;
	name: string;
	options: readonly Readonly<{ value: string; label: string }>[];
}> ) {
	return (
		<label>
			<span>{label}</span>
			<select name={name} required>
				{options.map( ( option ) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				) )}
			</select>
		</label>
	);
}

function Fields( {
	kind,
	entityId,
	labels,
	options,
}: Readonly<{
	kind: FoundationFormKind;
	entityId?: string;
	labels: FoundationFormLabels;
	options: readonly Option[];
}> ) {
	if ( kind === "shops" ) {
		return <Input label={labels.name} name="name" required />;
	}
	if ( kind === "invitations" ) {
		return (
			<>
				<Input label={labels.email} name="email" type="email" required />
				<Select
					label={labels.role}
					name="role"
					options={[
						{ value: "manager", label: labels.manager },
						{ value: "staff", label: labels.staff },
					]}
				/>
				<ShopCheckboxes labels={labels} options={options} />
			</>
		);
	}
	if ( kind === "assignments" ) {
		return (
			<>
				<Select
					label={labels.membership}
					name="membershipId"
					options={options
						.filter( ( option ) => option.meta === "membership" )
						.map( ( option ) => ( { value: option.id, label: option.label } ) )}
				/>
				<ShopCheckboxes labels={labels} options={options} />
			</>
		);
	}
	if ( kind === "catalog" ) {
		return (
			<>
				<Input label={labels.name} name="name" required />
				<Input label={labels.sku} name="sku" />
				<Input label={labels.description} name="description" />
				<Select
					label={labels.dimension}
					name="dimension"
					options={[
						{ value: "mass", label: labels.mass },
						{ value: "volume", label: labels.volume },
						{ value: "count", label: labels.count },
					]}
				/>
				<Input defaultValue="g" label={labels.unit} name="unitCode" required />
				<Input label={labels.threshold} name="threshold" />
			</>
		);
	}
	if ( kind === "item" ) {
		return (
			<>
				<input name="stockItemId" type="hidden" value={entityId} />
				<Input label={labels.name} name="name" required />
				<Input label={labels.sku} name="sku" />
				<Input label={labels.description} name="description" />
				<Input defaultValue="g" label={labels.unit} name="unitCode" required />
			</>
		);
	}
	if ( kind === "receiptNew" || kind === "receiptDetail" ) {
		return (
			<>
				{entityId ? <input name="receiptId" type="hidden" value={entityId} /> : null}
				<Input label={labels.supplier} name="supplier" />
				<Input label={labels.reference} name="reference" />
				<Input label={labels.notes} name="notes" />
				<Input
					defaultValue={new Date().toISOString()}
					label={labels.receivedAt}
					name="receivedAt"
					required
				/>
				<Select
					label={labels.item}
					name="stockItemId"
					options={options.map( ( option ) => ( { value: option.id, label: option.label } ) )}
				/>
				<Input defaultValue="1" label={labels.packCount} name="packCount" required />
				<Input defaultValue="1" label={labels.amountPerPack} name="amountPerPack" required />
				<Input defaultValue="each" label={labels.unit} name="unitCode" required />
				<Input defaultValue="0" label={labels.pricePerPack} name="pricePerPack" required />
			</>
		);
	}
	if ( kind === "clone" ) {
		return (
			<>
				<input name="stockItemId" type="hidden" value={entityId} />
				<Select
					label={labels.shop}
					name="destinationShopId"
					options={options.map( ( option ) => ( { value: option.id, label: option.label } ) )}
				/>
				<Input defaultValue="0" label={labels.openingQuantity} name="openingQuantity" required />
				<Input defaultValue="g" label={labels.unit} name="unitCode" required />
				<Input label={labels.totalCost} name="totalCost" />
				<label className="check-field">
					<input name="costConfirmed" type="checkbox" /> <span>{labels.confirmCost}</span>
				</label>
			</>
		);
	}
	if ( kind === "stocktakes" ) {
		return <StocktakeCreateFields labels={labels} options={options} />;
	}

	return (
		<>
			<input name="stocktakeId" type="hidden" value={entityId} />
			<Select
				label={labels.item}
				name="stockItemId"
				options={options.map( ( option ) => ( { value: option.id, label: option.label } ) )}
			/>
			<Input defaultValue="0" label={labels.countedQuantity} name="countedQuantity" required />
			<Input
				defaultValue={options[0]?.meta ?? "each"}
				label={labels.unit}
				name="unitCode"
				required
			/>
			<Input label={labels.explicitInventoryValue} name="explicitInventoryValue" />
			<label className="check-field">
				<input name="valuationConfirmed" type="checkbox" /> <span>{labels.confirmValuation}</span>
			</label>
		</>
	);
}

function ShopCheckboxes( {
	labels,
	options,
}: Readonly<{
	labels: FoundationFormLabels;
	options: readonly Option[];
}> ) {
	return (
		<fieldset>
			<legend>{labels.shops}</legend>
			{options
				.filter( ( option ) => option.meta === "shop" )
				.map( ( option ) => (
					<label className="check-field" key={option.id}>
						<input name="shopId" type="checkbox" value={option.id} />
						<span>{option.label}</span>
					</label>
				) )}
		</fieldset>
	);
}

function StocktakeCreateFields( {
	labels,
	options,
}: Readonly<{
	labels: FoundationFormLabels;
	options: readonly Option[];
}> ) {
	const [type, setType] = useState<"cycle" | "full">( "cycle" );

	return (
		<>
			<label>
				<span>{labels.count}</span>
				<select
					name="type"
					value={type}
					onChange={( event ) => setType( event.target.value as "cycle" | "full" )}
				>
					<option value="cycle">{labels.cycle}</option>
					<option value="full">{labels.full}</option>
				</select>
			</label>
			<Input label={labels.reason} name="reason" />
			<Input
				defaultValue={new Date().toISOString()}
				label={labels.countedAt}
				name="countedAt"
				required
			/>
			{type === "cycle" ? (
				<>
					<Select
						label={labels.item}
						name="stockItemId"
						options={options.map( ( option ) => ( { value: option.id, label: option.label } ) )}
					/>
					<Input defaultValue="0" label={labels.countedQuantity} name="countedQuantity" required />
					<Input
						defaultValue={options[0]?.meta ?? "each"}
						label={labels.unit}
						name="unitCode"
						required
					/>
					<Input label={labels.explicitInventoryValue} name="explicitInventoryValue" />
					<label className="check-field">
						<input name="valuationConfirmed" type="checkbox" />{" "}
						<span>{labels.confirmValuation}</span>
					</label>
				</>
			) : (
				options.map( ( option ) => (
					<fieldset key={option.id}>
						<legend>{option.label}</legend>
						<input name="stockItemId" type="hidden" value={option.id} />
						<input name={`unitCode_${option.id}`} type="hidden" value={option.meta ?? "each"} />
						<Input
							defaultValue="0"
							label={labels.countedQuantity}
							name={`countedQuantity_${option.id}`}
							required
						/>
						<Input
							label={labels.explicitInventoryValue}
							name={`explicitInventoryValue_${option.id}`}
						/>
						<label className="check-field">
							<input name={`valuationConfirmed_${option.id}`} type="checkbox" />{" "}
							<span>{labels.confirmValuation}</span>
						</label>
					</fieldset>
				) )
			)}
		</>
	);
}

function ActionButtons( {
	kind,
	labels,
	pending,
	canFinalize,
}: Readonly<{
	kind: FoundationFormKind;
	labels: FoundationFormLabels;
	pending: boolean;
	canFinalize: boolean;
}> ) {
	const primaryIntent: Record<FoundationFormKind, string> = {
		shops: "shop.create",
		assignments: "assignment.update",
		invitations: "invitation.create",
		catalog: "catalog.create",
		item: "catalog.update",
		receiptNew: "receipt.create",
		receiptDetail: "receipt.update",
		clone: "clone.create",
		stocktakes: "stocktake.create",
		stocktakeDetail: "stocktake.count",
	};

	return (
		<div className="page-actions">
			<button
				className="primary-button"
				disabled={pending}
				name="intent"
				type="submit"
				value={primaryIntent[kind]}
			>
				{labels.submit}
			</button>
			{kind === "item" ? (
				<button
					className="button secondary"
					disabled={pending}
					name="intent"
					value="catalog.archive"
				>
					{labels.archive}
				</button>
			) : null}
			{kind === "receiptDetail" ? (
				<>
					<button
						className="button secondary"
						disabled={pending}
						formNoValidate
						name="intent"
						value="receipt.post"
					>
						{labels.post}
					</button>
					<button
						className="button secondary"
						disabled={pending}
						formNoValidate
						name="intent"
						value="receipt.delete"
					>
						{labels.delete}
					</button>
				</>
			) : null}
			{kind === "stocktakeDetail" && canFinalize ? (
				<button
					className="button secondary"
					disabled={pending}
					formNoValidate
					name="intent"
					value="stocktake.finalize"
				>
					{labels.finalize}
				</button>
			) : null}
		</div>
	);
}
