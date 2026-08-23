import { notFound } from "next/navigation";
import { z } from "zod";
import { ProductionPage } from "@/modules/production/ui/production-page";

const routeSchema = z.object( {
	shopId: z.string().uuid(),
	productionBatchId: z.string().uuid(),
} );

export default async function ProductionDetailRoute( {
	params,
}: Readonly<{ params: Promise<{ shopId: string; productionBatchId: string }> }> ) {
	const route = routeSchema.safeParse( await params );

	if ( !route.success ) {
		notFound();
	}

	return (
		<ProductionPage
			route="detail"
			shopId={route.data.shopId}
			productionBatchId={route.data.productionBatchId}
		/>
	);
}
