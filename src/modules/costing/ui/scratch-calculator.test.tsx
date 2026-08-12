import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import { fireEvent, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ScratchCalculator } from "@/modules/costing/ui/scratch-calculator";
import { renderWithMessages } from "@/test/render";
import messages from "../../../../messages/en-MY.json";

const items = [
	{ id: "creamer", name: "Creamer", dimension: "mass" as const, averageUnitCost: "0.006" },
	{ id: "unknown", name: "Unknown", dimension: "mass" as const, averageUnitCost: null },
];

describe( "scratch calculator UI", () => {
	it( "adds, removes, and changes a cost-line type", () => {
		renderWithMessages( <ScratchCalculator items={items} /> );

		fireEvent.click( screen.getByRole( "button", { name: "Add line" } ) );
		expect( screen.getByRole( "group", { name: "Cost line 2" } ) ).toBeInTheDocument();
		fireEvent.change( screen.getAllByRole( "combobox", { name: /type for cost line/i } )[0], {
			target: { value: "yield" },
		} );
		expect( screen.getByText( "Source quantity" ) ).toBeInTheDocument();
		fireEvent.click( screen.getByRole( "button", { name: "Remove cost line 2" } ) );
		expect( screen.queryByRole( "group", { name: "Cost line 2" } ) ).not.toBeInTheDocument();
	} );

	it( "associates accessible errors with invalid quantity inputs", () => {
		renderWithMessages( <ScratchCalculator items={items} /> );
		const quantity = screen.getByRole( "textbox", { name: "Quantity used" } );

		fireEvent.change( quantity, { target: { value: "0" } } );

		expect( screen.getByRole( "alert" ) ).toHaveTextContent( /positive quantities/i );
		expect( quantity ).toHaveAttribute( "aria-invalid", "true" );
		expect( quantity ).toHaveAttribute( "aria-describedby", "calculator-error" );
	} );

	it( "renders exact known total and unknown-cost incomplete state", () => {
		const { rerender } = renderWithMessages(
			<ScratchCalculator
				items={items}
				initialLines={[{ type: "direct", stockItemId: "creamer", quantity: "20", unitCode: "g" }]}
			/>,
		);
		expect( screen.getAllByText( /RM\s0\.12/ ) ).toHaveLength( 2 );

		rerender(
			<NextIntlFixture>
				<ScratchCalculator
					key="unknown-calculator"
					items={items}
					initialLines={[{ type: "direct", stockItemId: "unknown", quantity: "1", unitCode: "g" }]}
				/>
			</NextIntlFixture>,
		);
		expect( screen.getAllByText( "Incomplete cost" ).length ).toBeGreaterThan( 0 );
	} );
} );

function NextIntlFixture( { children }: Readonly<{ children: ReactNode }> ) {
	return (
		<NextIntlClientProvider locale="en-MY" timeZone="Asia/Kuala_Lumpur" messages={messages}>
			{children}
		</NextIntlClientProvider>
	);
}
