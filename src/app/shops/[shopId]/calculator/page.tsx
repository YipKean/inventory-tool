import { notFound } from "next/navigation";
import { z } from "zod";
import { TranslatedBoundaryPage } from "@/components/translated-boundary-page";

type CalculatorPageProperties = Readonly<{ params: Promise<{ shopId: string }> }>;

export default async function CalculatorPage( { params }: CalculatorPageProperties ) {
	const shopId = z
		.string()
		.uuid()
		.safeParse( ( await params ).shopId );

	if ( !shopId.success ) {
		notFound();
	}

	return <TranslatedBoundaryPage pageKey="calculator" shopId={shopId.data} />;
}
