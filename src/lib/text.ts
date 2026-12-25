/** The word for n things: plural(1, 'habit') is 'habit', plural(2, 'leaf', 'leaves') is 'leaves'. */
export const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many)
/** n and its word: count(1, 'page') is '1 page'. */
export const count = (n: number, one: string, many?: string) => `${n} ${plural(n, one, many)}`
