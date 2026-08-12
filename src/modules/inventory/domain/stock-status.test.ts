import { describe, expect, it } from "vitest";
import { deriveStockStatus } from "@/modules/inventory/domain/stock-status";

describe( "stock status", () => {
	it( "derives negative, out, low, and ok without persistence", () => {
		expect( deriveStockStatus( "-0.1", "2" ) ).toBe( "negative" );
		expect( deriveStockStatus( "0", "2" ) ).toBe( "out" );
		expect( deriveStockStatus( "2", "2" ) ).toBe( "low" );
		expect( deriveStockStatus( "3", "2" ) ).toBe( "ok" );
		expect( deriveStockStatus( "1", null ) ).toBe( "ok" );
	} );
} );
