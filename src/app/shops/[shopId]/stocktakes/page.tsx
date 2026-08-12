import { notFound } from "next/navigation";
import { z } from "zod";
import { TranslatedBoundaryPage } from "@/components/translated-boundary-page";

type StocktakesPageProperties = Readonly<{ params: Promise<{ shopId: string }> }>;

export default async function StocktakesPage( { params }: StocktakesPageProperties ) {
	const shopId = z
		.string()
		.uuid()
		.safeParse( ( await params ).shopId );

	if ( !shopId.success ) {
		notFound();
	}

	return <TranslatedBoundaryPage pageKey="stocktakes" shopId={shopId.data} />;
}
