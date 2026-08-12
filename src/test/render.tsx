import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { render } from "@testing-library/react";
import messages from "../../messages/en-MY.json";

export function renderWithMessages( ui: ReactElement ) {
	return render(
		<NextIntlClientProvider locale="en-MY" timeZone="Asia/Kuala_Lumpur" messages={messages}>
			{ui}
		</NextIntlClientProvider>,
	);
}
