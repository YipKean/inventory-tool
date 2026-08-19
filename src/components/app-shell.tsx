"use client";

import {
	Boxes,
	Calculator,
	ChevronFirst,
	ChevronLast,
	ClipboardCheck,
	LayoutDashboard,
	PackageSearch,
	ReceiptText,
	Settings,
	Store,
} from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { ThemeToggle } from "@/components/theme-toggle";

type AppShellProperties = Readonly<{ children: ReactNode }>;

type NavigationItem = Readonly<{
	href: string;
	label: string;
	icon: typeof Store;
}>;

function Brand() {
	const t = useTranslations( "app" );

	return (
		<Link className="brand" href="/" aria-label={t( "homeLabel" )}>
			<span className="brand-mark" aria-hidden="true">
				<Boxes size={20} strokeWidth={2} />
			</span>
			<span className="nav-label">{t( "name" )}</span>
		</Link>
	);
}

function navigationFor(
	shopId: string | null,
	t: ReturnType<typeof useTranslations>,
): NavigationItem[] {
	if ( !shopId ) {
		return [
			{ href: "/shops", label: t( "shops" ), icon: Store },
			{ href: "/settings/invitations", label: t( "settings" ), icon: Settings },
		];
	}

	return [
		{ href: `/shops/${shopId}`, label: t( "overview" ), icon: LayoutDashboard },
		{ href: `/shops/${shopId}/catalog`, label: t( "catalog" ), icon: PackageSearch },
		{ href: `/shops/${shopId}/receiving`, label: t( "receive" ), icon: ReceiptText },
		{ href: `/shops/${shopId}/stocktakes`, label: t( "count" ), icon: ClipboardCheck },
		{ href: `/shops/${shopId}/calculator`, label: t( "calculator" ), icon: Calculator },
	];
}

function previewNavigation( t: ReturnType<typeof useTranslations> ): NavigationItem[] {
	return [
		{ href: "/foundation-preview", label: t( "overview" ), icon: LayoutDashboard },
		{ href: "/foundation-preview/stock", label: t( "catalog" ), icon: PackageSearch },
		{ href: "/foundation-preview/receive", label: t( "receive" ), icon: ReceiptText },
		{ href: "/foundation-preview/count", label: t( "count" ), icon: ClipboardCheck },
		{ href: "/foundation-preview/cost", label: t( "calculator" ), icon: Calculator },
	];
}

function applicationNavigation(
	pathname: string,
	shopId: string | null,
	t: ReturnType<typeof useTranslations>,
) {
	if ( pathname.startsWith( "/foundation-preview" ) ) {
		return previewNavigation( t );
	}

	return navigationFor( shopId, t );
}

function routeContext(
	pathname: string,
	shopId: string | null,
	t: ReturnType<typeof useTranslations>,
) {
	if ( pathname.startsWith( "/foundation-preview" ) ) {
		if ( pathname === "/foundation-preview/shops" ) {
			return t( "prototypeOrganisationContext" );
		}

		return t( "prototypeContext" );
	}

	return shopId ? t( "shopContext", { shopId: shopId.slice( 0, 8 ) } ) : null;
}

function isCurrentPath( pathname: string, href: string ) {
	if ( href === "/shops" || href === "/foundation-preview" ) {
		return pathname === href;
	}

	if ( /^\/shops\/[0-9a-f-]{36}$/i.test( href ) ) {
		return pathname === href;
	}

	return pathname === href || pathname.startsWith( `${href}/` );
}

export type ShopSwitcherOption = Readonly<{ id: string; name: string; href: string }>;

export function ShopSwitcher( {
	label,
	currentShopId,
	shops,
}: Readonly<{
	label: string;
	currentShopId: string;
	shops: readonly ShopSwitcherOption[];
}> ) {
	if ( shops.length < 2 ) {
		return null;
	}

	return (
		<label className="shop-switcher">
			<span>{label}</span>
			<select
				value={currentShopId}
				onChange={( event ) =>
					window.location.assign(
						shops.find( ( shop ) => shop.id === event.target.value )?.href ?? "/shops",
					)
				}
			>
				{shops.map( ( shop ) => (
					<option key={shop.id} value={shop.id}>
						{shop.name}
					</option>
				) )}
			</select>
		</label>
	);
}

export function AppShell( { children }: AppShellProperties ) {
	const pathname = usePathname();
	const t = useTranslations( "navigation" );
	const [compact, setCompact] = useState( false );
	const shopId = pathname.match( /^\/shops\/([0-9a-f-]{36})(?:\/|$)/i )?.[1] ?? null;
	const navigation = applicationNavigation( pathname, shopId, t );
	const context = routeContext( pathname, shopId, t );
	const navigationHidden = pathname === "/foundation-preview/shops";

	return (
		<div
			className={`app-frame${compact ? " sidebar-compact" : ""}${navigationHidden ? " navigation-hidden" : ""}`}
		>
			<a className="skip-link" href="#main-content">
				{t( "skipToContent" )}
			</a>
			{navigationHidden ? null : (
				<aside className="desktop-sidebar" aria-label={t( "applicationNavigation" )}>
					<Brand />
					<nav className="sidebar-nav">
						{navigation.map( ( { href, label, icon: Icon } ) => (
							<Link
								className="nav-link"
								data-current={isCurrentPath( pathname, href ) || undefined}
								href={href}
								key={href}
							>
								<Icon size={19} aria-hidden="true" />
								<span className="nav-label">{label}</span>
							</Link>
						) )}
					</nav>
					<button
						className="sidebar-toggle"
						type="button"
						aria-label={compact ? t( "expandNavigation" ) : t( "compactNavigation" )}
						onClick={() => setCompact( ( current ) => !current )}
					>
						{compact ? <ChevronLast size={19} /> : <ChevronFirst size={19} />}
						<span className="nav-label">{t( "compact" )}</span>
					</button>
				</aside>
			)}

			<div className="main-frame">
				<header className="top-bar">
					<Brand />
					{context ? pathname.startsWith( "/foundation-preview" ) ? (
						<Link className="route-context" href="/foundation-preview/shops">
							{context}
						</Link>
					) : (
						<span className="route-context">{context}</span>
					) : null}
					<ThemeToggle />
				</header>
				<main className="content-frame" id="main-content" tabIndex={-1}>
					{children}
				</main>
			</div>

			{navigationHidden ? null : (
				<nav className="mobile-nav" aria-label={t( "primaryNavigation" )}>
					{navigation.map( ( { href, label, icon: Icon } ) => (
						<Link
							data-current={isCurrentPath( pathname, href ) || undefined}
							href={href}
							key={href}
						>
							<Icon size={19} aria-hidden="true" />
							<span>{label}</span>
						</Link>
					) )}
				</nav>
			)}
		</div>
	);
}
