import { getTranslations } from "next-intl/server";
import { AccessibleDialog } from "@/components/accessible-dialog";
import { ShopSwitcher } from "@/components/app-shell";
import { Notice, PageHeader, ResponsiveRecords, Surface } from "@/components/page-layout";
import { ScratchCalculator } from "@/modules/costing/ui/scratch-calculator";
import { formatMoney } from "@/platform/i18n/format";

const fixtureShopId = "11111111-1111-4111-8111-111111111111";
const fixtureLines = [
	{ type: "direct" as const, stockItemId: "creamer", quantity: "20", unitCode: "g" },
	{
		type: "yield" as const,
		stockItemId: "sugar",
		sourceQuantity: "1",
		sourceUnitCode: "kg",
		outputQuantity: "500",
		outputUnitCode: "ml",
		outputUsed: "40",
		outputUsedUnitCode: "ml",
	},
	{
		type: "yield" as const,
		stockItemId: "tea",
		sourceQuantity: "100",
		sourceUnitCode: "g",
		outputQuantity: "3000",
		outputUnitCode: "ml",
		outputUsed: "300",
		outputUsedUnitCode: "ml",
	},
];

export default async function FoundationPreviewPage() {
	const t = await getTranslations( "preview" );
	const columns = t.raw( "columns" ) as readonly string[];

	return (
		<div className="page-stack" data-acceptance-fixture="true">
			<PageHeader
				eyebrow={t( "eyebrow" )}
				title={t( "title" )}
				description={t( "description" )}
				shopContext={t( "shopContext" )}
				actions={
					<AccessibleDialog
						triggerLabel={t( "dialogAction" )}
						title={t( "dialogTitle" )}
						description={t( "dialogDescription" )}
						closeLabel={t( "dialogClose" )}
					/>
				}
			/>
			<Notice title={t( "fixtureLabel" )}>{t( "description" )}</Notice>
			<ShopSwitcher
				label={t( "switcherLabel" )}
				currentShopId={fixtureShopId}
				shops={[
					{ id: fixtureShopId, name: t( "shopOne" ), href: "/foundation-preview" },
					{
						id: "22222222-2222-4222-8222-222222222222",
						name: t( "shopTwo" ),
						href: "/foundation-preview",
					},
				]}
			/>
			<Surface title={t( "recordsTitle" )} description={t( "recordsDescription" )}>
				<ResponsiveRecords
					caption={t( "recordsCaption" )}
					columns={columns}
					rows={[
						{
							id: "creamer",
							values: [
								t( "itemCreamer" ),
								t( "creamerOnHand" ),
								t( "statusLow" ),
								t( "unitCost", { cost: formatMoney( "0.006", 3 ) } ),
							],
						},
						{
							id: "sugar",
							values: [
								t( "itemSugar" ),
								t( "sugarOnHand" ),
								t( "statusOk" ),
								t( "unitCost", { cost: formatMoney( "0.006", 3 ) } ),
							],
						},
						{
							id: "tea",
							values: [
								t( "itemTea" ),
								t( "teaOnHand" ),
								t( "statusOk" ),
								t( "unitCost", { cost: formatMoney( "0.026", 3 ) } ),
							],
						},
					]}
				/>
			</Surface>
			<ScratchCalculator
				fixtureLabel={t( "fixtureLabel" )}
				items={[
					{ id: "creamer", name: t( "itemCreamer" ), dimension: "mass", averageUnitCost: "0.006" },
					{ id: "sugar", name: t( "itemSugar" ), dimension: "mass", averageUnitCost: "0.006" },
					{ id: "tea", name: t( "itemTea" ), dimension: "mass", averageUnitCost: "0.026" },
				]}
				initialLines={fixtureLines}
			/>
		</div>
	);
}
