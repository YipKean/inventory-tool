import { notFound } from "next/navigation";
import { z } from "zod";
import { TranslatedBoundaryPage } from "@/components/translated-boundary-page";

type StocktakePageProperties = Readonly<{
	params: Promise<{ shopId: string; stocktakeId: string }>;
}>;
const routeSchema = z.object( { shopId: z.string().uuid(), stocktakeId: z.string().uuid() } );

export default async function StocktakePage( { params }: StocktakePageProperties ) {
	const route = routeSchema.safeParse( await params );

	if ( !route.success ) {
		notFound();
	}

	return (
		<TranslatedBoundaryPage
			pageKey="stocktakeDetail"
			shopId={route.data.shopId}
			entityId={route.data.stocktakeId}
		/>
	);
}
