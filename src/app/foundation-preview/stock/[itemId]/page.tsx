import { FoundationPrototype } from "@/components/foundation-prototype";

type FoundationItemPreviewPageProperties = Readonly<{ params: Promise<{ itemId: string }> }>;

export default async function FoundationItemPreviewPage( {
	params,
}: FoundationItemPreviewPageProperties ) {
	return <FoundationPrototype view="item" itemId={( await params ).itemId} />;
}
