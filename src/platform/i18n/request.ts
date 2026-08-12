import { getRequestConfig } from "next-intl/server";
import { defaultLocale, defaultTimeZone } from "@/platform/i18n/config";

export default getRequestConfig( async () => ( {
	locale: defaultLocale,
	timeZone: defaultTimeZone,
	messages: ( await import( "../../../messages/en-MY.json" ) ).default,
} ) );
