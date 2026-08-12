import { config } from "dotenv";
import { seedLocalFoundation } from "../src/platform/seed/local-seed";
import { createLocalDatabase } from "../src/platform/db/local";

config( { path: ".env.local", quiet: true } );

function readArgument( name: string ) {
	const index = process.argv.indexOf( `--${name}` );
	const value = index >= 0 ? process.argv[index + 1]?.trim() : "";

	if ( !value ) {
		throw new Error( `--${name} is required.` );
	}

	return value;
}

const connectionString = process.env.RUNTIME_DATABASE_URL;

if ( !connectionString ) {
	throw new Error( "RUNTIME_DATABASE_URL is required." );
}

const database = createLocalDatabase( connectionString, { maxConnections: 1 } );

try {
	const result = await seedLocalFoundation( database, {
		organizationId: readArgument( "organization" ),
		principal: {
			subject: readArgument( "subject" ),
			email: readArgument( "email" ).toLowerCase(),
		},
	} );

	process.stdout.write( `${JSON.stringify( result )}\n` );
} finally {
	await database.close();
}
