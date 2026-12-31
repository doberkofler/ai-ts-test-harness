export const parseFunctionNameFromSignature = (signature: string): string => {
	const match = /function\s+(?<name>[A-Za-z_$][\w$]*)\s*\(/u.exec(signature);
	const name = match?.groups?.['name'];
	if (typeof name !== 'string') {
		throw new TypeError(`Unable to extract function name from signature: ${signature}`);
	}

	return name;
};
