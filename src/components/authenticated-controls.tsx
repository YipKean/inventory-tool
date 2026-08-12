"use client";

import { useTranslations } from "next-intl";
import { signOutAction } from "@/app/actions/auth";
import { ShopSwitcher, type ShopSwitcherOption } from "@/components/app-shell";

export function AuthenticatedControls( {
	currentShopId,
	shops,
}: Readonly<{
	currentShopId?: string;
	shops: readonly ShopSwitcherOption[];
}> ) {
	const navigation = useTranslations( "navigation" );
	const web = useTranslations( "web" );

	return (
		<div className="authenticated-controls">
			{currentShopId ? (
				<ShopSwitcher
					currentShopId={currentShopId}
					label={navigation( "shopContext", { shopId: currentShopId.slice( 0, 8 ) } )}
					shops={shops}
				/>
			) : null}
			<form action={signOutAction}>
				<button className="button secondary" type="submit">
					{web( "signOut" )}
				</button>
			</form>
		</div>
	);
}
