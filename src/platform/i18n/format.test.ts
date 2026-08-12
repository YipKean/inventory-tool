import { describe, expect, it } from "vitest";
import { formatMoney, formatQuantity } from "@/platform/i18n/format";

describe( "en-MY display formatting", () => {
	it( "formats MYR only at the display boundary", () => {
		expect( formatMoney( "0" ) ).toBe( "RM\u00a00.00" );
		expect( formatMoney( "0.86" ) ).toBe( "RM\u00a00.86" );
	} );

	it( "rounds quantity for display without changing its input string", () => {
		const exact = "1234.56789";

		expect( formatQuantity( exact ) ).toBe( "1,234.568" );
		expect( exact ).toBe( "1234.56789" );
	} );
} );
