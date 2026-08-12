"use client";

import { ThemeProvider as NextThemeProvider } from "next-themes";
import type { ReactNode } from "react";

type ThemeProviderProperties = Readonly<{
	children: ReactNode;
}>;

export function ThemeProvider( { children }: ThemeProviderProperties ) {
	return (
		<NextThemeProvider attribute="class" defaultTheme="dark" enableSystem storageKey="stock-theme">
			{children}
		</NextThemeProvider>
	);
}
