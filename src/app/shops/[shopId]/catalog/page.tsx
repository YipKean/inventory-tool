import { notFound } from "next/navigation";
import { z } from "zod";
import { TranslatedBoundaryPage } from "@/components/translated-boundary-page";

type CatalogPageProperties = Readonly<{ params: Promise<{ shopId: string }> }>;

export default async function CatalogPage( { params }: CatalogPageProperties ) {
	const shopId = z
		.string()
		.uuid()
		.safeParse( ( await params ).shopId );
	if ( !shopId.success ) notFound();

	return (
		<TranslatedBoundaryPage
			pageKey="catalog"
			shopId={shopId.data}
			actionHref={`/shops/${shopId.data}/movements`}
		/>
	);
}
