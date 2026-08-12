import { ExactDecimal, type DecimalString } from "@/modules/inventory/domain/decimal";
import { defaultCurrency, defaultLocale } from "@/platform/i18n/config";

export function formatMoney( value: DecimalString, maximumFractionDigits = 2 ) {
	return new Intl.NumberFormat( defaultLocale, {
		style: "currency",
		currency: defaultCurrency,
		minimumFractionDigits: 2,
		maximumFractionDigits,
	} ).format( new ExactDecimal( value ).toNumber() );
}

export function formatQuantity( value: DecimalString, maximumFractionDigits = 3 ) {
	return new Intl.NumberFormat( defaultLocale, {
		maximumFractionDigits,
	} ).format( new ExactDecimal( value ).toNumber() );
}
