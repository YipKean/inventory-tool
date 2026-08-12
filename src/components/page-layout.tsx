import { ArrowRight, CircleAlert, PlugZap } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

type PageHeaderProperties = Readonly<{
	eyebrow: string;
	title: string;
	description: string;
	shopContext?: string;
	actions?: ReactNode;
}>;

export function PageHeader( {
	eyebrow,
	title,
	description,
	shopContext,
	actions,
}: PageHeaderProperties ) {
	return (
		<header className="page-header">
			<div className="page-heading-copy">
				<p className="eyebrow">{eyebrow}</p>
				<h1>{title}</h1>
				<p className="page-description">{description}</p>
			</div>
			{shopContext ? (
				<div className="context-chip" aria-label={shopContext}>
					<span className="status-dot" aria-hidden="true" />
					{shopContext}
				</div>
			) : null}
			{actions ? <div className="page-actions">{actions}</div> : null}
		</header>
	);
}

type SurfaceProperties = Readonly<{
	title: string;
	description?: string;
	children?: ReactNode;
	icon?: ReactNode;
}>;

export function Surface( { title, description, children, icon }: SurfaceProperties ) {
	return (
		<section className="surface">
			<div className="surface-heading">
				{icon ? <span className="surface-icon">{icon}</span> : null}
				<div>
					<h2>{title}</h2>
					{description ? <p>{description}</p> : null}
				</div>
			</div>
			{children}
		</section>
	);
}

type SetupStateProperties = Readonly<{
	title: string;
	description: string;
	actionLabel?: string;
	actionHref?: string;
}>;

export function SetupState( { title, description, actionLabel, actionHref }: SetupStateProperties ) {
	return (
		<section className="setup-state" aria-labelledby="setup-state-title">
			<PlugZap size={22} aria-hidden="true" />
			<div>
				<h2 id="setup-state-title">{title}</h2>
				<p>{description}</p>
			</div>
			{actionLabel && actionHref ? (
				<Link className="button secondary" href={actionHref}>
					{actionLabel}
					<ArrowRight size={17} aria-hidden="true" />
				</Link>
			) : null}
		</section>
	);
}

export function Notice( { title, children }: Readonly<{ title: string; children: ReactNode }> ) {
	return (
		<div className="notice" role="status">
			<CircleAlert size={19} aria-hidden="true" />
			<div>
				<strong>{title}</strong>
				<p>{children}</p>
			</div>
		</div>
	);
}

export function ActionLink( { href, children }: Readonly<{ href: string; children: ReactNode }> ) {
	return (
		<Link className="button" href={href}>
			{children}
			<ArrowRight size={17} aria-hidden="true" />
		</Link>
	);
}

export type ResponsiveRecord = Readonly<{
	id: string;
	values: readonly string[];
	href?: string;
	actionLabel?: string;
}>;

export function ResponsiveRecords( {
	caption,
	columns,
	rows,
}: Readonly<{
	caption: string;
	columns: readonly string[];
	rows: readonly ResponsiveRecord[];
}> ) {
	return (
		<div className="records">
			<div className="table-view">
				<table>
					<caption>{caption}</caption>
					<thead>
						<tr>
							{columns.map( ( column ) => (
								<th key={column} scope="col">
									{column}
								</th>
							) )}
						</tr>
					</thead>
					<tbody>
						{rows.map( ( row ) => (
							<tr key={row.id}>
								{row.values.map( ( value, index ) => (
									<td key={`${row.id}-${columns[index]}`}>
										{index === 0 && row.href ? <Link href={row.href}>{value}</Link> : value}
									</td>
								) )}
							</tr>
						) )}
					</tbody>
				</table>
			</div>
			<div className="card-view" aria-label={caption}>
				{rows.map( ( row ) => (
					<article className="record-card" key={row.id}>
						{row.values.map( ( value, index ) => (
							<div key={`${row.id}-${columns[index]}`}>
								<span>{columns[index]}</span>
								<strong>{value}</strong>
							</div>
						) )}
						{row.href ? (
							<Link className="button secondary" href={row.href}>
								{row.actionLabel}
							</Link>
						) : null}
					</article>
				) )}
			</div>
		</div>
	);
}
