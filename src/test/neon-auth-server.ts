export type NeonAuth = ReturnType<typeof createNeonAuth>;

export function createNeonAuth() {
	return {
		getSession: async () => ( { data: null } ),
		handler: () => ( {} ),
	};
}
