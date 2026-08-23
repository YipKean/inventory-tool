import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted( () => ( {
	create: vi.fn(),
	update: vi.fn(),
	remove: vi.fn(),
	post: vi.fn(),
	revalidatePath: vi.fn(),
	runAuthenticatedShop: vi.fn(),
} ) );

vi.mock( "next/cache", () => ( { revalidatePath: mocks.revalidatePath } ) );
vi.mock( "next/navigation", () => ( {
	redirect: vi.fn( ( href: string ) => {
		const error = new Error( href ) as Error & { digest: string };
		error.digest = `NEXT_REDIRECT;${href}`;
		throw error;
	} ),
} ) );
vi.mock( "@/modules/production/application/batches", async ( importOriginal ) => {
	const original = await importOriginal<typeof import( "@/modules/production/application/batches" )>();

	return {
		...original,
		createProductionBatchDraft: mocks.create,
		updateProductionBatchDraft: mocks.update,
		deleteProductionBatchDraft: mocks.remove,
		postProductionBatch: mocks.post,
	};
} );
vi.mock( "@/platform/auth/request-boundary", () => ( {
	runAuthenticatedShop: mocks.runAuthenticatedShop,
} ) );

import { productionAction } from "@/app/actions/production";

const shopId = "00000000-0000-4000-8000-000000000001";
const productionBatchId = "00000000-0000-4000-8000-000000000002";
const inputId = "00000000-0000-4000-8000-000000000003";
const outputId = "00000000-0000-4000-8000-000000000004";
const commandId = "00000000-0000-4000-8000-000000000005";
const idempotencyKey = "production-action-stable";

function draftForm( intent: "production.create" | "production.update" ) {
	const formData = new FormData();
	formData.set( "intent", intent );
	formData.set( "shopId", shopId );
	formData.set( "producedAt", "2026-08-23T09:30" );
	formData.set( "notes", "Morning batch" );
	formData.set( "outputStockItemId", outputId );
	formData.set( "outputQuantity", "2" );
	formData.set( "outputUnitCode", "kg" );
	formData.append( "inputStockItemId", inputId );
	formData.append( "inputQuantity", "1" );
	formData.append( "inputUnitCode", "kg" );

	if ( intent === "production.update" ) {
		formData.set( "productionBatchId", productionBatchId );
	}

	return formData;
}

function commandForm( intent: "production.delete" | "production.post" ) {
	const formData = new FormData();
	formData.set( "intent", intent );
	formData.set( "shopId", shopId );
	formData.set( "productionBatchId", productionBatchId );
	formData.set( "commandId", commandId );
	formData.set( "idempotencyKey", idempotencyKey );

	return formData;
}

describe( "production Server Action", () => {
	beforeEach( () => {
		vi.clearAllMocks();
		mocks.runAuthenticatedShop.mockImplementation( async ( _shopId, work ) =>
			work( { actor: { role: "staff" }, transaction: { query: vi.fn() } } ),
		);
		mocks.create.mockResolvedValue( { batch: { id: productionBatchId } } );
		mocks.update.mockResolvedValue( {} );
		mocks.remove.mockResolvedValue( undefined );
		mocks.post.mockResolvedValue( {} );
	} );

	it( "returns structured field errors before opening an authenticated transaction", async () => {
		const result = await productionAction( { status: "idle" }, new FormData() );

		expect( result ).toMatchObject( {
			status: "error",
			code: "validation_error",
			messageKey: "invalid",
		} );
		expect( result.fieldErrors ).toBeDefined();
		expect( result.requestId ).toEqual( expect.any( String ) );
		expect( mocks.runAuthenticatedShop ).not.toHaveBeenCalled();
	} );

	it( "creates the draft, revalidates affected views, and redirects after commit", async () => {
		await expect(
			productionAction( { status: "idle" }, draftForm( "production.create" ) ),
		).rejects.toMatchObject( {
			digest: `NEXT_REDIRECT;/shops/${shopId}/production/${productionBatchId}`,
		} );
		expect( mocks.create ).toHaveBeenCalledOnce();
		expect( mocks.revalidatePath ).toHaveBeenCalledWith( `/shops/${shopId}/production` );
		expect( mocks.revalidatePath ).toHaveBeenCalledWith(
			`/shops/${shopId}/production/${productionBatchId}`,
		);
	} );

	it( "preserves stable command identifiers when posting", async () => {
		const result = await productionAction(
			{ status: "idle" },
			commandForm( "production.post" ),
		);

		expect( result ).toMatchObject( { status: "success", messageKey: "posted" } );
		expect( mocks.post ).toHaveBeenCalledWith(
			expect.anything(),
			expect.anything(),
			{ shopId, productionBatchId, commandId, idempotencyKey },
		);
	} );

	it( "deletes a draft and redirects to the production list", async () => {
		await expect(
			productionAction( { status: "idle" }, commandForm( "production.delete" ) ),
		).rejects.toMatchObject( { digest: `NEXT_REDIRECT;/shops/${shopId}/production` } );
		expect( mocks.remove ).toHaveBeenCalledOnce();
	} );
} );
