# UI 协调性诊断 — 机主点名项 + 实测证据（goal mty82jcc-0zf38k）

截图：/tmp/uiux-diag/{desktop,phone}-{1-boot,2-panel,3-context-sheet,4-chat}.png
几何：desktop panel 340px / workspace-panel 461px / context sheet 浮于 x=524 w=660
（面板右缘 405 → sheet 左缘 524，脱节 119px）；phone sheet 全屏但四周内缩
露出蓝色边框与背景。

## 机主点名项 → 实测定位

1. **"这个 1 是干嘛的"** — 抽屉/面板中 `Goals 1` 徽章（goals 插件的活跃
   goal 计数）：语义孤立，无标题说明它是什么、点它会发生什么。
2. **宽窄不一** — 桌面顶行三个 context chip：Local(88px) / `Proj…`(96px，
   值被截断) / Workspace(138px)——同一行三个 chip 三种宽度，Project 的值
   永远显示不全；project 卡片两列网格里 `fe-review-ds` 折行、
   `definitely-not-here` 断词。
3. **Change context 语义不清** — chip 文案是 `Local / Proj… / Workspace`
   （值主体），无任何说明这是"切换上下文"；点开后 sheet 顶部是 Search
   sessions，机器 tab 在第二行——信息层级与"切换上下文"的心智不符。
4. **悬浮与列表格格不入** — context sheet 浮层：桌面居中浮岛，与左面板
   （x=405 止）脱节 119px，顶部缝隙 167px；右侧另有悬浮竖条 + `x` 关闭钮
   （x≈1707）完全脱离面板边界。phone sheet 四周内缩露蓝框与背景。
5. **页面定位不清** — boot 后主区只有一个虚线框"Select a project and
   workspace to start a session."，无标题无导航说明；机主不知道当前在哪、
   这屏能干什么。
6. **margin 普遍过大（机主判定越改越差）** — 面板 padding、卡片 gap、sheet
   内边距多层叠加，核心内容（项目卡/会话行）被挤到小面积。

## ui/ux skill 判据摘录（ui-ux-pro-max，已加载）

- 优先级 5 Layout：mobile-first、无横向滚动、容器宽度一致性。
- 优先级 9 Navigation：可预测的返回、≤5 项主导航、deep link。
- 优先级 2 Touch：44×44 目标、8px 间距。
- 搜索结果：Container Width（限制阅读宽度）、Z-Index scale、Touch spacing。
