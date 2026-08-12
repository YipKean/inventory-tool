import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
	FoundationActionForm,
	type FoundationFormLabels,
} from "@/components/foundation-action-form";
import { renderWithMessages } from "@/test/render";

const labels = new Proxy(
	{},
	{ get: ( _target, property ) => String( property ) },
) as FoundationFormLabels;
const shared = {
	shopId: "00000000-0000-4000-8000-000000000001",
	organizationId: "00000000-0000-4000-8000-000000000002",
	entityId: "00000000-0000-4000-8000-000000000003",
	commandId: "00000000-0000-4000-8000-000000000004",
	idempotencyKey: "browser-command-0004",
	options: [{ id: "00000000-0000-4000-8000-000000000005", label: "Creamer", meta: "g" }],
	labels,
} as const;

describe( "Foundation action form", () => {
	it( "keeps posting identity stable in caller-rendered fields", () => {
		const { container } = renderWithMessages(
			<FoundationActionForm {...shared} kind="receiptDetail" />,
		);

		expect( container.querySelector<HTMLInputElement>( 'input[name="commandId"]' )?.value ).toBe(
			shared.commandId,
		);
		expect( container.querySelector<HTMLInputElement>( 'input[name="idempotencyKey"]' )?.value ).toBe(
			shared.idempotencyKey,
		);
	} );

	it( "allows staff to count without exposing finalisation", () => {
		const { rerender } = renderWithMessages(
			<FoundationActionForm {...shared} canFinalize={false} kind="stocktakeDetail" />,
		);
		expect( screen.getByRole( "button", { name: labels.submit } ) ).toBeInTheDocument();
		expect( screen.queryByRole( "button", { name: labels.finalize } ) ).not.toBeInTheDocument();

		rerender( <FoundationActionForm {...shared} canFinalize kind="stocktakeDetail" /> );
		expect( screen.getByRole( "button", { name: labels.finalize } ) ).toBeInTheDocument();
	} );

	it( "renders every active item for a full count", async () => {
		renderWithMessages(
			<FoundationActionForm
				{...shared}
				kind="stocktakes"
				options={[
					...shared.options,
					{ id: "00000000-0000-4000-8000-000000000006", label: "Tea", meta: "g" },
				]}
			/>,
		);
		await screen.getByLabelText( labels.count ).focus();
		const type = screen.getByLabelText( labels.count );
		( type as HTMLSelectElement ).value = "full";
		type.dispatchEvent( new Event( "change", { bubbles: true } ) );

		expect( await screen.findByRole( "group", { name: "Creamer" } ) ).toBeInTheDocument();
		expect( screen.getByRole( "group", { name: "Tea" } ) ).toBeInTheDocument();
	} );
} );
