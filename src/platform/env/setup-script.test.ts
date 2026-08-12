import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe( "local setup script", () => {
	it( "never overwrites an existing environment file", () => {
		const workspace = mkdtempSync( path.join( tmpdir(), "stock-tooling-setup-" ) );
		const scripts = path.join( workspace, "scripts" );
		mkdirSync( scripts );
		cpSync( path.resolve( "scripts/setup.ps1" ), path.join( scripts, "setup.ps1" ) );
		writeFileSync(
			path.join( workspace, ".env.example" ),
			"DATABASE_ADMIN_PASSWORD=replace-me-local-admin-password\nDATABASE_MIGRATION_PASSWORD=replace-me-migration-password\nDATABASE_RUNTIME_PASSWORD=replace-me-runtime-password\nNEON_AUTH_COOKIE_SECRET=replace-me-with-at-least-32-random-characters\n",
		);

		execFileSync( "powershell.exe", ["-NoProfile", "-File", path.join( scripts, "setup.ps1" )] );
		const first = readFileSync( path.join( workspace, ".env.local" ), "utf8" );
		execFileSync( "powershell.exe", ["-NoProfile", "-File", path.join( scripts, "setup.ps1" )] );
		const second = readFileSync( path.join( workspace, ".env.local" ), "utf8" );

		expect( second ).toBe( first );
		expect( second ).not.toContain( "replace-me-local-admin-password" );
		expect( second ).not.toContain( "replace-me-migration-password" );
		expect( second ).not.toContain( "replace-me-runtime-password" );
	} );
} );
