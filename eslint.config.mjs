import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

export default defineConfig( [
	...nextVitals,
	...nextTypescript,
	globalIgnores( [
		".next/**",
		".open-next/**",
		"coverage/**",
		"playwright-report/**",
		"test-results/**",
		"next-env.d.ts",
	] ),
	prettier,
	{
		rules: {
			indent: [ "error", "tab", { SwitchCase: 1 } ],
			"no-mixed-spaces-and-tabs": "error",
			"react-hooks/set-state-in-effect": "off",
			"space-in-parens": [ "error", "always" ],
		},
	},
] );
