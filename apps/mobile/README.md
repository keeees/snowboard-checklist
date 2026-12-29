# Snowpack 原生 App MVP

iOS / Android 共用现有 `docs/` 页面、清单模型与 JSON 备份格式，无登录。Capacitor core / CLI / iOS / Android 固定为 9.2.1，相机插件为 9.0.2。两个原生工程已用 `cap add` 生成；构建目录仍是根目录 `dist/`，不改动现有 Pages 工作流。

## 安装、Web 与测试

使用 **Node 24+**（[Capacitor 9 要求](https://capacitorjs.com/docs/updating/9-0)）。在仓库根目录执行，npm workspaces 会一次安装移动端依赖：

```sh
npm ci
npx playwright install chromium webkit firefox
npm run dev                 # Web 开发服务器
npm run build               # 原有类型检查 + Vite docs/ → dist/ + 离线资源
npm run mobile:build        # 调用相同 Web 构建
npm test                    # 包含本机解析、助手 UI 与代理 HTTP 测试
npm run build
npx playwright test         # 测试生产构建，macOS 两种浏览器、Linux 三种
npm run hooks               # 每个克隆启用一次，提交前执行完整检查
```

从底部 dock 的「助手」打开面板。可用 `SpeechRecognition` / `webkitSpeechRecognition` 时使用 `zh-CN` 语音转写；不支持或权限失败时直接输入文字。本 MVP 没有加入原生语音插件，未承诺 WKWebView / Android WebView 一定支持语音识别。浏览器语音服务可能需要联网，离线保证的是文字和已取得的转写的本机名称匹配。

指令解析先展示提议，点击「确认」才写入并立即更新清单。多义名称会列候选；勾选、取消勾选与新增装备都可用助手里的撤销按钮恢复。口述「撤销」会先要求确认。若此后修改了清单或切换了行程，旧提议 / 撤销不会覆盖新内容。可查询「还差哪些必带的？」。代理连接失败、无 Key 或断网时，文字指令回退本机匹配。

Web 保留文件输入的拍照与选图；原生端通过 [Camera 9](https://capacitorjs.com/docs/apis/camera) 调用 `takePhoto` / `chooseFromGallery`，缩图后送代理。图片识别需要联网及代理可用，结果须确认后批量勾选，也可撤销；没有离线视觉模型。未自动保存照片到相册。

## 本机代理与 mock

根目录 `.env.example` 是可提交模板，Key 留空。`.env` / `.env.*` 被忽略，`.env.example` 明确保留。`npm run proxy` 只给代理进程加载根目录 `.env`。

```sh
# 不需要 Key，不调用外部模型
AI_PROVIDER=mock npm run proxy

# 另一个终端检查
curl http://127.0.0.1:8787/health

# 使用真实模型：先停止 mock 进程
cp .env.example .env
# 在本机编辑 .env 的 OPENAI_API_KEY，不要提交此文件
npm run proxy
```

默认 provider 为 OpenAI，通过 `/chat/completions` 调工具 / 返回图片 JSON；可设置 `AI_PROVIDER`、`OPENAI_MODEL`、`OPENAI_VISION_MODEL`、`OPENAI_BASE_URL`、`PROXY_PORT`。服务**固定绑定 `127.0.0.1`**，不提供公开监听开关。`OPENAI_API_KEY` 只从代理进程环境读取，不放入请求体、健康检查、前端配置或原生包。未配置时健康检查返回 `configured: false`，AI 请求明确返回 HTTP 503 / `OPENAI_API_KEY 未配置`，客户端回退本机名称匹配。代理限制请求 8 MiB，并过滤非当前清单的装备 ID。

默认 CORS 允许 localhost / 127.0.0.1 的 HTTP(S) Origin、`capacitor://localhost` 和现有 Pages 站点 `https://keeees.github.io`。如使用其他受信任的前端，可在代理的 `PROXY_ALLOWED_ORIGINS` 列出逗号分隔的精确 Origin（设置后替换默认列表）。任意外站 Origin 返回 403；浏览器如要求本地网络访问权限，需要在浏览器里允许。不要把该代理作为公网服务。

**mock 的边界**：文字调用复用本机解析器；图片只按文件名（如 `头盔_雪镜.jpg`）或测试传入的 `mockDetections` 匹配名称，不读取图片内容。原生拍摄的默认文件名是 `gear.jpg`，mock 通常不会识别到装备。单元测试的 OpenAI fetch、原生相机返回值以及 e2e 的视觉响应均为模拟，不代表真实设备或模型验证。

## 生成、同步和运行原生工程

工程已经存在，常规开发只需构建后同步：

```sh
# 根目录
npm run mobile:build
CAP_TELEMETRY_DISABLED=1 npm run mobile:sync
npm run check --workspace apps/mobile

# 打开 IDE（本机需先具备相应环境）
cd apps/mobile
npx cap open ios
npx cap open android
```

仅在没有对应原生目录的新工程中使用生成命令；不要对已有工程重新生成并覆盖手工配置：

```sh
cd apps/mobile
CAP_TELEMETRY_DISABLED=1 npx cap add ios
CAP_TELEMETRY_DISABLED=1 npx cap add android
CAP_TELEMETRY_DISABLED=1 npx cap sync
```

iOS 使用 Swift Package Manager，打开 `ios/App/App.xcodeproj`。Camera 已自动加入双端插件依赖，iOS `Info.plist` 包含相机、照片和语音用途说明。Android 使用生成的 Gradle wrapper；支持 iOS 16+、Android API 26+，当前生成模板的 compile / target SDK 为 37，Java 源码目标为 21。

```sh
cd apps/mobile/android
./gradlew assembleDebug --no-daemon
```

`cap sync` 不等于原生编译。脚本 `apps/mobile/scripts/check.mjs` 对比 iOS / Android 拷贝资源与 `dist/` 的每个文件，并检查相机注册和本机联网配置。修改 Web 后务必重新 build + sync；打包资源不提交，原生源码和 Gradle wrapper 提交。

## 代理地址与明文访问

打开「助手设置 → 本地代理地址」，填写完整 HTTP / HTTPS URL，保存后仅存于此设备 localStorage。默认 `http://127.0.0.1:8787`。设置里没有 Key 输入框；代理进程单独运行，App 不会启动或打包 Node 服务。

- Web / iOS Simulator：开发机上的代理使用默认地址；iOS Simulator 到宿主 loopback 的实际可达性仍需在具备 Xcode 后验证。
- Android 模拟器或 USB 真机：让已有 Android platform-tools 提供的 adb 做反向端口映射 `adb reverse tcp:8787 tcp:8787`，App 继续使用默认地址。这不会把代理暴露到局域网，也不需要把代理绑定到 `0.0.0.0`。必须先运行开发机代理；拔线 / 重启后可能要重建映射。
- iOS 真机：`127.0.0.1` 指手机本身，无法直接到开发机。可在开发机用已有 SSH 服务建立加密隧道，例如有现成 SSH 客户端 / 隧道工具时，把手机本地端口转发到开发机 `127.0.0.1:8787`；也可使用自己管理的 HTTPS 隧道，再把 URL 填入设置。此仓库不建立隧道或开放代理监听。未建立通道时，文字使用本机匹配，视觉不可用。

iOS 的 ATS 使用 `NSAllowsLocalNetworking` 与 localhost HTTP 例外，未全局关闭 ATS；参见 [Apple 文档](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking)。Android 的 `network_security_config.xml` 仅对 localhost / 127.0.0.1 允许明文，其他 HTTP 默认禁止；同时 Capacitor 的 `android.allowMixedContent` 允许内置 HTTPS WebView 请求该 loopback HTTP 服务，仍受 network security config 限制。没有为 `10.0.2.2` 或任意局域网 IP 开放明文例外，需要访问开发机时优先使用 adb reverse。参见 [Android 配置文档](https://developer.android.com/privacy-and-security/security-config)。这些配置已静态检查，尚未在真机验证。

## 存储与 Web 备份

保持 `snowboard-checklist:v1` localStorage 数据结构及原有导入逻辑。iOS 使用 `capacitor://localhost`，Android 使用 `https://localhost` 的稳定 origin，不设置 `server.url`。原生资源已在包内，不注册 Web 的 Service Worker，避免包更新后旧缓存遮住新资源。Web 的 Pages / 离线缓存逻辑保持原样。

在原生端从「备份 → 追加行程」选择 Web 导出的 JSON，保留本机数据；「导入备份」会在现有确认后替换本机清单。支持的版本和校验与 Web 完全共用，未引入另一个移动格式。浏览器与 App 的存储不会自动同步，卸载 App / 清除应用数据会丢失本机清单。Web JSON 导入与重载有现有单元 / e2e 覆盖；原生文件选择器和 WebView 持久化仍需设备验证。

## CI、已验证内容与阻塞

新 `native-check.yml` 仅安装 npm 依赖、语法 / 类型检查、单元测试、Web 构建、双端 cap sync 与资源检查。macOS 额外验证同步；Ubuntu 仅在**已有** API 37 和 build-tools 37.0.0 时尝试 Android debug 编译，否则明确跳过，不安装 Android SDK。没有新增发布、部署、Release 或 Pages 步骤；原 `check.yml` 未修改。

本轮在此工作目录验证（2026-12-29）：

- 本机默认 Node 22.23.0；用临时 npm `node@24`（24.24.0）运行 Capacitor CLI。最初 `cap add` 完成后，CLI 遥测尝试写 `~/Library/Preferences/capacitor` 被沙盒拒绝；设置 `CAP_TELEMETRY_DISABLED=1` 后同步成功。
- iOS / Android `cap add` 均生成工程；`cap sync` 成功，含 Camera 9.0.2 插件。
- `npm test` 95 项通过（原有 60 项加助手 / 代理 / UI 回归），`npm run build` 通过；同步后 `npm run check --workspace apps/mobile` 通过。新增 UI 测试使用 jsdom / mock 原生插件。
- 最终本地提交的 pre-commit 完整执行 `npm run check`：95 项单元测试和 58 项 Chromium / mobile-webkit e2e 全部通过，未使用 `--no-verify`。
- `AI_PROVIDER=mock npm run proxy` 实际进程在 127.0.0.1:8787 启动；`/health`、`/v1/interpret`、`/v1/vision` 手动 HTTP 冒烟均返回 200，后两者均返回头盔 / 雪镜对应的两个清单 ID。
- e2e 在原生 macOS 沙盒中最初因 MachPort 权限无法启动；获准的本地提交正常运行 pre-commit 后，可执行 Chromium / mobile-webkit 真实浏览器测试。当前 macOS 共 58 项，Linux 含 Firefox 为 87 项。Playwright 会在 8788 端口启动真实的本机 mock 代理，含浏览器跨域集成用例。保留原有用例与断言；路由 mock 补齐 CORS 响应头，仅对需要拦截请求的用例禁用 Service Worker，避免 WebKit 由缓存接管请求而绕过路由模拟；离线用例继续验证真实 Service Worker。测试 PNG 也换成 CRC / 压缩数据有效的图片。天气「仅按天数」、助手窄屏 / 键盘 / axe 扫描及 trips 标题流程均在浏览器执行，未复现先前的 trips 偶发标题错误。另有 jsdom 覆盖助手初始化后的新建、模板、复制及重载标题；单次通过不能确定历史偶发错误的原因。
- 未提供真实 OpenAI Key，因此真实模型的文字 / 视觉质量未验证。
- 仅有 `/Library/Developer/CommandLineTools`，没有完整 Xcode。`xcodebuild -version` 报 `requires Xcode ... is a command line tools instance`。未安装 Xcode；iOS 编译、模拟器和签名未执行。Apple Developer 团队 / 签名 / 分发也未配置，工程生成与同步不需要这些。
- 未设置 `ANDROID_HOME` / `ANDROID_SDK_ROOT`，常用路径 `~/Library/Android/sdk` / `/opt/android-sdk` 不存在；未安装 SDK。唯一检测到的 Java 是 x86_64 Oracle 13.0.1，执行 `java -version` / `./gradlew assembleDebug` 报 `Bad CPU type in executable`。Android 编译需可运行的 JDK 21 和对应 SDK；本轮无 APK。
- npm audit 另发现现有 Vite / Vitest / parse5 开发依赖共 4 项报告（1 critical、1 high、2 moderate）。未做与本次 MVP 无关的依赖升级；不要将开发服务器暴露公网。

尚需在具备原生工具链的机器验证相机、JSON 导入、localStorage 重启持久化、代理连通和原生编译。Linux / Firefox 与新增 CI 工作流尚未在本机运行。本轮没有推送、PR 或分发操作。
