import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const routeCases = [
	["src/app/shops/[shopId]/catalog/[stockItemId]/page.tsx", "entityId={route.data.stockItemId}"],
	[
		"src/app/shops/[shopId]/catalog/[stockItemId]/clone/page.tsx",
		"entityId={route.data.stockItemId}",
	],
	["src/app/shops/[shopId]/receiving/[receiptId]/page.tsx", "entityId={route.data.receiptId}"],
	["src/app/shops/[shopId]/stocktakes/[stocktakeId]/page.tsx", "entityId={route.data.stocktakeId}"],
	[
		"src/app/shops/[shopId]/production/[productionBatchId]/page.tsx",
		"productionBatchId={route.data.productionBatchId}",
	],
] as const;

describe( "authoritative detail route wiring", () => {
	it.each( routeCases )( "passes the validated entity identifier from %s", ( path, expected ) => {
		expect( readFileSync( path, "utf8" ) ).toContain( expected );
	} );

	it( "keeps mutations behind real server actions and scoped services", () => {
		const source = readFileSync( "src/app/actions/foundation.ts", "utf8" );
		expect( source ).toContain( '"use server"' );
		expect( source ).toContain( "runAuthenticatedShop" );
		expect( source ).toContain( "postReceipt" );
		expect( source ).toContain( "finalizeStocktake" );
		expect( source ).not.toContain( "createNeonDatabase" );
	} );

	it( "keeps production mutations behind its dedicated scoped Server Action", () => {
		const source = readFileSync( "src/app/actions/production.ts", "utf8" );
		expect( source ).toContain( '"use server"' );
		expect( source ).toContain( "runAuthenticatedShop" );
		expect( source ).toContain( "createProductionBatchDraft" );
		expect( source ).toContain( "postProductionBatch" );
		expect( source ).not.toContain( "createNeonDatabase" );
	} );
} );
