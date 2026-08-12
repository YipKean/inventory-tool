import { notFound } from "next/navigation";
import { z } from "zod";
import { TranslatedBoundaryPage } from "@/components/translated-boundary-page";

type ReceivingPageProperties = Readonly<{ params: Promise<{ shopId: string }> }>;

export default async function ReceivingPage( { params }: ReceivingPageProperties ) {
	const shopId = z
		.string()
		.uuid()
		.safeParse( ( await params ).shopId );

	if ( !shopId.success ) {
		notFound();
	}

	return (
		<TranslatedBoundaryPage
			pageKey="receiving"
			shopId={shopId.data}
			actionHref={`/shops/${shopId.data}/receiving/new`}
		/>
	);
}
