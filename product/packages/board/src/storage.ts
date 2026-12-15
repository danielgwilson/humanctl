// A tab keeps the identity of the page it opened. Never reuse an old,
// unscoped decision, even if the next installation uses the same address.
const profile = typeof document === 'undefined' ? '' : document.documentElement?.dataset?.humanctlProfile;
export const storageKey = (key: string): string => profile ? `${key}:${profile}` : key;
export const profileHeaders = (): Record<string, string> => profile ? { 'x-humanctl-profile': profile } : {};
