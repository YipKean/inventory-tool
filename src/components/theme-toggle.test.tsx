import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ThemeToggle } from "@/components/theme-toggle";
import { renderWithMessages } from "@/test/render";

const setTheme = vi.fn();

vi.mock( "next-themes", () => ( {
	useTheme: () => ( { theme: "dark", setTheme } ),
} ) );

describe( "theme control", () => {
	beforeEach( () => setTheme.mockClear() );

	it( "cycles from dark to light with an accessible name", () => {
		renderWithMessages( <ThemeToggle /> );
		const control = screen.getByRole( "button", { name: /theme: dark.*light/i } );

		fireEvent.click( control );
		expect( setTheme ).toHaveBeenCalledWith( "light" );
	} );
} );
