import { Calculator, ClipboardCheck, PackageCheck, ScrollText } from "lucide-react";
import { getTranslations } from "next-intl/server";
import { ActionLink, PageHeader, Surface } from "@/components/page-layout";

const icons = [PackageCheck, ClipboardCheck, ScrollText, Calculator] as const;

export default async function HomePage() {
	const t = await getTranslations( "home" );
	const cards = t.raw( "cards" ) as readonly { title: string; description: string }[];

	return (
		<div className="page-stack">
			<PageHeader
				eyebrow={t( "eyebrow" )}
				title={t( "title" )}
				description={t( "description" )}
				actions={
					<>
						<ActionLink href="/shops">{t( "primaryAction" )}</ActionLink>
						<ActionLink href="/foundation-preview">{t( "secondaryAction" )}</ActionLink>
					</>
				}
			/>
			<div className="status-row" role="status">
				<span className="status-dot" aria-hidden="true" />
				{t( "status" )}
			</div>
			<Surface title={t( "sectionTitle" )} description={t( "sectionDescription" )}>
				<div className="workflow-grid four-up">
					{cards.map( ( card, index ) => {
						const Icon = icons[index] ?? PackageCheck;

						return (
							<article className="workflow-card" key={card.title}>
								<Icon size={21} aria-hidden="true" />
								<h2>{card.title}</h2>
								<p>{card.description}</p>
							</article>
						);
					} )}
				</div>
			</Surface>
		</div>
	);
}
