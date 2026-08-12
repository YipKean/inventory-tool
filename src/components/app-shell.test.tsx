import { screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppShell } from "@/components/app-shell";
import { renderWithMessages } from "@/test/render";

let currentPath = "/";

vi.mock( "next/navigation", () => ( {
	usePathname: () => currentPath,
} ) );

describe( "application shell navigation", () => {
	beforeEach( () => {
		currentPath = "/";
	} );

	it( "marks only the active nested section and not the shop overview", () => {
		const shopId = "11111111-1111-4111-8111-111111111111";
		currentPath = `/shops/${shopId}/catalog`;
		renderWithMessages(
			<AppShell>
				<p>Content</p>
			</AppShell>,
		);

		for ( const link of screen.getAllByRole( "link", { name: "Stock" } ) ) {
			expect( link ).toHaveAttribute( "data-current", "true" );
		}

		for ( const link of screen.getAllByRole( "link", { name: "Overview" } ) ) {
			expect( link ).not.toHaveAttribute( "data-current" );
		}
	} );

	it( "exposes skip, primary, and desktop navigation landmarks", () => {
		renderWithMessages(
			<AppShell>
				<p>Content</p>
			</AppShell>,
		);

		expect( screen.getByRole( "link", { name: "Skip to main content" } ) ).toHaveAttribute(
			"href",
			"#main-content",
		);
		expect( screen.getByRole( "navigation", { name: "Primary navigation" } ) ).toBeInTheDocument();
		expect(
			screen.getByRole( "complementary", { name: "Application navigation" } ),
		).toBeInTheDocument();
	} );
} );
