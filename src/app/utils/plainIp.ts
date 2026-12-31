/** ::ffff:203.0.113.9 is the IPv4 address 203.0.113.9 in disguise. Lists of allowed servers, limits and the log all want the plain one. */
export const plainIp = (ip: string) => ip.replace(/^::ffff:(?=\d+\.)/i, "");
