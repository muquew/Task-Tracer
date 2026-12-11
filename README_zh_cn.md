<div align="center">

<img src="public/fav/task-tracer.svg" alt="Task Tracer" width="80" height="80">

# Task Tracer

**计划今天，数据不出设备。**

一个安静的本地优先计划工具，专注眼前的这一天：一行记录，安排上午与
晚上，再回看实际完成了什么。无账号、无服务器、无同步：任务存于
浏览器，离线可用。

[打开应用](https://todo.muquew.com/) · [English](README.md)

<img src="docs/assets/hero.webp" alt="Task Tracer 今天视图，浅色与深色" width="100%">

</div>

## 一天，从计划到留痕

<table>
<tr><td width="50%"><img src="docs/assets/library.webp" alt="任务库：搜索、筛选与保存视图"></td><td width="50%"><strong>几秒找到任何任务</strong><br><br>任务库搜索支持 <code>project:</code>、<code>tag:</code>、<code>due:</code>、<code>status:</code> 限定符。保存视图、批量操作、归档与月历让长列表保持安静。</td></tr>
<tr><td width="50%"><strong>记录不打断思路</strong><br><br>输入 <code>明天 10:00 开会 #工作 /实验室</code>，日期、标签与项目即时解析。命令面板让每个视图与动作都能键盘直达。</td><td width="50%"><img src="docs/assets/palette.webp" alt="命令面板"></td></tr>
<tr><td width="50%"><img src="docs/assets/focus.webp" alt="专注视图：一次只看一件事"></td><td width="50%"><strong>完成，然后看见轨迹</strong><br><br>专注屏一次只呈现一件事。重复保留锚点日，提醒封顶重复，今天简报把一天收尾。</td></tr>
</table>

## 界面

| 日历 | 编辑器 |
| --- | --- |
| <img src="docs/assets/calendar.webp" alt="日历月视图"> | <img src="docs/assets/editor.webp" alt="任务编辑器"> |

| 深色 | 移动端 |
| --- | --- |
| <img src="docs/assets/today-dark.webp" width="760" alt="今天视图，深色主题"> | <img src="docs/assets/mobile-today.webp" alt="今天视图，移动端" width="240"> |

## 快速开始

打开 [todo.muquew.com](https://todo.muquew.com/)，可安装为 PWA，然后记录
第一条任务：`明天 10:00 开会 #工作 /实验室`。数据只存本机；随时可在
设置中导出 JSON 备份。

本地运行（Node.js 22+）：

```bash
git clone https://github.com/muquew/Task-Tracer.git
cd Task-Tracer && npm ci && npm run dev
```
