import type { Metadata } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getMessages, getTranslations } from "next-intl/server";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
	const t = await getTranslations( "app" );

	return {
		title: {
			default: t( "name" ),
			template: `%s · ${t( "name" )}`,
		},
		description: t( "description" ),
	};
}

type RootLayoutProperties = Readonly<{ children: ReactNode }>;

export default async function RootLayout( { children }: RootLayoutProperties ) {
	const messages = await getMessages();

	return (
		<html lang="en-MY" suppressHydrationWarning>
			<body>
				<NextIntlClientProvider messages={messages}>
					<ThemeProvider>
						<AppShell>{children}</AppShell>
					</ThemeProvider>
				</NextIntlClientProvider>
			</body>
		</html>
	);
}
