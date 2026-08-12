import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const workerDirectory = path.resolve( ".open-next" );
const forbiddenPatterns = [
	/{?require\(["']pg["']\)/,
	/from\s*["']pg["']/,
	/node_modules[\\/]pg[\\/]/,
];

async function collectJavaScriptFiles( directory ) {
	const entries = await readdir( directory, { withFileTypes: true } );
	const files = [];

	for ( const entry of entries ) {
		const entryPath = path.join( directory, entry.name );

		if ( entry.isDirectory() ) {
			files.push( ...( await collectJavaScriptFiles( entryPath ) ) );
			continue;
		}

		if ( /\.(?:js|mjs|cjs)$/.test( entry.name ) ) {
			files.push( entryPath );
		}
	}

	return files;
}

const files = await collectJavaScriptFiles( workerDirectory );
const violations = [];

for ( const file of files ) {
	const source = await readFile( file, "utf8" );

	if ( forbiddenPatterns.some( ( pattern ) => pattern.test( source ) ) ) {
		violations.push( path.relative( process.cwd(), file ) );
	}
}

if ( violations.length > 0 ) {
	throw new Error( `Local pg adapter leaked into the Worker bundle: ${violations.join( ", " )}` );
}

console.log( `Worker boundary check passed across ${files.length} JavaScript files.` );
