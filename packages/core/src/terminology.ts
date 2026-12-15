/**
 * User-facing terms, centralized so branding can change in one place. Code identifiers use the
 * neutral "gm" / "GameMaster" regardless of what is displayed.
 */
export const TERMS = {
  gameMaster: 'Game Master',
  gameMasters: 'Game Masters',
  gameMasterShort: 'GM',
  ruleOfCool: 'Rule of Cool',
  productName: 'Beyond the Board',
} as const;

export type TermKey = keyof typeof TERMS;
