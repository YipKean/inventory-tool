import { notFound } from "next/navigation";
import { z } from "zod";
import { TranslatedBoundaryPage } from "@/components/translated-boundary-page";

type MovementsPageProperties = Readonly<{ params: Promise<{ shopId: string }> }>;

export default async function MovementsPage( { params }: MovementsPageProperties ) {
	const shopId = z
		.string()
		.uuid()
		.safeParse( ( await params ).shopId );

	if ( !shopId.success ) {
		notFound();
	}

	return <TranslatedBoundaryPage pageKey="movements" shopId={shopId.data} />;
}
