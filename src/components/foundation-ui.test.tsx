import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { AccessibleDialog } from "@/components/accessible-dialog";
import { ShopSwitcher } from "@/components/app-shell";
import { ResponsiveRecords } from "@/components/page-layout";
import { renderWithMessages } from "@/test/render";

describe( "Foundation UI primitives", () => {
	it( "shows a shop switcher only when multiple shops are assigned", () => {
		const { rerender } = renderWithMessages(
			<ShopSwitcher
				label="Choose shop"
				currentShopId="one"
				shops={[{ id: "one", name: "One", href: "/shops/one" }]}
			/>,
		);
		expect( screen.queryByRole( "combobox", { name: "Choose shop" } ) ).not.toBeInTheDocument();

		rerender( <ShopSwitcherFixture /> );
		expect( screen.getByRole( "combobox", { name: "Choose shop" } ) ).toBeInTheDocument();
	} );

	it( "renders equivalent table and narrow-card record alternatives", () => {
		renderWithMessages(
			<ResponsiveRecords
				caption="Stock records"
				columns={["Item", "Status"]}
				rows={[{ id: "tea", values: ["Tea", "OK"] }]}
			/>,
		);

		expect( screen.getByRole( "table", { name: "Stock records" } ) ).toBeInTheDocument();
		expect( screen.getByLabelText( "Stock records" ) ).toHaveClass( "card-view" );
		expect( screen.getAllByText( "Tea" ) ).toHaveLength( 2 );
	} );

	it( "focuses, closes, and restores focus for the accessible dialog", () => {
		renderWithMessages(
			<AccessibleDialog
				triggerLabel="Open note"
				title="Fixture only"
				description="No persistence"
				closeLabel="Close note"
			/>,
		);
		const trigger = screen.getByRole( "button", { name: "Open note" } );
		expect( trigger ).not.toHaveFocus();
		fireEvent.click( trigger );
		const dialog = screen.getByRole( "dialog" );
		expect( dialog ).toHaveFocus();
		fireEvent.keyDown( dialog, { key: "Escape" } );
		expect( screen.queryByRole( "dialog" ) ).not.toBeInTheDocument();
		expect( trigger ).toHaveFocus();
	} );
} );

function ShopSwitcherFixture() {
	return (
		<ShopSwitcher
			label="Choose shop"
			currentShopId="one"
			shops={[
				{ id: "one", name: "One", href: "/shops/one" },
				{ id: "two", name: "Two", href: "/shops/two" },
			]}
		/>
	);
}
