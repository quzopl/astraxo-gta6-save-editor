# 界面预览

已有后端运行时，直接打开：

- 演示模式：`http://127.0.0.1:46606/?mock=1`
- 正常模式：`http://127.0.0.1:46606/`

也可以在浏览器打开本目录的 `index.html`，在文件地址末尾加上 `?mock=1`，离线预览。

演示默认显示修改存档页。页面顶部有场景下拉框和前后切换按钮，涵盖 185 个场景，包括所有文档中的 stage、hint、任务错误和 HTTP 409 错误，以及网段不一致、网段未知、程序未运行、退出完成和退出受阻，还有 GarlicSaves 密钥卡片的各个状态（没有密钥、等待确认代码、登录未完成、密钥就绪、no_key 错误），以及 0.3.2 引擎的新状态：传回时的 no_ipv6 提示、Save Swap 的 save_unreadable 错误、upload_changed 错误（“恢复原档”和“重新传回”两个按钮）、未开通账号在恢复原档之后的传回页（只能传回 PS5 自己的存档，免费），和打开 History 页的场景（用户版记录的“用掉 1 次”和“在编辑器外被改动”两种记录），以及 0.3.2 复查加的两个场景：账号没有可用次数时的 upload_changed（“恢复原档”是唯一的按钮，文案不提“重新传回”），和切换账号的任务在重启后没完成（恢复按钮“选择主机用户”（英文 Choose account）打开 Switch account，不再发一个不带账号的 /api/account），以及 0.3.3 GarlicSaves 等待的两个场景：GarlicSaves 的主机卡在取文件（GarlicSaves 很慢）和已另发一个备用任务。传回页的次数说明按引擎的规则写：传回的存档和这次下载时 PS5 发来的原文件完全相同才免费，其余一律用掉 1 次；可能用掉次数时，次数说明下方给一个“恢复原档”的次要按钮。电源提示出现时，面板固定在底部，仍可切换。按钮仅改变假数据；演示不会调用 fetch、轮询后端或发送 API 请求。阶段由场景面板手动推进，便于逐个验收。

0.4.0 目录页（见 notes\contract-0.4.0.md）：解锁面板的分页改为 载具（手机列表 + 车库副本）、武器（配件与涂装）、服装（按名称）、套装（游戏保存过的整套造型）、纹身（原来的“套装”分页，加的是 slotid_tattoo 纹身）和奖杯与挑战。列表在点分页、滚动到“解锁内容”或按“显示载具”“重试”时才读取（POST /api/catalog、/api/wardrobe_list），render() 从不读取。每张图片只由 picBox 画出，并且总带着它的来源标签（via GTA Wiki、via XenoKing、(c) GTABase.com）；点标签只发 POST /api/open_credit {kind, id}，由引擎打开来源页，页面里没有任何网址。试用项显示徽章，政策不允许时锁定（没有复选框）；工具里新增“关于与鸣谢”和店主版的“测试模式”（按 PS5 账号开启，aria-pressed 按钮）。新样式在 catalog.css（styles.css 不变）。演示新增 11 个场景：手机列表载具、手机列表已满、武器配件与涂装、保存的套装、按名称列出服装、列表读取失败、新内容尚未开放、测试模式已开启、工具 · 测试模式、工具 · 关于与鸣谢、传回成功后在 Scooter Bros 订车，以及 22 个新错误码各一个错误场景（save_phone_full、not_released、trial_not_allowed、no_credit_page、no_test_account 等）。

2026-12-10 车辆列表去重和 Car Studio 分组：Add a car 和 Swap 的列表里每款车（item.fam）只有一张卡片，带“9 versions”标签；点开后每个版本一行：名字、特别之处、颜色、照片（和普通车共用照片时写明）、是否已在存档里、自己的 Add / Swap 按钮。标签看 item.proof：ok 没有标签，trial 或没有值显示 Trial，crash 显示警告并要再确认一次。Car Studio 按 studio.mods[slot].group 分成车身、喷漆、车轮、性能、车牌、车身高度，每个槽位第一项是“As it is now”，不在 ok 里的部件显示 Trial。车牌框按引擎规则（8 位）即时检查；studio.plate.ok 为 false 时只写原因；Prepare 之前会提示已被别的车使用的车牌；Swap 可以保留旧车牌。演示场景：car_versions、car_studio、car_plate。

2026-12-05 存档医生（Save Doctor，试用）：菜单顶部自己的发光卡片“Save Doctor / Fix your save”和自己的页面（不和编辑页混在一起）。它读一个存档（POST /api/doctor），用一句话说出会卡住游戏的问题（太早拿到的剧情服装、带追踪器的车、工具加的奢华手表、存档太大），可以一个一个修或“全部修复”（POST /api/doctor_fix，和普通修改一样是 patch 任务，然后传回），修好后显示前后对比；“卡在某个任务？”按任务列出相关问题。演示场景：doctor、doctor_scan、doctor_healthy、doctor_fixed；错误 doctor_stale。

2026-12-05 社区存档（Community saves，试用）：Save Doctor 下面自己的发光卡片“Community saves / Share and get saves”和自己的页面。“获取”页：玩家分享的存档（POST /api/comm_list），卡片上有完成度圆环和 Save Doctor 检查标记，可搜索、按最新/最多获取/最多喜欢/我的排序；打开一个存档看照片和里面有什么，选一个槽位“Get this save”（POST /api/comm_get，patch 任务，然后照常上传）。“分享”页：从 Save Swap 列表选存档（POST /api/comm_card 给出卡片和 Save Doctor 检查，修复可选），标题、文字、标签、最多 4 张照片（页面缩小成 WebP，POST /api/comm_photo），POST /api/comm_share。打开一个存档是 Discord 式的帖子（thread）：大图、说明、拇指上/下（POST /api/comm_vote，再点一次取消），帖子里的评论（POST /api/comm_comments 读取，POST /api/comm_comment 发送，POST /api/comm_comment_del 删除自己的），分享者名字旁边有星形 OP 标记。管理员在帖子里有 Admin tools：设定拇指数（POST /api/comm_votes）、隐藏/重新放上、删除存档、删除任何评论。演示场景：community、community_item、community_share、community_admin。

2026-12-06 与好友分享（Share with Friends，试用）：社区存档卡片下面自己的极光渐变卡片和页面，三个大选项。“从我的 PS5 分享”：选这次 PS5 下载里的一个存档（POST /api/friend_send {slot}）；“上传 PS5 存档”：浏览这台电脑上的 PS5 存档文件夹、ZIP 或文件（Save Swap 的文件夹任务先取出并检查），再选一个（POST /api/friend_send {source}）；得到 XXXX-XXXX 私密代码（字母方块动画、复制、24 小时有效、可收回，POST /api/friend_delete）。“接收好友存档”：输入代码、选要替换的存档、按“Import to PS5”（POST /api/friend_get {code, slot}，任务：获取、检查、先备份自己的存档、用自己的账号换入），两个人之间有存档飞过的动画和步骤；完成后进入通常的上传页，顶部写明是谁的存档。使用社区存档的登录。演示场景：friends、friends_ps5、friends_code、friends_get、friends_receive。

2026-12-11 分享代码（Share codes，试用）：编辑页自己的一个分类（`app.js` CATS 的 `share`，在服装后面；车或服装可以改时才有），代码在 `share.js` 和 `share.css`，`app.js` 只给它一个入口（shareHost）。四个部分都在这一页上，没有分页：粘贴代码（POST /api/share_read {text}，读 Save Garage 的服装代码 SG1、SG2 和车辆代码 SGV1、SGV2，夹在聊天文字里也能读；按 Paste 才读剪贴板；一段文字里有好几个代码时读第一个能读的，并写明另外还有几个）、我的车（POST /api/share_car_code）、我的服装（POST /api/share_outfit_code，也包括角色现在穿的那身）、现成造型（/api/share_picks，图片走 /pic/share/<stem>.webp）。载具页下面原来放卡片的地方留一行，按钮打开这个分类（服装页不再有；服装代码在 Outfits 里，那里有“Paste a code”）。自己的车（载具列表和车库页的卡片）有 Share 按钮：不打开这个分类，就在原地弹出一个小窗口（2026-12-12，`share.js` 的 dialog，`app.js` 画在页面外的 `#shc-root` 里，重画页面时窗口还在），写着车名，用这个分类自己的 Copy code 生成代码并复制；窗口里有 Copy code（再复制一次）、这个分类会给的 Copy short code 和 Copy parts；Close、Esc 或点窗口外面关掉，键盘回到原来的 Share 按钮。服装位置的 Share 在 Outfits 的 My wardrobe 里（`outfits.js`）：代码在服装卡片里生成并复制，旧的代码和不是谁都能加的代码也在卡片和提示里写明（`outfitsHost` 的 `waits`，和这个分类同一条规则）。代码按没有这一页修改的存档生成：车或服装有还没进存档的修改时，它那一行和复制后的提示都写明这是旧的代码（shcOldCode、shcCopiedOld）；修改已经准备好、而页面重新打开后不再知道改了哪些时，写 shcMakeNow。不是谁都能加的代码也在那一行和提示里写明：有些存档会拒绝的服装（引擎的 mayRefuse）、Save Garage 或这个编辑器自己不收的车（saveGarage、pickWhy）。它自己不写存档：车作为手机列表的 pick `<id>|x=<parts>` 进购物篮（Car Studio 和 Review 写“Shared build (N parts)”，任何车都算试用）；服装先过服装编辑器自己的检查（/api/outfit_editor_check），再进它的购物篮，存档里没有的服装名字改用游戏通用的“Outfit”（和 Save Garage 的 fit 一样）并在提示里说明。卡片写明不带过去的东西：车下面的行、车牌、名字。没有在 PS5 上试过。复查后（2026-12-11）：Save Garage 自己的导入拒收的车代码（share_read 的 saveGarage.refused，例如有别的车型零件的 N.O.O.S.E Comet）照样能加，卡片在按钮上方写明；特别版的车、暂时保留的车型、带追踪器的代码和全是车牌文字字的代码只读不加（pickWhy）。车单加载或服装检查还没回来时换了存档，或用户在服装编辑器里改了同一个位置，就什么都不写，提示再按一次（shcWait、shcOeMoved）。来自分享代码的自有服装（ownTrial，Blue Fur Mascot）只在自己的卡片上加（带说明），不进游戏的服装列表，也不被“全部服装”勾上。二次复查后：等着车单或服装检查的“添加”算一次（share.js 的 S.run）；换存档会结束它，清空文字或重新读取会结束粘贴代码的那次添加，之后回来的结果什么都不加、什么都不说，也不会放开更新的一次添加的按钮；服装检查回来时如果有任务在跑，就不加，提示等任务结束（shcCarWhy_blocked）。生成代码的结果回来时如果已经换了存档，就不显示也不复制。2026-12-12 复查后：生成的代码回来时，只为还在等它的地方复制：这辆车开着的小窗口，或者没有小窗口时这个分类自己。小窗口关掉以后才回来的代码（车的代码、Copy parts 的部件代码），以及别的车的小窗口开着时才回来的 Outfits 服装位置的代码，都不复制、不提示，留在它那一行或那张卡片上（`share.js` 的 wanted、`share-parts.js` 的 make、`outfits.js` 的 share）。造型册下面的照片说明写“our own PS5 screenshots”（是我们自己的截图，不是用户的）。

2026-12-11 车辆部件代码和分享文件（Car parts codes，试用）：分享代码的“粘贴代码”也读 Save Garage 的部件代码 SGP1、SGP2、SGP3，卡片在 `share-parts.js` 和 `share-parts.css`，`share.js` 只有几行调用它。卡片写明名称、原车型和部件数；“Put them on”先列自己的车（同车型在前），再列新车（POST /api/share_parts_fit {slot, code}），下面分开列出能装的部件和不能装的部件及原因。“Put on this car”把部件放进这辆车在 Car Studio 里的选择（`app.js` 的 setParts，保留已有的其他选择），所以可以在 Car Studio 里查看和修改，随 Prepare changes 一起提交；卡片本身不写存档。“Make a code”里每辆车旁边多一个 Copy parts（POST /api/share_parts_code {slot, key}）。“Open a file”读 .sgoutfit.json 和 .sgvehicle.json 文件（POST /api/share_file {text}，最大 1 MB），每套服装、每辆车各有自己的 Add。演示数据在 `mock.js` 末尾，检查是 `selftest.cjs` 的 sharePartsChecks。

第三轮调整：

- 首次打开默认英文，不读取浏览器语言。右上角下拉框支持 English、简体中文、繁體中文、日本語、한국어、Español、Português (Brasil)、Deutsch、Français、Русский。选择保存到 localStorage 的 `gta6-save-editor.language`，无效值回退英文；存储不可用时仍可在当前页面切换。
- 全部界面文案、错误、演示场景、免责声明和页面标题均本地化。存档 `subtitle` 保持游戏原文；真实后端的主机名、诊断详情和日志保持原文。语言下拉选项使用各语言自己的名称。金额固定采用 `en-US` 千分位。
- Quit 先确认再 POST `/api/quit`；成功（包括无 JSON 的 204 响应）显示退出完成并停止状态轮询。409 `busy` 显示传输中不能退出；失败不误报成功，可重试。演示中只模拟退出和 busy。
- 页脚从 `/api/state.version` 读取版本，未知时显示破折号。
- 连续 3 次轮询失败显示程序未运行、请重新打开的提示，替换等待动画和任务控件。GET 每次最多等待 5 秒；断线期间继续只读检查，服务恢复后页面恢复。
- 长文案允许换行；菜单、按钮、步骤条和网格可收缩；电源键文字移出固定 SVG 区域。电源提示内也可切换语言和退出。

第二轮调整：正文 16px、次要说明至少 14px、金额 22px（窄屏 20px），主内容占满原左右栏宽度，主机信息缩为一行。中英文标题和说明改为直接的操作文案。电源提示聚焦对话框容器，不再给标题显示焦点方框，保留按钮焦点描边与 Tab 循环。

`console.sameSubnet === false` 时，连接、下载和传回步骤显示网络警告，传回按钮和传回重试均禁用；提交入口也会拦截。下载和配对不受此字段限制。`true`、`null` 或字段缺失时不显示警告。页面会随状态轮询更新提示和按钮。

正常模式每次读取结束约 1 秒后再 GET `/api/state`，界面步骤来自返回状态。为避免打开页面就触发真实后端，网络检测与主机搜索改为点击触发；没有自动 POST。正常模式的操作按钮会调用真实 POST 接口，只有实际准备操作主机时才使用。

## 文件

- `index.html`：页面入口，仅引用本地静态资源。
- `styles.css`：响应式布局、配色和原创主机示意样式。
- `i18n.js`：中文、英文文案字典。
- `locales.js`：另外 8 种语言的完整字典，以及第三轮新增文案、语言列表。
- `ps5-paths.js`：各语言的 PS5 菜单路径和未确认按钮名的英文括注。
- `mock.js`：演示数据与完整场景集合。
- `completion.js`：Completion 分页（试用；来自 Save Garage by NotHGM，GPL-3.0），由 `app.js` 调用。
- `garage-page.js`、`garage-page.css`、`garage-page.locales.js`：载具页的 Garage、Upgrades、More garages 三个标签（2026-12-11，试用）：一排车库、每辆车一个发光画框、点开的车辆卡片（搬到别的车位就在卡片里选）。只负责显示；改动仍走 `app.js` 的车库规划、换车和升级。使用步骤参考 Save Garage by NotHGM 的 Garage 页，代码和外观自写；文案 10 种语言。
- `share-parts.js`：车辆部件代码（SGP1、SGP2、SGP3）和分享文件的卡片（试用；格式来自 Save Garage by NotHGM，GPL-3.0），由 `share.js` 和 `app.js` 调用。
- `car3d.js`、`car3d.locales.js`：Car Studio 的 3D 舞台（2026-12-13，试用；模型和 `sg3d/` 来自 Save Garage by NotHGM，GPL-3.0）。`app.js` 用 car3dHost 告诉它开着哪辆车、选了什么；它决定用哪些文件（plan、filesFor）、画车、转镜头。开关和 Outfit studio 的 3D 是同一个（`stage3d.js`）；关着时不发任何请求。店主版默认开，用户版先问。车身颜色只是预览，不能保存。单独看一辆车：`tools/car3d_preview.py`。
- `characters.js`：Characters 分类（试用，只有店主版；2026-12-11）。引擎发来外观（`state.characters`）时才由 `app.js` 加载；其他版本没有这个文件，也不会去要它。演示：`?mock=1&ch=1`。
- `app.js`：状态渲染、金额编辑、请求与演示隔离。
- `selftest.cjs`：不依赖第三方包的 Node 自检。

## 自检

在项目根目录执行：

```text
node ui/selftest.cjs
node --check ui/app.js
node --check ui/mock.js
node --check ui/i18n.js
node --check ui/locales.js
node --check ui/ps5-paths.js
```

自检使用内存中的 DOM 测试替身及拦截后的 fetch，不连接任何服务。检查 185 个场景 × 10 种语言的 HTML 标签结构、JS 解析、完整 key 集合、非空翻译、渲染文本、版本号、表单、场景切换、金额校验、传输保护、倒计时和正常模式加载时只发 GET。还检查网段保护、焦点循环、语言持久化、存储不可用、默认英文、退出取消/成功/busy/失败/重复点击，以及首次与运行中断线、恢复和退出后停止轮询。

中文残留检查排除原样保留的游戏标题和语言选项自称。非中日语言禁止界面文字中出现汉字；日语允许正常日文汉字，并检查是否误用了中文句子。此检查不替代母语审校。测试中的 POST 只进入内存函数，没有网络连接能力。

本轮未进行真机配对、下载、修改、上传、恢复或退出操作，未向真实后端发送请求；未完成浏览器截图、实际布局、各语言 PS5 系统和读屏软件验收。浏览器的新建页面、读取现有页面操作被工具审批机制拒绝（要求批准，而当前策略为 never），没有启动替代浏览器或服务进程。

电源倒计时是参考时间：API 不提供阶段开始时间，所以从当前页面首次观察到 `needPower` 起估算约 5 分钟；刷新后重新估算，最终超时以服务状态为准。

## PS5 术语来源及未确认项

2026-11-23 对照以下 PlayStation 官方区域支持页核对菜单词语。页面本身不加载这些网址或任何外部资源。

| 语言 | 数据传输 | 保存数据管理 |
|---|---|---|
| English | [官方说明](https://www.playstation.com/en-us/support/hardware/transfer-games-saved-data-ps4-ps5/) | [官方说明](https://www.playstation.com/en-us/support/hardware/ps5-manage-storage-space/) |
| 简体中文 | [官方说明](https://www.playstation.com/zh-hans-cn/support/hardware/transfer-games-saved-data-ps4-ps5/) | [官方说明](https://www.playstation.com/zh-hans-cn/support/hardware/ps5-manage-storage-space/) |
| 繁體中文 | [官方说明](https://www.playstation.com/zh-hant-tw/support/hardware/transfer-games-saved-data-ps4-ps5/) | [官方说明](https://www.playstation.com/zh-hant-tw/support/hardware/ps5-manage-storage-space/) |
| 日本語 | [官方说明](https://www.playstation.com/ja-jp/support/hardware/transfer-games-saved-data-ps4-ps5/) | [官方说明](https://www.playstation.com/ja-jp/support/hardware/ps5-manage-storage-space/) |
| 한국어 | [官方说明](https://www.playstation.com/ko-kr/support/hardware/transfer-games-saved-data-ps4-ps5/) | [官方说明](https://www.playstation.com/ko-kr/support/hardware/ps5-manage-storage-space/) |
| Español | [官方说明](https://www.playstation.com/es-es/support/hardware/transfer-games-saved-data-ps4-ps5/) | [官方说明](https://www.playstation.com/es-es/support/hardware/ps5-manage-storage-space/) |
| Português (Brasil) | [官方说明](https://www.playstation.com/pt-br/support/hardware/transfer-games-saved-data-ps4-ps5/) | [官方说明](https://www.playstation.com/pt-br/support/hardware/ps5-manage-storage-space/) |
| Deutsch | [官方说明](https://www.playstation.com/de-de/support/hardware/transfer-games-saved-data-ps4-ps5/) | [官方说明](https://www.playstation.com/de-de/support/hardware/ps5-manage-storage-space/) |
| Français | [官方说明](https://www.playstation.com/fr-fr/support/hardware/transfer-games-saved-data-ps4-ps5/) | [官方说明](https://www.playstation.com/fr-fr/support/hardware/ps5-manage-storage-space/) |
| Русский | [官方说明](https://www.playstation.com/ru-ru/support/hardware/transfer-games-saved-data-ps4-ps5/) | [官方说明](https://www.playstation.com/ru-ru/support/hardware/ps5-manage-storage-space/) |

未确认各语言最后一个 Start Transfer 按钮的系统原文，因此保留英文并加当地语言括注。删除路径沿用本轮要求的 Console Storage → Delete 层级；当前官方支持页已有合并的 Upload or Delete from Console Storage 入口，尚未真机确认本项目所用固件的层级。路径中的本地化菜单词取自对应官方说明，实际层级差异仍待负责人用 PS5 确认。
