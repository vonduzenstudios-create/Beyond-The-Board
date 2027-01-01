import type { Command, CommandType } from '@btb/protocol';
import { longRest } from './rest';
import { familiarOrder } from './familiar';
import { beginCasting, finishCasting } from './extended';
import { changeCampaignSettings, setSessionPaused } from './change-campaign-settings';
import { correctCharacterResource } from './character-resources';
import { recover, setExhaustion } from './recovery';
import { survivalAction } from './survival';
import { equipItem } from './equip-item';
import { recoverAmmunition } from './recover-ammunition';
import { chooseCharacter } from './choose-character';
import {
  autoRollCombat,
  combatAttack,
  combatAction,
  combatDash,
  setCombatCondition,
  endEncounter,
  endTurn,
  rollCombat,
  startEncounter,
} from './combat';
import {
  commitCheck,
  declineIntent,
  requestClarification,
  requestParticipation,
  resolveAdjudication,
  resolveParticipation,
  resolveWithoutRoll,
  startAdjudicationAttempt,
} from './gm-stage';
import {
  answerClarification,
  assist,
  cancelAdjudication,
  cancelIntent,
  declareIntent,
  participate,
} from './intent';
import { lookAround } from './look-around';
import { enterRegion, moveCharacter, stepCharacter, travel } from './move-character';
import {
  completePresentation,
  deliverNarration,
  expirePresentation,
  skipPresentation,
} from './presentation';
import { cancelQueuedAction } from './queue';
import { autoRoll, rollCheck } from './roll';
import { selectGameMaster } from './select-game-master';
import { expireAdjudication, handleDisconnect } from './system';
import type { CommandDefinition } from './types';

/** One definition per command type. Adding a command means adding a handler and a line here. */
const COMMANDS: { readonly [T in CommandType]: CommandDefinition<T> } = {
  SelectGameMaster: selectGameMaster,
  ChooseCharacter: chooseCharacter,
  SetSessionPaused: setSessionPaused,
  ChangeCampaignSettings: changeCampaignSettings,
  MoveCharacter: moveCharacter,
  StepCharacter: stepCharacter,
  Travel: travel,
  EnterRegion: enterRegion,
  LookAround: lookAround,
  DeclareIntent: declareIntent,
  CancelIntent: cancelIntent,
  AnswerClarification: answerClarification,
  RollCheck: rollCheck,
  Assist: assist,
  Participate: participate,
  CancelQueuedAction: cancelQueuedAction,
  SkipPresentation: skipPresentation,
  CancelAdjudication: cancelAdjudication,
  StartAdjudicationAttempt: startAdjudicationAttempt,
  RequestClarification: requestClarification,
  CommitCheck: commitCheck,
  ResolveWithoutRoll: resolveWithoutRoll,
  DeclineIntent: declineIntent,
  ResolveAdjudication: resolveAdjudication,
  RequestParticipation: requestParticipation,
  ResolveParticipation: resolveParticipation,
  DeliverNarration: deliverNarration,
  CompletePresentation: completePresentation,
  ExpireAdjudication: expireAdjudication,
  AutoRoll: autoRoll,
  ExpirePresentation: expirePresentation,
  HandleDisconnect: handleDisconnect,
  CorrectCharacterResource: correctCharacterResource,
  StartEncounter: startEncounter,
  CombatAttack: combatAttack,
  CombatDash: combatDash,
  CombatAction: combatAction,
  EndTurn: endTurn,
  RollCombat: rollCombat,
  BeginCasting: beginCasting,
  LongRest: longRest,
  Recover: recover,
  SurvivalAction: survivalAction,
  EquipItem: equipItem,
  RecoverAmmunition: recoverAmmunition,
  SetExhaustion: setExhaustion,
  FamiliarOrder: familiarOrder,
  FinishCasting: finishCasting,
  SetCombatCondition: setCombatCondition,
  EndEncounter: endEncounter,
  AutoRollCombat: autoRollCombat,
};

export function definitionFor(command: Command): CommandDefinition<typeof command.type> {
  return COMMANDS[command.type] as CommandDefinition<typeof command.type>;
}

export type { CommandDefinition, HandlerContext, HandlerOutcome, PendingEvent } from './types';
