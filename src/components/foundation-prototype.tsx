"use client";

import {
	ArrowLeft,
	ArrowRight,
	Beaker,
	Building2,
	Check,
	CheckCircle2,
	ChevronRight,
	CircleAlert,
	ClipboardCheck,
	Clock3,
	Factory,
	Info,
	PackagePlus,
	ReceiptText,
	Scale,
	Store,
	TrendingDown,
} from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { AccessibleDialog } from "@/components/accessible-dialog";
import { ScratchCalculator } from "@/modules/costing/ui/scratch-calculator";
import {
	parseMoney,
	parseQuantity,
	serializeMoney,
	serializePlainDecimal,
} from "@/modules/inventory/domain/decimal";
import { formatMoney } from "@/platform/i18n/format";

export type FoundationPrototypeView =
	| "shops"
	| "overview"
	| "stock"
	| "item"
	| "receive"
	| "production"
	| "count"
	| "cost";

type StockStatus = "out" | "low" | "ok";

type PrototypeMovement = Readonly<{
	id: string;
	type: "receipt" | "count";
	label: string;
	time: string;
	quantity: string;
	value: string;
}>;

type PrototypeStockItem = Readonly<{
	id: string;
	name: string;
	category: string;
	sku: string;
	quantity: string;
	threshold: string;
	status: StockStatus;
	averageCost: string;
	stockValue: string;
	level: number;
	movements: readonly PrototypeMovement[];
}>;

const prototypeItems: readonly PrototypeStockItem[] = [
	{
		id: "creamer",
		name: "Creamer",
		category: "Dry goods",
		sku: "DRY-CRM-01",
		quantity: "1.00 kg",
		threshold: "1.50 kg",
		status: "low",
		averageCost: "RM 0.006 / g",
		stockValue: "RM 6.00",
		level: 66,
		movements: [
			{
				id: "creamer-count",
				type: "count",
				label: "Stocktake correction",
				time: "Today, 08:42",
				quantity: "−1.00 kg",
				value: "−RM 6.00",
			},
			{
				id: "creamer-receipt",
				type: "receipt",
				label: "Receipt RCPT-1842",
				time: "18 Aug, 16:18",
				quantity: "+2.00 kg",
				value: "+RM 12.00",
			},
		],
	},
	{
		id: "oat-milk",
		name: "Oat milk",
		category: "Chilled",
		sku: "CHL-OAT-02",
		quantity: "0 ml",
		threshold: "3.00 L",
		status: "out",
		averageCost: "RM 0.009 / ml",
		stockValue: "RM 0.00",
		level: 0,
		movements: [
			{
				id: "oat-count",
				type: "count",
				label: "Stocktake correction",
				time: "Today, 08:36",
				quantity: "−2.00 L",
				value: "−RM 18.00",
			},
			{
				id: "oat-receipt",
				type: "receipt",
				label: "Receipt RCPT-1834",
				time: "16 Aug, 11:05",
				quantity: "+2.00 L",
				value: "+RM 18.00",
			},
		],
	},
	{
		id: "black-tea",
		name: "Black tea",
		category: "Tea",
		sku: "TEA-BLK-01",
		quantity: "820 g",
		threshold: "500 g",
		status: "ok",
		averageCost: "RM 0.026 / g",
		stockValue: "RM 21.32",
		level: 100,
		movements: [
			{
				id: "tea-receipt",
				type: "receipt",
				label: "Receipt RCPT-1838",
				time: "17 Aug, 09:24",
				quantity: "+500 g",
				value: "+RM 13.00",
			},
			{
				id: "tea-count",
				type: "count",
				label: "Stocktake correction",
				time: "15 Aug, 18:12",
				quantity: "+20 g",
				value: "+RM 0.52",
			},
		],
	},
	{
		id: "sugar",
		name: "Sugar",
		category: "Dry goods",
		sku: "DRY-SGR-01",
		quantity: "4.50 kg",
		threshold: "1.50 kg",
		status: "ok",
		averageCost: "RM 0.006 / g",
		stockValue: "RM 27.00",
		level: 100,
		movements: [
			{
				id: "sugar-receipt",
				type: "receipt",
				label: "Receipt RCPT-1840",
				time: "17 Aug, 15:40",
				quantity: "+5.00 kg",
				value: "+RM 30.00",
			},
			{
				id: "sugar-count",
				type: "count",
				label: "Stocktake correction",
				time: "14 Aug, 18:05",
				quantity: "−500 g",
				value: "−RM 3.00",
			},
		],
	},
];

const calculatorLines = [
	{ type: "direct" as const, stockItemId: "creamer", quantity: "20", unitCode: "g" },
	{
		type: "yield" as const,
		stockItemId: "sugar",
		sourceQuantity: "1",
		sourceUnitCode: "kg",
		outputQuantity: "500",
		outputUnitCode: "ml",
		outputUsed: "40",
		outputUsedUnitCode: "ml",
	},
	{
		type: "yield" as const,
		stockItemId: "black-tea",
		sourceQuantity: "100",
		sourceUnitCode: "g",
		outputQuantity: "3000",
		outputUnitCode: "ml",
		outputUsed: "300",
		outputUsedUnitCode: "ml",
	},
];

function PrototypeFrame( {
	children,
	showShopContext = true,
}: Readonly<{ children: ReactNode; showShopContext?: boolean }> ) {
	const t = useTranslations( "prototype" );

	return (
		<div className="prototype-page" data-acceptance-fixture="true" data-prototype="true">
			<div className="prototype-fixture-bar" role="status">
				<span>
					<Beaker size={16} aria-hidden="true" />
					{t( "fixtureLabel" )}
				</span>
				{showShopContext ? (
					<span>
						<Store size={16} aria-hidden="true" />
						{t( "shopContext" )}
					</span>
				) : null}
			</div>
			{children}
		</div>
	);
}

type PrototypeShop = Readonly<{
	name: string;
	location: string;
	lastActivity: string;
	out: number;
	low: number;
	ok: number;
}>;

const prototypeShops: readonly PrototypeShop[] = [
	{
		name: "Bangsar",
		location: "Kuala Lumpur · Main service shop",
		lastActivity: "Today, 08:42",
		out: 1,
		low: 1,
		ok: 2,
	},
	{
		name: "Bukit Bintang",
		location: "Kuala Lumpur · Retail counter",
		lastActivity: "Yesterday, 18:16",
		out: 0,
		low: 2,
		ok: 7,
	},
];

function ShopHealth( { shop }: Readonly<{ shop: PrototypeShop }> ) {
	const t = useTranslations( "prototype.shops" );

	return (
		<div className="shop-health" aria-label={t( "healthLabel", { shop: shop.name } )}>
			<span data-status="out">
				<CircleAlert size={14} aria-hidden="true" />
				{t( "outCount", { count: shop.out } )}
			</span>
			<span data-status="low">
				<TrendingDown size={14} aria-hidden="true" />
				{t( "lowCount", { count: shop.low } )}
			</span>
			<span data-status="ok">
				<Check size={14} aria-hidden="true" />
				{t( "okCount", { count: shop.ok } )}
			</span>
		</div>
	);
}

function ShopSelector() {
	const t = useTranslations( "prototype" );

	return (
		<>
			<PrototypeHeader
				eyebrow={t( "shops.eyebrow" )}
				title={t( "shops.title" )}
				description={t( "shops.description" )}
				actions={
					<AccessibleDialog
						triggerLabel={t( "shops.createAction" )}
						triggerClassName="button"
						title={t( "shops.createTitle" )}
						description={t( "shops.createDescription" )}
						closeLabel={t( "close" )}
					/>
				}
			/>

			<section className="shop-selector" aria-labelledby="shop-organisation-heading">
				<div className="shop-organisation-heading">
					<span className="shop-organisation-icon">
						<Building2 size={20} aria-hidden="true" />
					</span>
					<div>
						<p className="prototype-eyebrow">{t( "shops.organisationLabel" )}</p>
						<h2 id="shop-organisation-heading">Kopi Kecil Sdn Bhd</h2>
						<p>{t( "shops.shopCount", { count: prototypeShops.length } )}</p>
					</div>
				</div>

				<div className="shop-selector-list">
					{prototypeShops.map( ( shop ) => (
						<article className="shop-selector-row" key={shop.name}>
							<div className="shop-selector-identity">
								<strong>{shop.name}</strong>
								<span>{shop.location}</span>
							</div>
							<ShopHealth shop={shop} />
							<p className="shop-last-activity">
								<span>{t( "shops.lastActivity" )}</span>
								<strong>{shop.lastActivity}</strong>
							</p>
							<Link className="button secondary" href="/foundation-preview">
								{t( "shops.openAction" )}
								<ChevronRight size={17} aria-hidden="true" />
							</Link>
						</article>
					) )}
				</div>
			</section>

			<div className="shop-selector-footer">
				<AccessibleDialog
					triggerLabel={t( "shops.switchAction" )}
					triggerClassName="text-action"
					title={t( "shops.switchTitle" )}
					description={t( "shops.switchDescription" )}
					closeLabel={t( "close" )}
				/>
				<p>{t( "shops.noPersistence" )}</p>
			</div>
		</>
	);
}

function PrototypeHeader( {
	eyebrow,
	title,
	description,
	actions,
}: Readonly<{
	eyebrow: string;
	title: string;
	description: string;
	actions?: ReactNode;
}> ) {
	return (
		<header className="prototype-header">
			<div>
				<p className="prototype-eyebrow">{eyebrow}</p>
				<h1>{title}</h1>
				<p>{description}</p>
			</div>
			{actions ? <div className="prototype-actions">{actions}</div> : null}
		</header>
	);
}

function StatusMark( { status }: Readonly<{ status: StockStatus }> ) {
	const t = useTranslations( "prototype.status" );
	const Icon = status === "ok" ? Check : status === "low" ? TrendingDown : CircleAlert;

	return (
		<span className="stock-status" data-status={status}>
			<Icon size={14} aria-hidden="true" />
			{t( status )}
		</span>
	);
}

function StockLevel( { item }: Readonly<{ item: PrototypeStockItem }> ) {
	const t = useTranslations( "prototype" );

	return (
		<div
			className="stock-level"
			role="img"
			aria-label={t( "stockLevelLabel", { quantity: item.quantity, threshold: item.threshold } )}
		>
			<span
				className="stock-level-fill"
				data-status={item.status}
				style={{ "--stock-level": `${item.level}%` } as CSSProperties}
			/>
		</div>
	);
}

function StockList( { items }: Readonly<{ items: readonly PrototypeStockItem[] }> ) {
	const t = useTranslations( "prototype" );

	return (
		<div className="stock-list">
			<div className="stock-list-heading" aria-hidden="true">
				<span>{t( "itemLabel" )}</span>
				<span>{t( "onHand" )}</span>
				<span>{t( "position" )}</span>
				<span />
			</div>
			{items.map( ( item ) => (
				<Link className="stock-row" href={`/foundation-preview/stock/${item.id}`} key={item.id}>
					<span className="stock-row-identity">
						<strong>{item.name}</strong>
						<small>
							{item.category} · {item.sku}
						</small>
					</span>
					<span className="stock-row-quantity">{item.quantity}</span>
					<span className="stock-row-position">
						<StatusMark status={item.status} />
						<StockLevel item={item} />
						<small>{t( "lowAt", { threshold: item.threshold } )}</small>
					</span>
					<ChevronRight size={18} aria-hidden="true" />
				</Link>
			) )}
		</div>
	);
}

function Overview() {
	const t = useTranslations( "prototype" );
	const attentionItems = prototypeItems.filter( ( item ) => item.status !== "ok" );

	return (
		<>
			<PrototypeHeader
				eyebrow={t( "overview.eyebrow" )}
				title={t( "overview.title", { count: attentionItems.length } )}
				description={t( "overview.description" )}
				actions={
					<>
						<Link className="button secondary" href="/foundation-preview/production">
							<Factory size={18} aria-hidden="true" />
							{t( "produceStock" )}
						</Link>
						<Link className="button" href="/foundation-preview/receive">
							<PackagePlus size={18} aria-hidden="true" />
							{t( "receiveStock" )}
						</Link>
						<AccessibleDialog
							triggerLabel={t( "aboutAction" )}
							title={t( "aboutTitle" )}
							description={t( "aboutDescription" )}
							closeLabel={t( "close" )}
						/>
					</>
				}
			/>

			<dl className="stock-pulse" aria-label={t( "summaryLabel" )}>
				<div>
					<dt>{t( "needsAttention" )}</dt>
					<dd>{attentionItems.length}</dd>
				</div>
				<div>
					<dt>{t( "activeItems" )}</dt>
					<dd>{prototypeItems.length}</dd>
				</div>
				<div>
					<dt>{t( "stockValue" )}</dt>
					<dd>RM 54.32</dd>
				</div>
				<div>
					<dt>{t( "lastMovement" )}</dt>
					<dd>{t( "todayAt", { time: "08:42" } )}</dd>
				</div>
			</dl>

			<div className="prototype-overview-grid">
				<section className="prototype-section" aria-labelledby="attention-heading">
					<div className="prototype-section-heading">
						<div>
							<p className="prototype-eyebrow">{t( "currentPosition" )}</p>
							<h2 id="attention-heading">{t( "attentionTitle" )}</h2>
						</div>
						<Link className="text-link" href="/foundation-preview/stock">
							{t( "viewAll" )}
							<ArrowRight size={16} aria-hidden="true" />
						</Link>
					</div>
					<StockList items={attentionItems} />
				</section>

				<aside className="prototype-activity" aria-labelledby="activity-heading">
					<div className="prototype-section-heading">
						<div>
							<p className="prototype-eyebrow">{t( "immutableHistory" )}</p>
							<h2 id="activity-heading">{t( "recentActivity" )}</h2>
						</div>
					</div>
					<div className="activity-list">
						<Activity movement={prototypeItems[0].movements[0]} itemName="Creamer" />
						<Activity movement={prototypeItems[1].movements[0]} itemName="Oat milk" />
						<Activity movement={prototypeItems[3].movements[0]} itemName="Sugar" />
					</div>
				</aside>
			</div>
		</>
	);
}

function Activity( {
	movement,
	itemName,
}: Readonly<{ movement: PrototypeMovement; itemName: string }> ) {
	const Icon = movement.type === "receipt" ? ReceiptText : Scale;

	return (
		<article className="activity-row">
			<span className="activity-icon">
				<Icon size={17} aria-hidden="true" />
			</span>
			<div>
				<strong>{itemName}</strong>
				<span>{movement.label}</span>
				<small>
					<Clock3 size={13} aria-hidden="true" />
					{movement.time}
				</small>
			</div>
			<b>{movement.quantity}</b>
		</article>
	);
}

function Stock() {
	const t = useTranslations( "prototype" );

	return (
		<>
			<PrototypeHeader
				eyebrow={t( "stock.eyebrow" )}
				title={t( "stock.title" )}
				description={t( "stock.description" )}
				actions={
					<Link className="button" href="/foundation-preview/receive">
						<PackagePlus size={18} aria-hidden="true" />
						{t( "receiveStock" )}
					</Link>
				}
			/>
			<section className="prototype-section" aria-labelledby="stock-heading">
				<div className="prototype-section-heading">
					<div>
						<p className="prototype-eyebrow">{t( "currentPosition" )}</p>
						<h2 id="stock-heading">{t( "activeCount", { count: prototypeItems.length } )}</h2>
					</div>
					<p className="prototype-section-note">{t( "stock.listNote" )}</p>
				</div>
				<StockList items={prototypeItems} />
			</section>
		</>
	);
}

function ItemDetail( { itemId }: Readonly<{ itemId?: string }> ) {
	const t = useTranslations( "prototype" );
	const item = prototypeItems.find( ( candidate ) => candidate.id === itemId ) ?? prototypeItems[0];

	return (
		<>
			<Link className="prototype-back-link" href="/foundation-preview/stock">
				<ArrowLeft size={17} aria-hidden="true" />
				{t( "backToStock" )}
			</Link>
			<PrototypeHeader
				eyebrow={`${item.category} · ${item.sku}`}
				title={item.name}
				description={t( "item.description" )}
				actions={
					<Link className="button" href="/foundation-preview/receive">
						<PackagePlus size={18} aria-hidden="true" />
						{t( "receiveItem", { item: item.name } )}
					</Link>
				}
			/>

			<div className="prototype-detail-grid">
				<section className="prototype-position" aria-labelledby="position-heading">
					<div className="prototype-section-heading">
						<div>
							<p className="prototype-eyebrow">{t( "currentPosition" )}</p>
							<h2 id="position-heading">{t( "item.positionTitle" )}</h2>
						</div>
						<StatusMark status={item.status} />
					</div>
					<strong className="position-quantity">{item.quantity}</strong>
					<StockLevel item={item} />
					<p className="position-threshold">{t( "lowAt", { threshold: item.threshold } )}</p>
					<dl className="position-values">
						<div>
							<dt>{t( "averageCost" )}</dt>
							<dd>{item.averageCost}</dd>
						</div>
						<div>
							<dt>{t( "stockValue" )}</dt>
							<dd>{item.stockValue}</dd>
						</div>
					</dl>
				</section>

				<section className="prototype-ledger" aria-labelledby="ledger-heading">
					<div className="prototype-section-heading">
						<div>
							<p className="prototype-eyebrow">{t( "immutableHistory" )}</p>
							<h2 id="ledger-heading">{t( "item.ledgerTitle" )}</h2>
						</div>
					</div>
					<div className="ledger-list">
						{item.movements.map( ( movement ) => (
							<article className="ledger-row" key={movement.id}>
								<span className="ledger-marker" data-kind={movement.type} />
								<div>
									<strong>{movement.label}</strong>
									<small>{movement.time}</small>
								</div>
								<div>
									<b>{movement.quantity}</b>
									<small>{movement.value}</small>
								</div>
							</article>
						) )}
					</div>
					<div className="ledger-origin">
						<CheckCircle2 size={17} aria-hidden="true" />
						<span>{t( "item.replayNote" )}</span>
					</div>
				</section>
			</div>
		</>
	);
}

type PackEffect = Readonly<{ quantity: string; value: string }>;

function calculatePackEffect(
	packCount: string,
	amountPerPack: string,
	pricePerPack: string,
): PackEffect | null {
	try {
		const packs = parseQuantity( packCount, { allowZero: false } );
		const amount = parseQuantity( amountPerPack, { allowZero: false } );
		const price = parseMoney( pricePerPack );

		return {
			quantity: serializePlainDecimal( packs.mul( amount ) ),
			value: formatMoney( serializeMoney( packs.mul( price ) ) ),
		};
	} catch {
		return null;
	}
}

function Receive() {
	const t = useTranslations( "prototype" );
	const [stockItemId, setStockItemId] = useState( prototypeItems[0].id );
	const [packCount, setPackCount] = useState( "2" );
	const [amountPerPack, setAmountPerPack] = useState( "1" );
	const [unitCode, setUnitCode] = useState( "kg" );
	const [pricePerPack, setPricePerPack] = useState( "12.40" );
	const [reviewed, setReviewed] = useState( false );
	const item = prototypeItems.find( ( candidate ) => candidate.id === stockItemId ) ?? prototypeItems[0];
	const effect = useMemo(
		() => calculatePackEffect( packCount, amountPerPack, pricePerPack ),
		[amountPerPack, packCount, pricePerPack],
	);
	const update = ( setter: ( value: string ) => void, value: string ) => {
		setter( value );
		setReviewed( false );
	};

	return (
		<>
			<PrototypeHeader
				eyebrow={t( "receive.eyebrow" )}
				title={t( "receive.title" )}
				description={t( "receive.description" )}
			/>

			<form
				className="receipt-workspace"
				onSubmit={( event ) => {
					event.preventDefault();
					setReviewed( true );
				}}
			>
				<section className="receipt-entry" aria-labelledby="receipt-entry-heading">
					<div className="prototype-section-heading">
						<div>
							<p className="prototype-eyebrow">{t( "receive.enteredDetails" )}</p>
							<h2 id="receipt-entry-heading">{t( "receive.deliveryTitle" )}</h2>
						</div>
						<span className="draft-state">{t( "receive.draft" )}</span>
					</div>

					<div className="receipt-fields two-columns">
						<label>
							<span>{t( "receive.supplier" )}</span>
							<input defaultValue="Daily Supplies" name="supplier" />
						</label>
						<label>
							<span>{t( "receive.reference" )}</span>
							<input defaultValue="DO-2408" name="reference" />
						</label>
					</div>

					<fieldset className="receipt-line">
						<legend>{t( "receive.lineOne" )}</legend>
						<div className="receipt-fields">
							<label className="wide-field">
								<span>{t( "itemLabel" )}</span>
								<select
									value={stockItemId}
									onChange={( event ) => update( setStockItemId, event.target.value )}
								>
									{prototypeItems.map( ( option ) => (
										<option key={option.id} value={option.id}>
											{option.name}
										</option>
									) )}
								</select>
							</label>
							<label>
								<span>{t( "receive.packCount" )}</span>
								<input
									inputMode="decimal"
									min="0.000001"
									required
									step="any"
									type="number"
									value={packCount}
									onChange={( event ) => update( setPackCount, event.target.value )}
								/>
							</label>
							<label>
								<span>{t( "receive.amountPerPack" )}</span>
								<input
									inputMode="decimal"
									min="0.000001"
									required
									step="any"
									type="number"
									value={amountPerPack}
									onChange={( event ) => update( setAmountPerPack, event.target.value )}
								/>
							</label>
							<label>
								<span>{t( "receive.unit" )}</span>
								<select
									value={unitCode}
									onChange={( event ) => update( setUnitCode, event.target.value )}
								>
									<option value="kg">kg</option>
									<option value="g">g</option>
									<option value="L">L</option>
									<option value="ml">ml</option>
									<option value="each">each</option>
								</select>
							</label>
							<label>
								<span>{t( "receive.pricePerPack" )}</span>
								<span className="currency-field">
									<span>RM</span>
									<input
										inputMode="decimal"
										min="0"
										required
										step="any"
										type="number"
										value={pricePerPack}
										onChange={( event ) => update( setPricePerPack, event.target.value )}
									/>
								</span>
							</label>
						</div>
					</fieldset>
				</section>

				<aside className="receipt-effect" aria-labelledby="stock-effect-heading">
					<div>
						<p className="prototype-eyebrow">{t( "receive.stockEffect" )}</p>
						<h2 id="stock-effect-heading">{item.name}</h2>
						<p>{t( "receive.effectDescription" )}</p>
					</div>

					{effect ? (
						<div className="pack-equation" aria-live="polite">
							<div>
								<span>{packCount}</span>
								<small>{t( "receive.packs" )}</small>
							</div>
							<b aria-hidden="true">×</b>
							<div>
								<span>
									{amountPerPack} {unitCode}
								</span>
								<small>{t( "receive.each" )}</small>
							</div>
							<b aria-hidden="true">=</b>
							<div className="pack-equation-result">
								<span>
									{effect.quantity} {unitCode}
								</span>
								<small>{t( "receive.enteringStock" )}</small>
							</div>
						</div>
					) : (
						<p className="field-error" role="alert">
							{t( "receive.invalidPack" )}
						</p>
					)}

					<dl className="receipt-totals">
						<div>
							<dt>{t( "receive.receiptValue" )}</dt>
							<dd>{effect?.value ?? "—"}</dd>
						</div>
						<div>
							<dt>{t( "receive.currentOnHand" )}</dt>
							<dd>{item.quantity}</dd>
						</div>
					</dl>

					{reviewed ? (
						<div className="receipt-reviewed" role="status">
							<CheckCircle2 size={18} aria-hidden="true" />
							<div>
								<strong>{t( "receive.reviewedTitle" )}</strong>
								<span>{t( "receive.reviewedDescription" )}</span>
							</div>
						</div>
					) : null}

					<button className="button receipt-review-button" disabled={!effect} type="submit">
						{t( "receive.reviewAction" )}
						<ArrowRight size={17} aria-hidden="true" />
					</button>
					<p className="receipt-disclaimer">{t( "receive.noPersistence" )}</p>
				</aside>
			</form>
		</>
	);
}

type ProductionPreviewLine = Readonly<{ key: number; itemId: string; quantity: string; unit: string }>;

const productionInputs = [
	{ id: "black-tea", name: "Black tea", cost: "0.026" },
	{ id: "sugar", name: "Sugar", cost: "0.006" },
	{ id: "creamer", name: "Creamer", cost: "0.006" },
] as const;

function productionPreviewEstimate(
	lines: readonly ProductionPreviewLine[],
	yieldQuantity: string,
	yieldUnit: string,
) {
	try {
		if ( new Set( lines.map( ( line ) => line.itemId ) ).size !== lines.length ) {
			return null;
		}

		let value = parseMoney( "0" );

		for ( const line of lines ) {
			const item = productionInputs.find( ( candidate ) => candidate.id === line.itemId );

			if ( !item ) {
				return null;
			}

			const quantity = parseQuantity( line.quantity, { allowZero: false } );
			const baseQuantity = line.unit === "kg" ? quantity.mul( 1_000 ) : quantity;
			value = value.add( baseQuantity.mul( item.cost ) );
		}

		const output = parseQuantity( yieldQuantity, { allowZero: false } );
		const outputBase = yieldUnit === "L" ? output.mul( 1_000 ) : output;

		return {
			value: formatMoney( serializeMoney( value ) ),
			unitCost: `${formatMoney( serializePlainDecimal( value.div( outputBase ) ), 6 )} / ml`,
		};
	} catch {
		return null;
	}
}

function ProductionPreview() {
	const t = useTranslations( "prototype" );
	const [lines, setLines] = useState<readonly ProductionPreviewLine[]>( [
		{ key: 0, itemId: "black-tea", quantity: "120", unit: "g" },
		{ key: 1, itemId: "sugar", quantity: "300", unit: "g" },
	] );
	const [yieldQuantity, setYieldQuantity] = useState( "1800" );
	const [yieldUnit, setYieldUnit] = useState( "ml" );
	const [reviewed, setReviewed] = useState( false );
	const estimate = useMemo(
		() => productionPreviewEstimate( lines, yieldQuantity, yieldUnit ),
		[lines, yieldQuantity, yieldUnit],
	);
	const changeLine = ( key: number, update: Partial<ProductionPreviewLine> ) => {
		setReviewed( false );
		setLines( ( current ) =>
			current.map( ( line ) => line.key === key ? { ...line, ...update } : line ),
		);
	};
	const addLine = () => {
		const item = productionInputs.find(
			( candidate ) => !lines.some( ( line ) => line.itemId === candidate.id ),
		);

		if ( !item ) {
			return;
		}

		setReviewed( false );
		setLines( ( current ) => [
			...current,
			{ key: Math.max( ...current.map( ( line ) => line.key ) ) + 1, itemId: item.id, quantity: "1", unit: "g" },
		] );
	};

	return (
		<>
			<PrototypeHeader
				eyebrow={t( "production.eyebrow" )}
				title={t( "production.title" )}
				description={t( "production.description" )}
			/>
			<form
				className="production-form"
				onSubmit={( event ) => {
					event.preventDefault();
					setReviewed( true );
				}}
			>
				<div className="production-fields two-columns">
					<label>
						<span>{t( "production.producedAt" )}</span>
						<input defaultValue="2026-08-23T09:30" type="datetime-local" />
					</label>
					<label>
						<span>{t( "production.notes" )}</span>
						<input defaultValue="Morning service batch" />
					</label>
				</div>

				<fieldset className="production-output">
					<legend>{t( "production.output" )}</legend>
					<div className="production-fields">
						<label className="wide-field">
							<span>{t( "itemLabel" )}</span>
							<select defaultValue="tea-concentrate">
								<option value="tea-concentrate">Tea concentrate</option>
							</select>
						</label>
						<label>
							<span>{t( "production.actualYield" )}</span>
							<input
								inputMode="decimal"
								min="0.000001"
								required
								step="any"
								type="number"
								value={yieldQuantity}
								onChange={( event ) => {
									setReviewed( false );
									setYieldQuantity( event.target.value );
								}}
							/>
						</label>
						<label>
							<span>{t( "production.unit" )}</span>
							<select
								value={yieldUnit}
								onChange={( event ) => {
									setReviewed( false );
									setYieldUnit( event.target.value );
								}}
							>
								<option value="ml">ml</option>
								<option value="L">L</option>
							</select>
						</label>
					</div>
				</fieldset>

				<fieldset className="production-inputs">
					<legend>{t( "production.inputs" )}</legend>
					{lines.map( ( line, index ) => (
						<div className="production-input-row" key={line.key}>
							<label className="wide-field">
								<span>{t( "production.inputNumber", { number: index + 1 } )}</span>
								<select
									value={line.itemId}
									onChange={( event ) => changeLine( line.key, { itemId: event.target.value } )}
								>
									{productionInputs.map( ( item ) => <option key={item.id} value={item.id}>{item.name}</option> )}
								</select>
							</label>
							<label>
								<span>{t( "production.quantityUsed" )}</span>
								<input
									inputMode="decimal"
									min="0.000001"
									required
									step="any"
									type="number"
									value={line.quantity}
									onChange={( event ) => changeLine( line.key, { quantity: event.target.value } )}
								/>
							</label>
							<label>
								<span>{t( "production.unit" )}</span>
								<select value={line.unit} onChange={( event ) => changeLine( line.key, { unit: event.target.value } )}>
									<option value="g">g</option>
									<option value="kg">kg</option>
								</select>
							</label>
							<button
								className="button danger"
								disabled={lines.length === 1}
								type="button"
								onClick={() => {
									setReviewed( false );
									setLines( ( current ) => current.filter( ( candidate ) => candidate.key !== line.key ) );
								}}
							>
								{t( "production.remove" )}
							</button>
						</div>
					) )}
					<button className="button secondary" disabled={lines.length === productionInputs.length} type="button" onClick={addLine}>
						{t( "production.addInput" )}
					</button>
				</fieldset>

				<aside className="production-estimate" aria-live="polite">
					<div><span>{t( "production.materialValue" )}</span><strong>{estimate?.value ?? "—"}</strong></div>
					<div><span>{t( "production.outputCost" )}</span><strong>{estimate?.unitCost ?? "—"}</strong></div>
					<p>{t( "production.estimateNote" )}</p>
				</aside>
				{!estimate ? <p className="field-error" role="alert">{t( "production.invalid" )}</p> : null}

				{reviewed ? (
					<div className="receipt-reviewed" role="status">
						<CheckCircle2 size={18} aria-hidden="true" />
						<div><strong>{t( "production.reviewedTitle" )}</strong><span>{t( "production.reviewedDescription" )}</span></div>
					</div>
				) : null}
				<button className="button" disabled={!estimate} type="submit">{t( "production.reviewAction" )}</button>
				<p className="receipt-disclaimer">{t( "production.noPersistence" )}</p>
			</form>
		</>
	);
}

type StocktakeVariance = Readonly<{
	name: string;
	expected: string;
	counted: string;
	variance: string;
	value: string;
	status: "short" | "watch" | "match";
}>;

const stocktakeVariances: readonly StocktakeVariance[] = [
	{
		name: "Creamer",
		expected: "1.0 kg",
		counted: "0.0 kg",
		variance: "−1.0 kg",
		value: "−RM 6.00",
		status: "short",
	},
	{
		name: "Cane sugar",
		expected: "4.5 kg",
		counted: "4.0 kg",
		variance: "−0.5 kg",
		value: "−RM 3.00",
		status: "watch",
	},
	{
		name: "Black tea",
		expected: "820 g",
		counted: "820 g",
		variance: "0 g",
		value: "RM 0.00",
		status: "match",
	},
];

function VarianceMark( { status }: Readonly<{ status: StocktakeVariance["status"] }> ) {
	const t = useTranslations( "prototype.count" );
	const Icon = status === "match" ? Check : status === "watch" ? TrendingDown : CircleAlert;

	return (
		<span className="variance-mark" data-status={status}>
			<Icon size={14} aria-hidden="true" />
			{t( `status.${status}` )}
		</span>
	);
}

function StocktakeReview() {
	const t = useTranslations( "prototype" );
	const [finalised, setFinalised] = useState( false );

	return (
		<>
			<Link className="prototype-back-link" href="/foundation-preview">
				<ArrowLeft size={17} aria-hidden="true" />
				{t( "count.backAction" )}
			</Link>
			<PrototypeHeader
				eyebrow={t( "count.eyebrow" )}
				title={t( "count.title" )}
				description={t( "count.description" )}
				actions={<span className="draft-state">{t( "count.draft" )}</span>}
			/>

			<div className="stocktake-layout">
				<section className="stocktake-variances" aria-labelledby="variance-heading">
					<div className="prototype-section-heading">
						<div>
							<p className="prototype-eyebrow">{t( "count.countedAt" )}</p>
							<h2 id="variance-heading">{t( "count.varianceTitle" )}</h2>
						</div>
						<p className="prototype-section-note">{t( "count.varianceNote" )}</p>
					</div>

					<div className="variance-list">
						<div className="variance-heading" aria-hidden="true">
							<span>{t( "itemLabel" )}</span>
							<span>{t( "count.expected" )}</span>
							<span>{t( "count.counted" )}</span>
							<span>{t( "count.variance" )}</span>
						</div>
						{stocktakeVariances.map( ( item ) => (
							<article className="variance-row" key={item.name}>
								<div className="variance-identity">
									<strong>{item.name}</strong>
									<VarianceMark status={item.status} />
								</div>
								<dl className="variance-values">
									<div>
										<dt>{t( "count.expected" )}</dt>
										<dd>{item.expected}</dd>
									</div>
									<div>
										<dt>{t( "count.counted" )}</dt>
										<dd>{item.counted}</dd>
									</div>
									<div>
										<dt>{t( "count.variance" )}</dt>
										<dd data-status={item.status}>{item.variance}</dd>
										<small>{item.value}</small>
									</div>
								</dl>
							</article>
						) )}
					</div>
				</section>

				<aside className="stocktake-summary" aria-labelledby="stocktake-summary-heading">
					<div>
						<p className="prototype-eyebrow">{t( "count.summaryEyebrow" )}</p>
						<h2 id="stocktake-summary-heading">{t( "count.summaryTitle" )}</h2>
					</div>
					<dl className="stocktake-total">
						<div>
							<dt>{t( "count.knownVariance" )}</dt>
							<dd>−RM 9.00</dd>
						</div>
						<div>
							<dt>{t( "count.adjustments" )}</dt>
							<dd>{t( "count.adjustmentCount" )}</dd>
						</div>
					</dl>

					<div className="stocktake-note">
						<Info size={18} aria-hidden="true" />
						<p>{t( "count.postingNote" )}</p>
					</div>

					{finalised ? (
						<div className="receipt-reviewed" role="status">
							<CheckCircle2 size={18} aria-hidden="true" />
							<div>
								<strong>{t( "count.finalisedTitle" )}</strong>
								<span>{t( "count.finalisedDescription" )}</span>
							</div>
						</div>
					) : null}

					<div className="stocktake-actions">
						<AccessibleDialog
							triggerLabel={t( "count.updateAction" )}
							title={t( "count.updateTitle" )}
							description={t( "count.updateDescription" )}
							closeLabel={t( "close" )}
						/>
						<button
							className="button"
							disabled={finalised}
							type="button"
							onClick={() => setFinalised( true )}
						>
							<ClipboardCheck size={18} aria-hidden="true" />
							{finalised ? t( "count.finalisedAction" ) : t( "count.finaliseAction" )}
						</button>
					</div>
					<p className="receipt-disclaimer">{t( "count.noPersistence" )}</p>
				</aside>
			</div>
		</>
	);
}

function Cost() {
	const t = useTranslations( "prototype" );

	return (
		<>
			<PrototypeHeader
				eyebrow={t( "cost.eyebrow" )}
				title={t( "cost.title" )}
				description={t( "cost.description" )}
			/>
			<ScratchCalculator
				fixtureLabel={t( "fixtureLabel" )}
				items={prototypeItems
					.filter( ( item ) => item.id !== "oat-milk" )
					.map( ( item ) => ( {
						id: item.id,
						name: item.name,
						dimension: "mass" as const,
						averageUnitCost:
							item.id === "black-tea" ? "0.026" : item.id === "sugar" ? "0.006" : "0.006",
					} ) )}
				initialLines={calculatorLines}
			/>
		</>
	);
}

export function FoundationPrototype( {
	view,
	itemId,
}: Readonly<{ view: FoundationPrototypeView; itemId?: string }> ) {
	let content: ReactNode;

	if ( view === "shops" ) {
		content = <ShopSelector />;
	} else if ( view === "stock" ) {
		content = <Stock />;
	} else if ( view === "item" ) {
		content = <ItemDetail itemId={itemId} />;
	} else if ( view === "receive" ) {
		content = <Receive />;
	} else if ( view === "production" ) {
		content = <ProductionPreview />;
	} else if ( view === "count" ) {
		content = <StocktakeReview />;
	} else if ( view === "cost" ) {
		content = <Cost />;
	} else {
		content = <Overview />;
	}

	return <PrototypeFrame showShopContext={view !== "shops"}>{content}</PrototypeFrame>;
}
