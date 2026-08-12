import { notFound } from "next/navigation";
import { z } from "zod";
import { TranslatedBoundaryPage } from "@/components/translated-boundary-page";

type NewReceiptPageProperties = Readonly<{ params: Promise<{ shopId: string }> }>;

export default async function NewReceiptPage( { params }: NewReceiptPageProperties ) {
	const shopId = z
		.string()
		.uuid()
		.safeParse( ( await params ).shopId );

	if ( !shopId.success ) {
		notFound();
	}

	return <TranslatedBoundaryPage pageKey="receiptNew" shopId={shopId.data} />;
}
