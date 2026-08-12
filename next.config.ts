import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin( "./src/platform/i18n/request.ts" );

const nextConfig: NextConfig = {
	poweredByHeader: false,
	reactStrictMode: true,
};

export default withNextIntl( nextConfig );
