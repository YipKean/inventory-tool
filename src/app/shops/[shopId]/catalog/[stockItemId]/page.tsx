import { notFound } from "next/navigation";
import { z } from "zod";
import { TranslatedBoundaryPage } from "@/components/translated-boundary-page";

type ItemPageProperties = Readonly<{ params: Promise<{ shopId: string; stockItemId: string }> }>;
const routeSchema = z.object( { shopId: z.string().uuid(), stockItemId: z.string().uuid() } );

export default async function ItemPage( { params }: ItemPageProperties ) {
	const route = routeSchema.safeParse( await params );

	if ( !route.success ) {
		notFound();
	}

	return (
		<TranslatedBoundaryPage
			pageKey="item"
			shopId={route.data.shopId}
			entityId={route.data.stockItemId}
		/>
	);
}
