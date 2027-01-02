/** Wire shape only. The dialogue and recipient mapping are never imported by the client. */
export type SpecialScene = { id: string; animation: string; line: string; after?: string };
export type SpecialEdition = {
  version: 1;
  opening: SpecialScene[];
  firstClick: SpecialScene[];
  secondClick: SpecialScene[];
  reunion: SpecialScene[];
  dialogues: Record<string, string[]>;
  rare: SpecialScene[];
};
