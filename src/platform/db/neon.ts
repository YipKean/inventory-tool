import { Pool } from "@neondatabase/serverless";
import {
	createScopedTransactionRunners,
	type ScopedDatabaseRuntime,
} from "@/platform/db/actor-transaction";
import type { ConnectionFactory, QueryRow } from "@/platform/db/scoped-transaction";

export function createNeonDatabase( connectionString: string ): ScopedDatabaseRuntime {
	const pool = new Pool( { connectionString } );
	const connectionFactory: ConnectionFactory = async () => {
		const client = await pool.connect();

		return {
			query: <Row extends QueryRow>( sql: string, parameters: unknown[] = [] ) =>
				client.query<Row>( sql, parameters ),
			release: () => client.release(),
		};
	};
	const runners = createScopedTransactionRunners( connectionFactory );

	return {
		...runners,
		close: () => pool.end(),
	};
}
