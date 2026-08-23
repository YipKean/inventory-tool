import { notFound } from "next/navigation";
import { z } from "zod";
import { ProductionPage } from "@/modules/production/ui/production-page";

export default async function NewProductionRoute( {
	params,
}: Readonly<{ params: Promise<{ shopId: string }> }> ) {
	const shopId = z.string().uuid().safeParse( ( await params ).shopId );

	if ( !shopId.success ) {
		notFound();
	}

	return <ProductionPage route="new" shopId={shopId.data} />;
}
