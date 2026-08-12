export type FieldErrors = Readonly<Record<string, readonly string[]>>;

export type ActionResult<Data> =
	| Readonly<{
			ok: true;
			data: Data;
	  }>
	| Readonly<{
			ok: false;
			code: string;
			messageKey: string;
			fieldErrors?: FieldErrors;
			requestId: string;
	  }>;
