# ADR-D79：界面整体换装 LiquidGlass，Tailwind 升级到 v4（推翻 D62）

- 日期：2026-12-14
- 状态：已采纳
- 背景（遇到了什么问题）：
  产品侧要求用 LiquidGlass（liquidglass.onemorethink.dev）重做整个 Web 界面，同时不丢功能。
  该组件库的安装前提是 React 19 + Tailwind CSS v4 + `@/` 别名，而本仓停在 Tailwind v3；
  ADR-D62 曾以「v4 的 `@layer` 无法降级、会打乱钉钉 Android 老内核的层叠」为由否决升级。
- 考虑过的方案：
  - 方案 A：升 Tailwind v4 + 原样引入 liquid-glass（采纳）。
  - 方案 B：留在 v3，自己为重组件补 v4 工具类垫片（否：组件库文档只支持 v4，垫片随上游更新即碎）。
  - 方案 C：只把玻璃用在登录页等局部（否：不满足「整个界面」）。
- 决策：
  升级 Tailwind v4（CSS-first 配置：`@theme` / `@custom-variant` / `@source` / `@plugin`，
  删除 `tailwind.config.js`），`apps/web/src/components/liquid-glass/` 按上游源码原样复制，
  界面改为「极光底 → 磨砂面板 → 玻璃控件」三层材质。
- 为什么选这个：
  这是组件库文档给出的唯一受支持路径；LiquidGlass 的观感取决于其引擎与着色器常量，
  自行移植或简化会失去它存在的意义（见 `/ui` 技能「安装用原文，不自己实现」）。
- 为什么不选其他：
  见方案 B / C。
- 后果（重新实测 D62 的前提）：
  D62 的核心论据是「`@layer` 无法被 lightningcss 降级」。本轮在**本仓真实构建**下复测：
  `vite.config.ts` 已锁 `cssTarget: 'chrome79'`，产物 CSS（`apps/server/dist/client/assets/*.css`）
  中 `@layer` 规则块已被展开，只剩一条无内容的 `@layer components;` 声明；
  规则按 theme → base → components → utilities 的源码顺序落盘，层叠优先级与 v3 等价。
  D62 的结论在「最小样本 + 未套用本仓 cssTarget」的测试条件下成立，在本仓配置下不成立。
- 残留降级（明确记录，不掩盖）：
  产物中仍有约 224 处 `color-mix()`——它是 v4 表达 `/透明度` 修饰符的方式。
  Chrome < 111（钉钉老内核）会丢弃这些声明：半透明面板、`border-*/50`、`text-*/70`
  这类弱化层退回透明或基础色，**布局、字体层级与交互不受影响**；
  核心色（`bg-primary`、`text-foreground`）都是 `hsl(var(...))`，不依赖 `color-mix()`。
- 何时重新审视：
  钉钉内置内核升级到 Chrome 111+，或放弃该入口时，可删掉本 ADR 的「残留降级」段；
  若届时仍需支持老内核，再评估为 `color-mix()` 生成静态回退。
