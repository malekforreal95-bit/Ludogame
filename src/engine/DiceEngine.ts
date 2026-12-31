export const MAX_CONSECUTIVE_SIXES = 3;

export interface RollEvaluation {
  value: number;
  isSix: boolean;
  nextConsecutiveSixes: number;
  triggeredTripleSixLoss: boolean;
}

/**
 * Cryptographically uniform integer in [1..6] in both browser and Node.js.
 */
export function rollFairDie(): number {
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    const buf = new Uint32Array(1);
    const limit = Math.floor(0xffffffff / 6) * 6;
    let val = 0;
    do {
      globalThis.crypto.getRandomValues(buf);
      val = buf[0];
    } while (val >= limit);
    return (val % 6) + 1;
  }
  return Math.floor(Math.random() * 6) + 1;
}

/**
 * Evaluates a die value strictly against the 6 and 666 rules:
 * - Rolling 1..5 resets consecutiveSixes to 0.
 * - Rolling 6 increments consecutiveSixes.
 * - Reaching 3 consecutive sixes (6 -> 6 -> 6) immediately flags turn loss.
 */
export function evaluateRoll(value: number, currentConsecutiveSixes: number): RollEvaluation {
  if (!Number.isInteger(value) || value < 1 || value > 6) {
    throw new Error(`Invalid dice value: ${value}. Expected integer 1..6.`);
  }
  if (value === 6) {
    const next = currentConsecutiveSixes + 1;
    const triggeredTripleSixLoss = next >= MAX_CONSECUTIVE_SIXES;
    return {
      value,
      isSix: true,
      nextConsecutiveSixes: triggeredTripleSixLoss ? 0 : next,
      triggeredTripleSixLoss,
    };
  }
  return {
    value,
    isSix: false,
    nextConsecutiveSixes: 0,
    triggeredTripleSixLoss: false,
  };
}
