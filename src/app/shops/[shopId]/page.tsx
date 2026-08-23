import { notFound } from "next/navigation";
import { z } from "zod";
import { TranslatedBoundaryPage } from "@/components/translated-boundary-page";

type ShopContextPageProperties = Readonly<{ params: Promise<{ shopId: string }> }>;

export default async function ShopContextPage( { params }: ShopContextPageProperties ) {
	const shopId = z
		.string()
		.uuid()
		.safeParse( ( await params ).shopId );

	if ( !shopId.success ) {
		notFound();
	}

	return (
		<TranslatedBoundaryPage
			pageKey="overview"
			shopId={shopId.data}
			actionHref={`/shops/${shopId.data}/production`}
		/>
	);
}
