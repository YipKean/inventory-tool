import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeToggle } from "@/components/theme-toggle";
import { renderWithMessages } from "@/test/render";

const setTheme = vi.fn();
let resolvedTheme = "dark";

vi.mock( "next-themes", () => ( {
	useTheme: () => ( { resolvedTheme, setTheme } ),
} ) );

describe( "theme control", () => {
	beforeEach( () => {
		resolvedTheme = "dark";
		setTheme.mockClear();
	} );

	it( "switches from dark to light with an accessible name", () => {
		renderWithMessages( <ThemeToggle /> );
		const control = screen.getByRole( "button", { name: /theme: dark.*light/i } );

		fireEvent.click( control );
		expect( setTheme ).toHaveBeenCalledWith( "light" );
	} );

	it( "switches from light to dark in one action", () => {
		resolvedTheme = "light";
		renderWithMessages( <ThemeToggle /> );
		const control = screen.getByRole( "button", { name: /theme: light.*dark/i } );

		fireEvent.click( control );
		expect( setTheme ).toHaveBeenCalledWith( "dark" );
	} );
} );
