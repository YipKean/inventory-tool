import { expect, test } from "@playwright/test";

test.beforeEach( async ( { page } ) => {
	await page.goto( "/foundation-preview" );
} );

test( "fits the viewport and adapts navigation and records", async ( { page }, testInfo ) => {
	await expect( page.getByRole( "heading", { level: 1 } ) ).toHaveText( "Daily stock work at a glance." );
	const width = testInfo.project.use.viewport?.width ?? 1440;
	const hasOverflow = await page.evaluate(
		() => document.documentElement.scrollWidth > document.documentElement.clientWidth,
	);
	expect( hasOverflow ).toBe( false );

	if ( width >= 1024 ) {
		await expect( page.getByRole( "complementary", { name: "Application navigation" } ) ).toBeVisible();
		await expect( page.getByRole( "navigation", { name: "Primary navigation" } ) ).toBeHidden();
	} else {
		await expect( page.getByRole( "complementary", { name: "Application navigation" } ) ).toBeHidden();
		await expect( page.getByRole( "navigation", { name: "Primary navigation" } ) ).toBeVisible();
	}

	if ( width >= 768 ) {
		await expect( page.locator( ".table-view" ) ).toBeVisible();
		await expect( page.locator( ".card-view" ) ).toBeHidden();
	} else {
		await expect( page.locator( ".table-view" ) ).toBeHidden();
		await expect( page.locator( ".card-view" ) ).toBeVisible();
	}

	await expect( page.getByRole( "combobox", { name: "Acceptance fixture shop" } ) ).toBeVisible();
} );

test( "keeps interactive targets touch sized and keyboard focus visible", async ( { page } ) => {
	const targets = page.locator(
		'button:visible, input:visible, select:visible, a.button:visible, nav[aria-label="Primary navigation"] a:visible',
	);

	for ( let index = 0; index < ( await targets.count() ); index += 1 ) {
		const box = await targets.nth( index ).boundingBox();
		expect( box?.height ?? 0 ).toBeGreaterThanOrEqual( 43.5 );
	}

	await page.keyboard.press( "Tab" );
	const focusedOutline = await page.evaluate( () => {
		const focused = document.activeElement;
		return focused instanceof HTMLElement ? getComputedStyle( focused ).outlineStyle : "none";
	} );
	expect( focusedOutline ).not.toBe( "none" );
} );

test( "persists theme preference", async ( { page } ) => {
	const theme = page.getByRole( "button", { name: /theme: dark.*light/i } );
	await expect( theme ).toBeVisible();
	await theme.click();
	await expect( page.locator( "html" ) ).toHaveClass( /light/ );
	await page.reload();
	await expect( page.locator( "html" ) ).toHaveClass( /light/ );
} );

test( "keeps core dark and light token pairs at AA contrast", async ( { page } ) => {
	for ( const theme of ["dark", "light"] as const ) {
		if ( theme === "light" ) {
			await page.getByRole( "button", { name: /theme: dark.*light/i } ).click();
		}

		const ratios = await page.evaluate( () => {
			const root = getComputedStyle( document.documentElement );
			const canvas = document.createElement( "canvas" );
			canvas.width = 1;
			canvas.height = 1;
			const context = canvas.getContext( "2d", { willReadFrequently: true } );

			if ( !context ) {
				throw new Error( "Canvas colour context unavailable" );
			}

			function luminance( cssColour: string ) {
				context!.clearRect( 0, 0, 1, 1 );
				context!.fillStyle = cssColour.trim();
				context!.fillRect( 0, 0, 1, 1 );
				const [red, green, blue] = context!.getImageData( 0, 0, 1, 1 ).data;
				const channels = [red, green, blue].map( ( channel ) => {
					const value = channel / 255;
					return value <= 0.04045 ? value / 12.92 : ( ( value + 0.055 ) / 1.055 ) ** 2.4;
				} );

				return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
			}

			function contrast( foreground: string, background: string ) {
				const lighter = Math.max( luminance( foreground ), luminance( background ) );
				const darker = Math.min( luminance( foreground ), luminance( background ) );
				return ( lighter + 0.05 ) / ( darker + 0.05 );
			}

			const token = ( name: string ) => root.getPropertyValue( name );

			return {
				body: contrast( token( "--foreground" ), token( "--background" ) ),
				muted: contrast( token( "--muted" ), token( "--surface" ) ),
				accent: contrast( token( "--accent-ink" ), token( "--accent" ) ),
				error: contrast( token( "--danger" ), token( "--background" ) ),
				focus: contrast( token( "--focus" ), token( "--surface" ) ),
			};
		} );

		for ( const ratio of Object.values( ratios ) ) {
			expect( ratio, `${theme} token contrast` ).toBeGreaterThanOrEqual( 4.5 );
		}
	}
} );

test( "traps and restores dialog focus", async ( { page } ) => {
	const trigger = page.getByRole( "button", { name: "Review setup note" } );
	await trigger.click();
	const dialog = page.getByRole( "dialog", { name: "Fixture only" } );
	await expect( dialog ).toBeFocused();
	await page.keyboard.press( "Tab" );
	await expect( page.getByRole( "button", { name: "Close setup note" } ) ).toBeFocused();
	await page.keyboard.press( "Escape" );
	await expect( dialog ).toBeHidden();
	await expect( trigger ).toBeFocused();
} );

test( "supports calculator line interaction and accessible errors", async ( { page } ) => {
	await expect( page.getByText( "RM\u00a00.86" ) ).toBeVisible();
	await page.getByRole( "button", { name: "Add line" } ).click();
	await expect( page.getByRole( "group", { name: "Cost line 4" } ) ).toBeVisible();
	await page.getByRole( "combobox", { name: "Type for cost line 4" } ).selectOption( "yield" );
	await expect(
		page.getByRole( "group", { name: "Cost line 4" } ).getByText( "Source quantity" ),
	).toBeVisible();
	await page.getByRole( "textbox", { name: "Quantity used" } ).fill( "0" );
	const error = page.locator( "#calculator-error" );
	await expect( error ).toContainText( "positive quantities" );
	await expect( page.getByRole( "textbox", { name: "Quantity used" } ) ).toHaveAttribute(
		"aria-describedby",
		"calculator-error",
	);
} );

test( "renders locale punctuation without mojibake", async ( { page } ) => {
	await expect( page.getByText( "Acceptance fixture · no persistence" ).first() ).toBeVisible();
	await page.goto( "/" );
	await expect( page.getByText( "Foundation Gates 1–5 implemented locally" ) ).toBeVisible();
	await expect( page.locator( "body" ) ).not.toContainText( "Â" );
} );
