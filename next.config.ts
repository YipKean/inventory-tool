import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin( "./src/platform/i18n/request.ts" );

const nextConfig: NextConfig = {
	allowedDevOrigins: ["192.168.1.*"],
	poweredByHeader: false,
	reactStrictMode: true,
};

export default withNextIntl( nextConfig );
