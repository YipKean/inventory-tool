import { createHash, randomBytes } from "node:crypto";
import { config } from "dotenv";
import pg from "pg";

config( { path: ".env.local", quiet: true } );

function readArgument( name ) {
	const index = process.argv.indexOf( `--${name}` );

	if ( index < 0 || !process.argv[index + 1] ) {
		throw new Error( `--${name} is required.` );
	}

	return process.argv[index + 1].trim();
}

const organizationName = readArgument( "organization" );
const invitedEmail = readArgument( "email" ).toLowerCase();
const migrationDatabaseUrl = process.env.MIGRATION_DATABASE_URL;

if ( !migrationDatabaseUrl ) {
	throw new Error( "MIGRATION_DATABASE_URL is required." );
}

if ( !organizationName || !invitedEmail.includes( "@" ) ) {
	throw new Error( "A non-empty organization and valid invited email are required." );
}

const rawToken = randomBytes( 32 ).toString( "base64url" );
const tokenHash = createHash( "sha256" ).update( rawToken, "utf8" ).digest( "hex" );
const expiresAt = new Date( Date.now() + 7 * 24 * 60 * 60 * 1000 );
const pool = new pg.Pool( { connectionString: migrationDatabaseUrl, max: 1 } );
const client = await pool.connect();

try {
	await client.query( "BEGIN" );
	const organizations = await client.query(
		"SELECT id FROM organizations WHERE name = $1 ORDER BY created_at",
		[organizationName],
	);

	if ( organizations.rowCount > 1 ) {
		throw new Error( "Multiple organizations share this name; bootstrap by a unique name." );
	}

	let organizationId = organizations.rows[0]?.id;

	if ( !organizationId ) {
		const created = await client.query(
			"INSERT INTO organizations (name) VALUES ($1) RETURNING id",
			[organizationName],
		);
		organizationId = created.rows[0].id;
	}

	const ownerMembership = await client.query(
		"SELECT 1 FROM memberships WHERE organization_id = $1 AND role = 'owner' LIMIT 1",
		[organizationId],
	);

	if ( ownerMembership.rowCount > 0 ) {
		throw new Error( "The organization already has an owner; use the application invitation flow." );
	}

	const pendingInvitation = await client.query(
		`SELECT 1 FROM invitations
		 WHERE organization_id = $1
		 AND invited_email = $2
		 AND role = 'owner'
		 AND accepted_at IS NULL
		 AND expires_at > now()
		 LIMIT 1`,
		[organizationId, invitedEmail],
	);

	if ( pendingInvitation.rowCount > 0 ) {
		throw new Error(
			"A live first-owner invitation already exists; its raw token cannot be recovered.",
		);
	}

	const invitation = await client.query(
		`INSERT INTO invitations (
			organization_id, invited_email, role, token_hash, expires_at
		 ) VALUES ($1, $2, 'owner', $3, $4)
		 RETURNING id`,
		[organizationId, invitedEmail, tokenHash, expiresAt],
	);
	const invitationId = invitation.rows[0].id;

	await client.query(
		`INSERT INTO audit_events (
			organization_id, actor_user_id, event_type, entity_type, entity_id, metadata
		 ) VALUES ($1, NULL, 'invitation.bootstrap_created', 'invitation', $2, $3::jsonb)`,
		[organizationId, invitationId, JSON.stringify( { invitedEmail, role: "owner" } )],
	);
	await client.query( "COMMIT" );

	console.log(
		JSON.stringify( { organizationId, invitationId, invitedEmail, expiresAt, rawToken }, null, 2 ),
	);
} catch ( error ) {
	await client.query( "ROLLBACK" );
	throw error;
} finally {
	client.release();
	await pool.end();
}
