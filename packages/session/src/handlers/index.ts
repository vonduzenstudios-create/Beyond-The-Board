import type { Command, CommandType } from '@btb/protocol';
import { changeCampaignSettings } from './change-campaign-settings';
import { moveCharacter } from './move-character';
import { selectGameMaster } from './select-game-master';
import type { CommandHandler, HandlerContext, HandlerOutcome } from './types';

/** One handler per command type. Adding a command means adding a file and a line here. */
const HANDLERS: { readonly [T in CommandType]: CommandHandler<T> } = {
  SelectGameMaster: selectGameMaster,
  ChangeCampaignSettings: changeCampaignSettings,
  MoveCharacter: moveCharacter,
};

export function handleCommand(context: HandlerContext, command: Command): HandlerOutcome {
  const handler = HANDLERS[command.type] as CommandHandler<typeof command.type>;
  return handler(context, command);
}

export type { HandlerContext, HandlerOutcome, PendingEvent } from './types';
