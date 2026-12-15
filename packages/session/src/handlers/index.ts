import type { Command, CommandType } from '@btb/protocol';
import { changeCampaignSettings } from './change-campaign-settings';
import { moveCharacter } from './move-character';
import { selectGameMaster } from './select-game-master';
import type { CommandDefinition } from './types';

/** One definition per command type. Adding a command means adding a file and a line here. */
const COMMANDS: { readonly [T in CommandType]: CommandDefinition<T> } = {
  SelectGameMaster: selectGameMaster,
  ChangeCampaignSettings: changeCampaignSettings,
  MoveCharacter: moveCharacter,
};

export function definitionFor(command: Command): CommandDefinition<typeof command.type> {
  return COMMANDS[command.type] as CommandDefinition<typeof command.type>;
}

export type { CommandDefinition, HandlerContext, HandlerOutcome, PendingEvent } from './types';
