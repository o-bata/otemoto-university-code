import { tagName } from "./repo.ts";
import type { Action, Progress } from "./state-file.ts";
import type { Step } from "./step.ts";
import { LEVEL_LABEL, levelEndingAt, stepWithLevel } from "./story-list.ts";
import type { Levels } from "./story-list.ts";

export const ACTION_LABEL: Record<Action, string> = { start: "始める", restart: "始め直す", next: "次へ" };

// 「05(中級)を」と続けるときは括弧の後に空けず、級が分からず「05」だけのときは空ける
function stepThen(levels: Levels | null, step: Step, particle: string): string {
  const text = stepWithLevel(levels, step);
  return text === step ? `${text} ${particle}` : `${text}${particle}`;
}

export function currentStepLine(levels: Levels | null, progress: Progress): string {
  return `いまのステップ: ${progress.finished ? "なし(終えています)" : stepWithLevel(levels, progress.currentStep)}`;
}

// 「始める」と「始め直す」が正常に終えたときと、--recover でそれを仕上げたときの行
export function startResultLines(levels: Levels | null, after: Progress, shownStatePath: string): string[] {
  return [
    `${tagName(after.story, after.version, after.startStep)} を story/${after.story}/ に出しました。`,
    `状態ファイル: ${shownStatePath}`,
    currentStepLine(levels, after),
  ];
}

// 「次へ」が正常に終えたときと、--recover でそれを仕上げたときの行
export function nextResultLines(levels: Levels | null, before: Progress, after: Progress): string[] {
  if (before.finished) return [currentStepLine(levels, after)];
  const confirmed = before.currentStep;
  const tag = tagName(before.story, before.version, confirmed);
  const lines = [`${stepThen(levels, confirmed, "を")}確認済みにし、story/${before.story}/ を ${tag} に置き換えました。`];
  const completed = levelEndingAt(levels, confirmed);
  if (completed) lines.push(`ここまでで${LEVEL_LABEL[completed]}編は完了です。`);
  lines.push(
    after.finished ? `${before.story} を最後のステップまで終えました。` : `次のステップ: ${stepWithLevel(levels, after.currentStep)}`,
  );
  return lines;
}
