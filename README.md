# 马卡龙方块 iOS 工程

这是由原始网页游戏整理出的原生 iOS 工程。游戏页面、图片和音效均随应用本地打包；应用外壳使用 Swift 与 WKWebView，固定横屏显示。

## 云端生成 IPA（GitHub Actions）

工程附带一个手动触发的 macOS 构建流程。它只会在你手动运行工作流时构建；默认生成 Ad Hoc 签名 IPA，供已登记到描述文件的 iPhone 安装。

1. 本项目将放在公开 GitHub 仓库中，因此源代码、图片和音效都能被他人查看。工作流使用 GitHub 托管的 macOS 15 runner，只会在你手动启动时运行。
2. 在仓库 **Settings → Environments → 13126801998** 中设置 Environment variables `IOS_TEAM_ID`、`IOS_BUNDLE_ID`，并设置 Environment secrets `IOS_CERTIFICATE_P12_BASE64`、`IOS_CERTIFICATE_PASSWORD`、`IOS_PROVISIONING_PROFILE_BASE64`。每一项都要分别填写正确的名称和对应值；工作流会从这个环境读取这些配置。
3. 证书和 Ad Hoc provisioning profile 必须来自同一个 Apple Developer 团队；profile 必须包含该 iPhone 的 UDID，Bundle ID 必须与 `IOS_BUNDLE_ID` 一致。不要把证书、密码或 profile 提交到仓库或聊天中。
4. 在 **Actions → Build signed iOS IPA → Run workflow** 手动运行。成功后从运行页面下载 `MacaronBlocks-IPA` artifact，解压即可得到 IPA。

要准备这些签名材料，需要有 Apple Developer Program 团队，以及该 iPhone 已登记到团队。生成出来的 IPA 只允许安装到 provisioning profile 中列出的设备。

## Xcode 手动构建

1. 在 Mac 上用 Xcode 打开 `MacaronBlocks.xcodeproj`。
2. 在 **Signing & Capabilities** 里选择开发团队，并将 Bundle Identifier 改为团队下唯一的标识。
3. 连接 iPhone 后点击 Run；要导出签名 IPA，可选 **Product → Archive** 后按分发方式导出。

最低支持 iOS 15。

