# Snowpack 项目目标与指标

原生滑雪出发清单 App（iOS / Android，Capacitor）的北极星指标和各子系统指标。所有数字由 `npm run metrics` 自动测量，输出一份 JSON 汇总。

测量命令：

```sh
npm ci
npx playwright install chromium
npm run metrics
```

CI 通过率一项需要已登录的 `gh`（读取 keeees/snowboard-checklist 的 feat/native-app 运行记录）。可用 `METRICS_RUNS` 调整重复次数（默认 10）。

`npm run metrics` 的标准输出只有一份 JSON；构建日志写到标准错误。仓库 `.npmrc` 设置了 `loglevel=silent`，因此 `npm run metrics` 不会把 npm 自己的脚本横幅打到标准输出。

CI 通过率的统计窗口：从引入当前版本 Android 模拟器和 iOS 模拟器任务的提交开始，统计该提交及其后代提交的运行。该提交是 feat/native-app 上首次引入工作流标记 `NATIVE_CI_METRICS_WINDOW: layout-defects-v2` 的提交；此时两个任务都包含底部 dock、顶部安全区、键盘下「保存」以及首次启动截图的检查。输出 JSON 的 `sinceSha` 给出具体提交。包含这些运行的每一次 attempt；结论为 cancelled（例如 macOS runner 未被分配）或 skipped 的任务不计入。更早的安装失败和修复过程中的运行不计入。可用 `METRICS_CI_SINCE` 改起点提交。

## 北极星指标

**完整打包成功率**：脚本化运行中，用户从打开 App 到把一份清单全部打包完成、并且重新加载后仍保持全部勾选的比例。

基线（2026-12-30）：**10 / 10 = 100%**，每份清单 22 件。目标：保持 100%。

## 指标表

| metric | how measured | command | baseline | target | date |
| --- | --- | --- | --- | --- | --- |
| 北极星：完整打包成功率 | Chromium 中重复 10 次：全新会话打开 App → 跳过首次引导 → 勾选清单中每一件 → 进度显示 100% → 重新加载后仍全部勾选 | `npm run metrics`（`scripts/metrics/north-star.mjs`） | 100%（10/10） | 100% | 2026-12-30 |
| 语音指令 → 勾选成功率 | 启动 mock 代理（`AI_PROVIDER=mock`，不需要 Key），对固定语料 `scripts/metrics/corpus/voice-commands.json` 的 12 条口语指令逐条在助手中输入、点「确认」，检查目标装备的勾选状态并在重新加载后复核；歧义或无法匹配的指令必须不改动清单 | `npm run metrics`（`scripts/metrics/voice.mjs`） | 100%（12/12） | ≥ 95% | 2026-12-30 |
| 清单完成时间 | 手机尺寸（390×844）Chromium 中重复 10 次自动逐件点击打包，从页面加载到进度 100% 的耗时，取中位数 | `npm run metrics`（`scripts/metrics/completion-time.mjs`） | 812 ms（中位数，10/10 完成；这是自动化点击耗时，不含真人操作时间） | 中位数 ≤ 2000 ms，且 10/10 完成 | 2026-12-30 |
| Android 模拟器 CI 通过率 | `gh run list` 取 feat/native-app 上 Native checks 工作流中 head 为引入当前版本任务的提交 或其后代的运行，统计其中已完成且未取消的 `android-emulator` 任务（含各次 attempt）结论为 success 的比例 | `npm run metrics`（`scripts/metrics/ci-pass-rate.mjs`） | 0%（0/4） | ≥ 90%，且最新提交的任务通过 | 2026-12-30 |
| iOS 模拟器 CI 通过率 | 同上，统计 `ios-simulator` 任务 | `npm run metrics`（`scripts/metrics/ci-pass-rate.mjs`） | 0%（0/6） | ≥ 85%，且最新提交的任务通过。目标由 90% 改为 85%，原因：Ke, 12-31 14:44 | 2026-12-31 |
| 布局缺陷数 `layout_defects` | 四项检查，每项仍存在记 1：清单行或分组在任一滚动位置被绘制到底部 dock 后面，或最后一个清单项不能完整显示在 dock 上方；模拟 59px 顶部安全区后滚动，内容进入状态栏区域；打开添加装备并在 visualViewport 上模拟 336px 键盘后，「保存」不在可见区域内或不可点击；最新的 iOS 首次启动截图为空白（内容区非主色像素少于 0.5%）。修复前结果保存在 `scripts/metrics/baselines/layout-defects-before.json` | `npm run metrics`（`scripts/metrics/layout-defects.mjs`） | 4（修复前 `e911543`，四项全部存在） | 0 | 2026-12-30 |
| 测试产生的外部网络请求 external_network_requests_from_tests | Playwright 请求事件统计本次指标运行的浏览器请求，加上本机最近一次 e2e 运行（scripts/run-e2e.mjs 保存）的结果；统计非 localhost 请求。由 Playwright 路由模拟返回或中止、不会访问外网的请求单独列为 mocked。Android 原生测试另通过 CDP 记录到 network-requests.json | npm run metrics（scripts/metrics/external-network.mjs） | 0（2026-12-30 首次测量；e2e 中 14 次天气请求由模拟路由处理） | 0 | 2026-12-30 |
| 拍照识别命中率 | 固定 10 张带标签图片 `scripts/metrics/photo-set/`（`labels.json` 记录每张图对应的清单装备），经代理 `/v1/vision` 识别，返回结果包含目标装备即为命中 | `npm run metrics`（`scripts/metrics/photo.mjs`） | 0%（0/10）。mock 只按文件名匹配，不读取图片内容；文件名故意取为 photo-NN.png，所以这是按图片内容识别的真实基线 | ≥ 80%（接入并评估真实视觉模型后） | 2026-12-30 |

## 说明

- 语音与拍照都只用 mock，不使用也不创建 OpenAI Key。真实语音识别和真实视觉模型的质量尚未测量。
- 拍照识别目前可视为受 mock 限制：要提升这项指标，需要能读取图片内容的识别能力，并用同一套 10 张图片和标签重新测量。
- CI 通过率最初按最近 10 个已完成任务统计，包含任务成型前的安装失败，基线为 Android 0%（0/4）、iOS 0%（0/6）。现在窗口从引入当前版本任务的提交开始，见上文。
- 布局缺陷的原生侧断言在 CI 中执行：Android 由 `scripts/ci/checklist-path.mjs` 通过 CDP 检查 dock、顶部安全区和键盘下的「保存」；iOS 由 `scripts/ci/ChecklistPathUITests.swift` 检查同样三项，并且直接点击「保存」而不是回车键；首次启动截图由 `scripts/ci/wait-first-paint.mjs` 等到真正首帧后再保存，60 秒内仍为空白则失败。
- 拍照识别保持 0% 基线，属于后续阶段。
- 本地测试浏览器统一由 scripts/browser-isolation.mjs 启动，禁用后台下载和代理相关的不必要联网，并在正常退出、错误、SIGINT、SIGTERM 时关闭浏览器进程组、删除临时配置目录。npm run check:browser 检查启动参数；每次浏览器关闭后检查是否残留进程或临时目录。

## 截图定位与强制终止后的清理

- 布局指标按仓库根目录定位首次启动截图：显式设置 LAYOUT_FIRST_LAUNCH 时使用该路径（相对路径以仓库根目录为准）。默认只查找属于当前 HEAD 的仓库内截图或 ski-ci-artifacts/<sha>/ 下的 CI 截图，不回退到旧提交的截图或仓库内的参考截图。找不到对应截图时报错并以非零状态退出，不把缺失截图计为布局缺陷。
- 启动浏览器的进程若被 SIGKILL，独立的 watchdog 进程会结束对应浏览器并删除临时配置目录。e2e 和 metrics 在开始及结束时也会清理所属进程已退出的临时目录，不影响仍在运行的其他测试。
- browser_cleanup_survivors 由 npm run metrics 自动测量上述 SIGKILL 清理和残留目录扫描，目标为 0。可单独运行 node scripts/metrics/browser-cleanup.mjs。
