import { notFound } from "next/navigation";
import { z } from "zod";
import { TranslatedBoundaryPage } from "@/components/translated-boundary-page";

type ClonePageProperties = Readonly<{ params: Promise<{ shopId: string; stockItemId: string }> }>;
const routeSchema = z.object( { shopId: z.string().uuid(), stockItemId: z.string().uuid() } );

export default async function ClonePage( { params }: ClonePageProperties ) {
	const route = routeSchema.safeParse( await params );

	if ( !route.success ) {
		notFound();
	}

	return (
		<TranslatedBoundaryPage
			pageKey="clone"
			shopId={route.data.shopId}
			entityId={route.data.stockItemId}
		/>
	);
}
