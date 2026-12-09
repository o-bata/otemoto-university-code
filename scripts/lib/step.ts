export type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9";
export type Step = `${Digit}${Digit}`;

const DIGITS: readonly Digit[] = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];
const STEP_BY_TEXT = new Map<string, Step>(
  DIGITS.flatMap((tens) => DIGITS.map((ones): [string, Step] => [`${tens}${ones}`, `${tens}${ones}`])),
);

export function parseStep(text: string): Step | undefined {
  return STEP_BY_TEXT.get(text);
}

export function stepFromNumber(value: number): Step | undefined {
  if (!Number.isInteger(value)) return undefined;
  return STEP_BY_TEXT.get(String(value).padStart(2, "0"));
}

export function stepNumber(step: Step): number {
  return Number(step);
}

export function nextStep(step: Step): Step | undefined {
  return stepFromNumber(stepNumber(step) + 1);
}

export function previousStep(step: Step): Step | undefined {
  return stepFromNumber(stepNumber(step) - 1);
}

// 受講者は「3」のように 1 桁でも打つ
export function parseStepArgument(text: string): Step | undefined {
  if (!/^\d{1,2}$/.test(text)) return undefined;
  return parseStep(text.padStart(2, "0"));
}

export function isVersion(value: string): boolean {
  return /^v[1-9]\d*$/.test(value);
}
