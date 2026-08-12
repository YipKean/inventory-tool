import { notFound } from "next/navigation";
import { z } from "zod";
import { TranslatedBoundaryPage } from "@/components/translated-boundary-page";

type ReceiptPageProperties = Readonly<{ params: Promise<{ shopId: string; receiptId: string }> }>;
const routeSchema = z.object( { shopId: z.string().uuid(), receiptId: z.string().uuid() } );

export default async function ReceiptPage( { params }: ReceiptPageProperties ) {
	const route = routeSchema.safeParse( await params );

	if ( !route.success ) {
		notFound();
	}

	return (
		<TranslatedBoundaryPage
			pageKey="receiptDetail"
			shopId={route.data.shopId}
			entityId={route.data.receiptId}
		/>
	);
}
