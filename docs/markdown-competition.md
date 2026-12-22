# Markdown 历史赛果控件

Markdown 页面支持四种 YAML 代码块。角色通过全局 Character UUID 引用，头像、角色主页链接及作品来自当前角色档案。可以使用可选的 `name` 字段保留历史参赛名。

下列 UUID 为语法示例，应替换成真实 Character ID。在页面管理界面的 Markdown 预览中可以检查代码块和角色引用是否有效。

## match

适用于正赛一对一淘汰赛及排位赛。每场比赛的 `id` 在当前 Markdown 页面中唯一。必须明确录入两名不同角色及一名胜者，最终分数由 `score` 提供。淘汰赛败者使用 `eliminated`，排位赛败者可以使用 `loser`。

```match
id: sf-2
title: 半决赛第 2 场
loveVoteWeight: 2
participants:
  - character: 00000000-0000-4000-8000-000000000001
    normalVotes: 26
    loveVotes: 6
    score: 38
    outcome: winner
  - character: 00000000-0000-4000-8000-000000000002
    normalVotes: 36
    loveVotes: 1
    score: 38
    outcome: eliminated
note: 同分，按照当届规则确定晋级者。
```

`normalVotes`、`loveVotes`、`loveVoteWeight` 和 `note` 均可省略。所有历史比分和晋级判定以录入值为准。点击或悬浮比赛可查看已填写的比赛明细。

在一个代码块内通过 `matches` 数组定义多场比赛。桌面端按两列顺序展示，移动端采用单列布局。每场比赛仍有独立 ID，可以被同一页面的对阵图引用。

```match
matches:
  - id: final
    title: 萌王战
    participants:
      - character: 00000000-0000-4000-8000-000000000001
        score: 52
        outcome: winner
      - character: 00000000-0000-4000-8000-000000000002
        score: 41
        outcome: eliminated
  - id: placement-1
    title: 排位赛 A
    participants:
      - character: 00000000-0000-4000-8000-000000000003
        score: 30
        outcome: winner
      - character: 00000000-0000-4000-8000-000000000004
        score: 27
        outcome: loser
```

## bracket

根据同一 Markdown 页面中的 `match` ID 生成 Ro16 对阵图。代码块可以放在各场比赛前面。每轮按照数组顺序排列场次，相邻两场的胜者进入下一轮的对应比赛。季军赛为可选项，其参赛者应为两场半决赛的败者。

```bracket
title: 淘汰赛
rounds:
  round_of_16: [r16-1, r16-2, r16-3, r16-4, r16-5, r16-6, r16-7, r16-8]
  quarterfinal: [qf-1, qf-2, qf-3, qf-4]
  semifinal: [sf-1, sf-2]
  final: [final]
  third_place: [third]
```

完整对阵图需要定义对应的 15 场比赛，若包含季军赛则为 16 场。比赛引用的顺序决定对阵图的连线位置。

## match-table

适用于海选、预选、外卡赛及其他需要完整名单的投票结果。每个小组可使用独立的代码块。通过 `columns` 指定列及顺序，表格按照录入的参赛者顺序显示。

```match-table
title: A 组
columns: [rank, character, works, votes, outcome, note]
participants:
  - character: 00000000-0000-4000-8000-000000000001
    rank: 1–2
    votes: 37
    outcome: 晋级
  - character: 00000000-0000-4000-8000-000000000002
    rank: 1–2
    votes: 37
    outcome: 外卡晋级
    note: 同票后依照当届规则判定
```

| 列 | 含义 |
| --- | --- |
| `rank` | 名次，可填写整数或并列区间，例如 `1–2` |
| `character` | 角色，必选列 |
| `works` | 在角色名称下方以单行小字显示角色档案的作品 |
| `votes` | 票数 |
| `outcome` | 比赛结果，例如晋级、外卡晋级、淘汰 |
| `note` | 备注 |

显示 `rank` 或 `votes` 时，每行须给出相应数值。标题、历史参赛名和备注可选。表格支持固定表头和内部滚动。

## swiss-table

适用于瑞士轮排位结果，使用与 `match-table` 相同的表格样式。历史积分及排名直接使用录入值。

```swiss-table
title: 正赛排位表
columns: [rank, character, record, pts, sdo, sao]
participants:
  - character: 00000000-0000-4000-8000-000000000001
    rank: 1
    wins: 3
    losses: 0
    pts: 3
    sdo: 5.5
    sao: 8
  - character: 00000000-0000-4000-8000-000000000002
    rank: 2
    wins: 2
    losses: 1
    pts: 2
    sdo: 4
    sao: 7
```

额外可选列包括 `works`、`outcome` 和 `note`。`record` 显示 `wins` 和 `losses`，`pts`、`sdo`、`sao` 支持小数。缺少 SDO 或 SAO 数据时对应列显示空值标记。

## 页面维护

- 角色 ID 必须有效。同一个比赛或表格中角色不可重复，页面内 Match ID 不可重复。
- 预览会报告无效数据的代码块位置、重复 ID、缺少的比赛或角色引用，以及对阵关系问题。
- 表格与 Match 保留对旧的历史参赛名称字段的解析兼容。展示名称与头像由 Character 档案统一提供。
- 页面内角色资料按 ID 去重并分批读取。单页最多支持 1000 个不同角色。
