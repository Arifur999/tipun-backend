/** Nobody else may call themselves by our name. A code "from Tipun" would look like the one we send for a login. */
export const isOurName = (name: string) => /(?<![\p{L}\p{M}])(tipun|টিপুন)(?![\p{L}\p{M}])/iu.test(name);
