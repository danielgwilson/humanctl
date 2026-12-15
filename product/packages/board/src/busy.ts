// Track pending writes by kind, board and card so reads preserve local changes until the server responds.
// The page can switch boards during a write, and two boards can use the same card ID.

export const voteKey = (boardId: string, cardId: string): string => `v:${boardId} ${cardId}`;
export const pinKey = (boardId: string, cardId: string): string => `p:${boardId} ${cardId}`;
