# Snowpack 项目目标与指标

原生滑雪出发清单 App（iOS / Android，Capacitor）的北极星指标和各子系统指标。所有数字由 `npm run metrics` 自动测量，输出一份 JSON 汇总。

测量命令：

```sh
npm ci
npx playwright install chromium
npm run metrics
```

CI 通过率一项需要已登录的 `gh`（读取 keeees/snowboard-checklist 的 feat/native-app 运行记录）。可用 `METRICS_RUNS` 调整重复次数（默认 10），用 `METRICS_CI_RUNS` 调整统计的最近完成任务数（默认 10）。

## 北极星指标

**完整打包成功率**：脚本化运行中，用户从打开 App 到把一份清单全部打包完成、并且重新加载后仍保持全部勾选的比例。

基线（2026-12-30）：**10 / 10 = 100%**，每份清单 22 件。目标：保持 100%。

## 指标表

| metric | how measured | command | baseline | target | date |
| --- | --- | --- | --- | --- | --- |
| 北极星：完整打包成功率 | Chromium 中重复 10 次：全新会话打开 App → 跳过首次引导 → 勾选清单中每一件 → 进度显示 100% → 重新加载后仍全部勾选 | `npm run metrics`（`scripts/metrics/north-star.mjs`） | 100%（10/10） | 100% | 2026-12-30 |
| 语音指令 → 勾选成功率 | 启动 mock 代理（`AI_PROVIDER=mock`，不需要 Key），对固定语料 `scripts/metrics/corpus/voice-commands.json` 的 12 条口语指令逐条在助手中输入、点「确认」，检查目标装备的勾选状态并在重新加载后复核；歧义或无法匹配的指令必须不改动清单 | `npm run metrics`（`scripts/metrics/voice.mjs`） | 100%（12/12） | ≥ 95% | 2026-12-30 |
| 清单完成时间 | 手机尺寸（390×844）Chromium 中重复 10 次自动逐件点击打包，从页面加载到进度 100% 的耗时，取中位数 | `npm run metrics`（`scripts/metrics/completion-time.mjs`） | 812 ms（中位数，10/10 完成；这是自动化点击耗时，不含真人操作时间） | 中位数 ≤ 2000 ms，且 10/10 完成 | 2026-12-30 |
| Android 模拟器 CI 通过率 | `gh run list` 取 feat/native-app 上 Native checks 工作流，统计最近 10 个已完成的 `android-emulator` 任务中结论为 success 的比例 | `npm run metrics`（`scripts/metrics/ci-pass-rate.mjs`） | 0%（0/4） | ≥ 90%，且最新提交的任务通过 | 2026-12-30 |
| iOS 模拟器 CI 通过率 | 同上，统计 `ios-simulator` 任务 | `npm run metrics`（`scripts/metrics/ci-pass-rate.mjs`） | 0%（0/6） | ≥ 90%，且最新提交的任务通过 | 2026-12-30 |
| 拍照识别命中率 | 固定 10 张带标签图片 `scripts/metrics/photo-set/`（`labels.json` 记录每张图对应的清单装备），经代理 `/v1/vision` 识别，返回结果包含目标装备即为命中 | `npm run metrics`（`scripts/metrics/photo.mjs`） | 0%（0/10）。mock 只按文件名匹配，不读取图片内容；文件名故意取为 photo-NN.png，所以这是按图片内容识别的真实基线 | ≥ 80%（接入并评估真实视觉模型后） | 2026-12-30 |

## 说明

- 语音与拍照都只用 mock，不使用也不创建 OpenAI Key。真实语音识别和真实视觉模型的质量尚未测量。
- 拍照识别目前可视为受 mock 限制：要提升这项指标，需要能读取图片内容的识别能力，并用同一套 10 张图片和标签重新测量。
- CI 通过率基线为 0%，因为 Android 模拟器和 iOS 模拟器任务是本次新增的，早期运行在 SDK 安装、日志收集或 UI 测试步骤失败。
