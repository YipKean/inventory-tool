import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { postInventory } from "@/modules/inventory/application/posting";
import { InvalidPostingCommandError } from "@/modules/inventory/domain/posting";
import type { ActorAuthorizationContext } from "@/modules/identity/domain/permissions";
import type { ScopedTransaction } from "@/platform/db/scoped-transaction";

describe( "inventory posting application boundary", () => {
	it( "rejects a generic empty command before any database access", async () => {
		const actor: ActorAuthorizationContext = {
			userId: randomUUID(),
			membershipId: randomUUID(),
			organizationId: randomUUID(),
			role: "owner",
			assignedShopIds: [],
		};
		const transaction = {
			query: () => {
				throw new Error( "database access was not expected" );
			},
		} as unknown as ScopedTransaction;

		await expect(
			postInventory( transaction, actor, {
				commandId: randomUUID(),
				idempotencyKey: `empty:${randomUUID()}`,
				shopId: randomUUID(),
				sourceType: "receipt",
				sourceId: randomUUID(),
				effectiveAt: new Date().toISOString(),
				lines: [],
			} ),
		).rejects.toBeInstanceOf( InvalidPostingCommandError );
	} );
} );
