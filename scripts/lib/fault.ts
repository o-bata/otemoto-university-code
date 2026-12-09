// 途中で失敗したときと止まったときの動きを、OS によらず同じテストで確かめるための中断点。
// OTEMOTO_PROGRESS_FAULT が無いときは何もしない。
export type FaultStage =
  | "after-new-written"
  | "after-old-moved"
  | "after-new-moved"
  | "after-state-temp-written"
  | "after-state-renamed"
  | "rollback-rename"
  | "after-kept";

export const FAULT_ENV = "OTEMOTO_PROGRESS_FAULT";
export const FAULT_EXIT_CODE = 99;

export function fault(stage: FaultStage): void {
  const spec = process.env[FAULT_ENV];
  if (!spec) return;
  for (const item of spec.split(",")) {
    const [mode, target] = item.trim().split(":");
    if (target !== stage) continue;
    if (mode === "exit") process.exit(FAULT_EXIT_CODE);
    if (mode === "fail") throw new Error(`試験用の中断点で失敗させた(${stage})`);
  }
}
