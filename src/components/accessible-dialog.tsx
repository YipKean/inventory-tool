"use client";

import { X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

export function AccessibleDialog( {
	triggerLabel,
	triggerClassName = "button secondary",
	title,
	description,
	closeLabel,
	children,
}: Readonly<{
	triggerLabel: string;
	triggerClassName?: string;
	title: string;
	description: string;
	closeLabel: string;
	children?: ReactNode;
}> ) {
	const [open, setOpen] = useState( false );
	const trigger = useRef<HTMLButtonElement>( null );
	const dialog = useRef<HTMLDivElement>( null );
	const wasOpen = useRef( false );

	useEffect( () => {
		if ( open ) {
			wasOpen.current = true;
			dialog.current?.focus();
			return;
		}

		if ( wasOpen.current ) {
			wasOpen.current = false;
			trigger.current?.focus();
		}
	}, [open] );

	function handleKeyDown( event: React.KeyboardEvent<HTMLDivElement> ) {
		if ( event.key === "Escape" ) {
			setOpen( false );
			return;
		}

		if ( event.key !== "Tab" ) {
			return;
		}

		const focusable = dialog.current?.querySelectorAll<HTMLElement>(
			'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])',
		);

		if ( !focusable?.length ) {
			event.preventDefault();
			return;
		}

		const first = focusable[0];
		const last = focusable[focusable.length - 1];

		if ( event.shiftKey && document.activeElement === first ) {
			event.preventDefault();
			last.focus();
		} else if ( !event.shiftKey && document.activeElement === last ) {
			event.preventDefault();
			first.focus();
		}
	}

	return (
		<>
			<button
				className={triggerClassName}
				type="button"
				ref={trigger}
				onClick={() => setOpen( true )}
			>
				{triggerLabel}
			</button>
			{open ? (
				<div className="dialog-backdrop" onMouseDown={() => setOpen( false )}>
					<div
						aria-describedby="dialog-description"
						aria-labelledby="dialog-title"
						aria-modal="true"
						className="dialog-panel"
						onKeyDown={handleKeyDown}
						onMouseDown={( event ) => event.stopPropagation()}
						ref={dialog}
						role="dialog"
						tabIndex={-1}
					>
						<button
							className="icon-button dialog-close"
							type="button"
							aria-label={closeLabel}
							onClick={() => setOpen( false )}
						>
							<X size={18} aria-hidden="true" />
						</button>
						<h2 id="dialog-title">{title}</h2>
						<p id="dialog-description">{description}</p>
						{children}
					</div>
				</div>
			) : null}
		</>
	);
}
