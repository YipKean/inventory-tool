import { CheckCircle2 } from "lucide-react";
import { ActionLink, PageHeader, SetupState, Surface } from "@/components/page-layout";

export type BoundaryCard = Readonly<{ title: string; description: string }>;

type BoundaryPageProperties = Readonly<{
	eyebrow: string;
	title: string;
	description: string;
	shopContext?: string;
	cards: readonly BoundaryCard[];
	sectionTitle: string;
	sectionDescription: string;
	setupTitle: string;
	setupDescription: string;
	showSetup?: boolean;
	action?: Readonly<{ href: string; label: string }>;
}>;

export function BoundaryPage( {
	eyebrow,
	title,
	description,
	shopContext,
	cards,
	sectionTitle,
	sectionDescription,
	setupTitle,
	setupDescription,
	showSetup = true,
	action,
}: BoundaryPageProperties ) {
	return (
		<div className="page-stack">
			<PageHeader
				eyebrow={eyebrow}
				title={title}
				description={description}
				shopContext={shopContext}
				actions={action ? <ActionLink href={action.href}>{action.label}</ActionLink> : undefined}
			/>
			<Surface title={sectionTitle} description={sectionDescription}>
				<div className="workflow-grid">
					{cards.map( ( card ) => (
						<article className="workflow-card" key={card.title}>
							<CheckCircle2 size={20} aria-hidden="true" />
							<h3>{card.title}</h3>
							<p>{card.description}</p>
						</article>
					) )}
				</div>
			</Surface>
			{showSetup ? <SetupState title={setupTitle} description={setupDescription} /> : null}
		</div>
	);
}
