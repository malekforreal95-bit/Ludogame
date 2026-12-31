import { CLOCKWISE_TURN_ORDER, TWO_PLAYER_TURN_ORDER } from './BoardGeometry.ts';
import { PlayerColor, PlayerCount } from './types.ts';

export function buildTurnOrder(playerCount: PlayerCount): PlayerColor[] {
  return playerCount === 2 ? [...TWO_PLAYER_TURN_ORDER] : [...CLOCKWISE_TURN_ORDER];
}

export function getNextTurnIndex(currentTurnIndex: number, turnOrder: PlayerColor[]): number {
  if (turnOrder.length === 0) return 0;
  return (currentTurnIndex + 1) % turnOrder.length;
}

export function getNextTurnColor(currentTurnIndex: number, turnOrder: PlayerColor[]): PlayerColor {
  return turnOrder[getNextTurnIndex(currentTurnIndex, turnOrder)];
}
