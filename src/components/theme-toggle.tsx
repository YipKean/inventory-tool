"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

const themeOrder = ["dark", "light", "system"] as const;
const subscribeToHydration = () => () => undefined;

export function ThemeToggle() {
	const t = useTranslations( "theme" );
	const mounted = useSyncExternalStore(
		subscribeToHydration,
		() => true,
		() => false,
	);
	const { theme = "dark", setTheme } = useTheme();

	const currentTheme = themeOrder.includes( theme as ( typeof themeOrder )[number] ) ? theme : "dark";
	const currentIndex = themeOrder.indexOf( currentTheme as ( typeof themeOrder )[number] );
	const nextTheme = themeOrder[( currentIndex + 1 ) % themeOrder.length];
	const label = mounted ? t( "switchLabel", { currentTheme, nextTheme } ) : t( "changeTheme" );

	return (
		<button
			className="theme-toggle"
			type="button"
			aria-label={label}
			title={label}
			onClick={() => setTheme( nextTheme )}
		>
			{!mounted || currentTheme === "system" ? (
				<Monitor size={18} aria-hidden="true" />
			) : currentTheme === "dark" ? (
				<Moon size={18} aria-hidden="true" />
			) : (
				<Sun size={18} aria-hidden="true" />
			)}
		</button>
	);
}
