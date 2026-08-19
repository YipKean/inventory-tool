"use client";

import { Monitor, Moon, Sun } from "lucide-react";
import { useTranslations } from "next-intl";
import { useTheme } from "next-themes";
import { useSyncExternalStore } from "react";

const subscribeToHydration = () => () => undefined;

export function ThemeToggle() {
	const t = useTranslations( "theme" );
	const mounted = useSyncExternalStore(
		subscribeToHydration,
		() => true,
		() => false,
	);
	const { resolvedTheme = "dark", setTheme } = useTheme();

	const currentTheme = resolvedTheme === "light" ? "light" : "dark";
	const nextTheme = currentTheme === "dark" ? "light" : "dark";
	const label = mounted ? t( "switchLabel", { currentTheme, nextTheme } ) : t( "changeTheme" );

	return (
		<button
			className="theme-toggle"
			type="button"
			aria-label={label}
			title={label}
			onClick={() => setTheme( nextTheme )}
		>
			{!mounted ? (
				<Monitor size={18} aria-hidden="true" />
			) : currentTheme === "dark" ? (
				<Moon size={18} aria-hidden="true" />
			) : (
				<Sun size={18} aria-hidden="true" />
			)}
		</button>
	);
}
