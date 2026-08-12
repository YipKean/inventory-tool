export type FieldErrors = Readonly<Record<string, readonly string[]>>;

type SuccessfulActionResult<Data> = Readonly<{
	ok: true;
	data: Data;
}>;

type FailedActionResult = Readonly<{
	ok: false;
	code: string;
	messageKey: string;
	fieldErrors?: FieldErrors;
	requestId: string;
}>;

export type ActionResult<Data> = SuccessfulActionResult<Data> | FailedActionResult;
