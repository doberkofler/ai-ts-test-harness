export const writeLine = (text: string): void => {
	process.stdout.write(`${text}\n`);
};

export const writeErrorLine = (text: string): void => {
	process.stderr.write(`${text}\n`);
};
