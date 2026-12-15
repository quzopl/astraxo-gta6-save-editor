# 本地服务接口

服务地址 `http://127.0.0.1:46606`（`engine/app.py`）。UI 是 `ui/` 下的静态文件，由同一个服务托管，所以请求都用相对路径。
只接受来自本机页面的请求；POST 一律 `Content-Type: application/json`。

UI 的工作方式：**每秒轮询一次 `GET /api/state`，按返回内容渲染**；用户点按钮时发一个 POST。所有耗时操作都是后台任务，POST 立刻返回，进度看 `state.job`。

## GET /api/state

```jsonc
{
  "console": {"host": "192.168.1.20", "name": "PS5-123", "hostId": "AABBCCDDEEFF", "firmware": "14230000",
              "sameSubnet": true} | null,   // false = 电脑和主机不在同一网段：下载能通，但传回时主机搜不到电脑
  "paired": true,                // 这台主机是否已配对
  "network": {"ok": true, "proxy": true} | null,   // 调过 /api/network 才有
  "hasSession": true,            // 已经下载过存档
  "user": {"id": "1a2b3c4d", "name": "..."} | null,
  "title": "PPSA01547",
  "readyToUpload": false,        // 传输库里有待传回的修改
  "slots": [                     // 剧情存档槽，下载后才有
    {
      "file": "sdimg_SAVEDATASARC0001",
      "subtitle": "偷欢快感",     // 存档在主机上显示的标题（任务名）
      "revision": "…",           // 越大越新，可用来标“最新”
      "items": [                 // 这个存档里的每一笔钱
        {"inv": 0, "idx": 384, "kind": "bank",    "value": 85000,  "max": 1985000},
        {"inv": 0, "idx": 387, "kind": "savings", "value": 100000, "max": 2000000},
        {"inv": 0, "idx": 303, "kind": "cash",    "value": 20000,  "max": 20000}
      ],
      "ledger": {"amount": -30000, "balance": 5000} | null,
      "modified": false,
      "changes": [{"kind": "bank", "from": 5000, "to": 8000000}]
    }
  ],
  "version": "0.1.0",            // 程序版本，页脚显示
  "xbox": {"available": true, "dataFound": true, "gameFound": true, "on": false, "user": null, "slots": 0,
           "written": false, "canRestore": false, "savesFound": true, "ready": true, "dataFrom": "vodka", "gameFrom": "vodka",
           "gameOk": true, "dataGone": false, "gameGone": false, "lastError": null},   // 试用：这台电脑上的 Xbox（VODKA 模拟器）存档，见「Xbox（VODKA 模拟器）存档」
  "xboxOnly": true,              // 2026-12-14：只有 Xbox 的版本（默认；GSE_PS5=1 时 false），见「Xbox 版」
  "job": {
    "id": 3, "kind": "download",          // pair | download | patch | restore | upload | xbox_open | xbox_write | xbox_restore
    "status": "running",                  // idle | running | done | error
    "stage": "need_power",                // 见下表
    "needPower": true,                    // true 时提示用户去按主机电源键
    "progress": {"files": 2, "total": 5} | null,
    "hint": "console_has_save" | "garlic_wait" | "no_ipv6" | null,
    "waitUntil": 1795400060 | null,       // hint 为 garlic_wait 时：程序等到这个时间（秒）再自己继续
    "garlicJob": {"op": "decrypt", "since": 1795400000.1, "step": "fetch", "n": null, "of": null,
                  "stepSince": 1795400039.2, "backup": null} | null,   // 0.3.3：GarlicSaves 正在为本任务解密或加密时才有，见「job.garlicJob」
    "error": {"code": "no_gta_save", "detail": "..."} | null,
    "log": [{"t": 1795400000.1, "m": "..."}]     // 最近 40 行，给“查看详情”用
  }
}
```

`items[].kind`：`bank` 活期（账户合计）、`savings` 家庭储蓄（账户合计）、`cash` 现金、`other` 未识别的钱类项目（默认不建议改）。
`max` 是这一项能写到的最大值。`bank` 和 `savings` 超过当前限额时，程序会在账户下面补钱箱（见 README「限额是怎么回事」）。新值大于 `max` 时按 `max` 写。
存档槽除了手动存档 `sdimg_SAVEDATASARC…`，还有自动存档 `sdimg_sce_sdmemory`，格式相同。
`cash` 可能有两笔，`inv` 不同代表两个主角（`inv` 0 和 1），游戏内谁是谁目前没有对应表，界面写「角色 1 / 角色 2」。
余额为 0 的项目在存档里不存在，不会出现在列表里。

## POST 接口

| 路径 | 请求体 | 作用 |
|---|---|---|
| `/api/network` | 无 | 测 GarlicSaves 是否连得上，返回 `{ok, proxy}` |
| `/api/discover` | 无 | 搜局域网里的 PS5，返回 `{consoles:[{host,name,hostId,firmware}]}`，约 3 秒 |
| `/api/console` | `{"host":"192.168.x.x"}` | 选定主机（也可手输 IP），返回最新 state |
| `/api/pair` | 无 | 启动配对任务（只需做一次） |
| `/api/download` | 无 | 启动下载任务：下载 GTA6 存档 → 备份 → 解密 → 读出金额 |
| `/api/patch` | `{"slot":"sdimg_SAVEDATASARC0001","changes":[{"inv":0,"idx":329,"value":5000,"newValue":85000}]}` | 改金额 → 加密 → 放入传输库。`value` 必须是 state 里的旧值 |
| `/api/restore` | 无 | 把原档放回传输库（之后再 upload 就是恢复）。0.3.2 复查起按内容放回：先放回标成已修改的槽位，再把传输库里和 orig\ 副本不一样的其他存档文件也放回（在编辑器外被改过的，或某次修改导入到一半失败、槽位没标成已修改的），每放回一个，“查看详情”里记一行 Restore original: 文件名 was not the downloaded file; put back。之后上传 PS5 自己的文件就免费。没有 orig\ 副本、或传输库里没有的文件不动 |
| `/api/upload` | 无 | 启动上传任务，等主机来取 |
| `/api/xbox_open` | 无 | 试用：读取这台电脑上 VODKA 模拟器的剧情存档，开一个 Xbox 会话（任务 kind `xbox_open`），见「Xbox（VODKA 模拟器）存档」 |
| `/api/xbox_write` | 无 | 试用：Xbox 会话里的“上传”：把准备好的存档写回 VODKA（任务 kind `xbox_write`）。没有准备好的修改时 409 `nothing_to_upload` |
| `/api/xbox_paths` | `{"pick":"saves"}`、`{"saves":"…","game":"…"}`、`{"forget":"saves"}`、`{}` 或 `{"look":true}` | 2026-12-14：用户自己选的存档文件夹和游戏（检查后存下，都在时马上读取），「重新查找」，或只要文件夹的短名字。见「Xbox（VODKA 模拟器）存档」 |
| `/api/cancel` | 无 | 中止当前任务 |
| `/api/quit` | 无 | 退出程序（界面上的「退出」按钮用）。传输进行中会返回 409 `busy` |
| `/api/wardrobe_list` | `{"slot":"sdimg_SAVEDATASARC0001","inv":0}` | 一个角色的全部衣服，见下面「0.4.0」 |
| `/api/catalog` | `{"slot":"sdimg_SAVEDATASARC0001","kind":"vehicles","inv":0}` | 0.4.0：这个存档的车辆、武器（每个角色一份）或整套服装列表，见「0.4.0」 |
| `/api/open_credit` | `{"kind":"v","id":"akane"}` | 0.4.0：在用户自己的浏览器里打开这张图片的出处页面，返回 `{"ok":true}`（从不返回网址） |
| `/api/open_discord` | `{}` | 工具 → Join Discord：在用户自己的浏览器里打开固定的 Astra XO Discord 邀请（discord.gg/vmpcVMerAN，和加载器同一个），返回 `{"ok":true}`；请求体不看 |
| `/api/test_mode` | `{"on":true}` | 0.4.0，只在店主版：为这次会话的 PS5 用户打开或关上测试模式，返回最新 state。用户版没有这个接口（404） |

失败返回 HTTP 409 `{"error":"<code>","detail":"…"}`，常见：`busy`（有任务在跑）、`no_console`、`no_session`、`nothing_to_upload`、`no_key`（0.3.2：这台电脑还没有自己的 GarlicSaves 密钥。切换账号 POST /api/account 这样拒绝，不管那个账号要下载还是只要解锁，也不建任务；配对、下载、刷新用户列表和上传是任务错误 job.error.code no_key。页面对两种形式一样处理，见「没有 GarlicSaves 密钥」）。

## 0.4.0：目录、图片、策略和测试模式

0.4.0 加了：手机列表里的车辆（Scooter Bros 送车）、武器配件和涂装、游戏自己存的整套服装（saved outfits）、衣柜里 garments.json 有而今天的衣服列表没有的衣服，以及车辆和武器的图片和真实名称（engine\neon，数据来自 Neon Tide 0.5.18；engine\neon_*.py）。今天的「Outfits」（纹身，slotid_tattoo）在页面上改名 Tattoos，引擎里的种类还是 `outfit`，写法不变。

所有新东西都归同一个策略管：engine\tested.json（店主每在自己的 PS5 账号上测过一项就手改一次，随程序打包，两种版本一样）。文件缺失、读不出或不是对象时什么新东西都不放开（fail closed）。每个已测项写成 "<id>": "<日期>, <测过什么>, <哪个存档>"。店主版和用户版的区别只在测试模式：

- 测试模式只在店主版有，而且只对这次会话的 PS5 用户（按账号 id 记在数据目录 consoles\<hostId>\settings.json 的 testAccounts 里）。开着时：所有新种类放开、试验品（trial）可选、手机列表只数有记录的车（没有行数上限）、Items 只提醒不拒绝、整套服装两种槽位都开、Tier 1 武器复制按 Neon Tide 的模板写（gunrows）。换成别的 PS5 用户（店主替别人改档时）就自动没有测试模式，即使开关没关。
- 其余情况（用户版；店主版测试模式关着或换了 PS5 用户）：完全照 tested.json。

### GET /api/state 新增的两个键

```jsonc
"catalog": {"ok": true, "version": "f02b157f", "vehicles": 194, "weapons": 114, "garments": 2699, "presets": 50},   // 或 {"ok": false}
"policy": {
  "owner": false,                       // 店主版
  "testMode": {"available": false,      // 店主版才为 true：页面这时才显示「测试模式」
               "on": false,             // 这次会话的 PS5 用户开着测试模式
               "account": true},        // 已经知道是哪个 PS5 用户（下载过）
  "release": {"phonecars": false, "gunkits": false, "presets": false, "outfitwear": false, "garments": false, "gunrows": false},
  "trials": false,                      // 试验品能不能选；false 时页面显示 Trial 标记但不能勾
  "phone": {"rule": "rows", "maxCars": 40, "maxRows": 40},   // 测试模式：rule "cars"，maxRows null
  "items": {"rule": "new", "max": 5832},                    // 测试模式：{"rule": "warn", "max": null}
  "presetKinds": [],                    // 整套服装能放进的槽位种类：set、activity
  "bodySets": false                     // 6 套身体套装（别人的纹身和发型）：不提供，测试模式也不提供
}
```

- `catalog`：engine\neon 读得通时 ok 为 true；version 是图片网址的 ?v=，图片或数据一变它就变。ok 为 false 时页面不显示新的分页，引擎也不写任何新东西。
- `release`：tested.json 的 release 开关。phonecars 还要 tested.json 的 vehicles 里至少记了一辆车（基础 PS5 测试做过）。gunrows 不是一种行：它让今天的 Tier 1 武器复制用 Neon Tide 的模板单元格、补 OwnedWeaponsHistory、弹药不写 0；关着时和 0.3.3 逐字节一样。
- `trials`：tested.json 的 trials_for_users（默认 false）。tested.json 里列出的车、套件、配件、涂装、整套服装（按编号）、衣服（按物品 hex）不再是试验品。
- `phone.rule`：rows 是表里的行数不超过 40（车也就不超过 40）；cars 只数有车辆记录的行。
- `items`：new 是新种类不能让一个角色的 Items 超过 max（先写的旧种类也算在内；旧种类自己从不因此被拒）；warn 只在「查看详情」里提醒。

没放开的种类，它的行不出现在 slots[].items 里，页面就没有那个分页；/api/patch 照样拒绝它（not_released）。放开后才有的新行：

| kind | src | value / max | 其他键 |
|---|---|---|---|
| `phonecars` | `phone` | 车辆表的行数 / 行数 + room | rows、cars、pending、roomRows、roomCars、rule、room、why、itemsNow、itemsMax、itemsOver、placement、placementTrial |
| `gunkits` | `gunkit` | 这个角色有的武器种数 / 再加 120 | 没有 engine\gun_kits.json（游戏自己写的套件）时没有这一行 |
| `presets` | `preset` | 有内容的整套服装槽位 / 再加 free | free 是策略开放的槽位种类里还空着的个数，freeByKind 是两种各几个 |
| `outfitwear` | `outfitwear` | 1 = 这个编辑器放进去的整套服装正穿着 / 1 | 为 1 时页面才给「重新穿主服装」 |
| `garments` | `garment` | 已有的新衣服件数 / 一共几件 | first：从这个衣服编号起是这一种的选择；trials：其中几件是试验品 |
| `named` | `named` | 游戏自己的「已保存服装」列表里用着的槽位（11 个里，含不显示的第 6 个）/ 10（用着超过 10 时等于用着的数） | free：还能加几套；clearable：能清空的槽位数。0.6.5，跟 presets 一起放开（Trial） |

今天的 `car` 行（车库复制）多了 rec（这辆复制有车辆记录，会算进手机列表的车数）；8 架飞机（buzzard、cargobob、polmav、jet2、duster2、mallard、lazer、valkyrie）和 Blade 500 船不再提供，42 行剩 33 行。

### POST /api/catalog

请求 `{"slot": "<槽位文件名>", "kind": "vehicles" | "weapons" | "outfits", "inv": 0 | 1}`（vehicles 不看 inv：车都在 Lucia 那里）。返回的都是这一份存档的列表加上此刻的策略（同一存档、同一策略的结果会缓存）。失败是 409：bad_slot、bad_kind、`catalog_missing`、`not_released`（outfits 没放开时），或 save_ 加存档的错误码。

```jsonc
// kind vehicles（总会回答：车库复制也用它的名字和图片）
{"kind": "vehicles", "ok": true, "version": "f02b157f",
 "phone": {"released": false, "rows": 20, "cars": 19, "pending": 1, "orphans": 0, "limit": 40, "rule": "rows", "room": 20,
           "why": null, "itemsNow": 5786, "itemsMax": 5832, "itemsTested": 5832, "itemsOver": false, "street": true,
           "placement": "personal", "placementTrial": false},
 "classes": [["super", 6], ["sports", 11]],
 "items": [{"id": "akane", "name": "Declasse Akane", "maker": "Declasse", "cls": "compact", "clsData": "Compact", "group": "Cars",
            "pic": "akane", "credit": "via GTA Wiki", "trial": null, "flags": [], "locked": false, "owned": false, "garage": null}],
 "garage": [{"i": 0, "model": "baller8", "id": "baller8", "name": "Gallivanter Baller ST-D", "pic": "baller8", "credit": "via GTA Wiki"}]}
```

- phone 就是 neon_vehicles.phone_state（按策略的 rule、Items 上限和试验品），加 released。why：null、layout、no_street、full、items、pool_untested（车停在未测过的公共池里而试验品没放开）、catalog。room 已经按 Items 上限截过。
- items 是手机列表的 352 辆车：191 个可造车型（含 Tempesta；船不在里面；0.6.5 起自己的 build 用警用 spec 的 montagne_police、riot、ambulance2 也不在里面）加 7 个从存档学到的车型、152 辆独特车辆（id 为 <车型>_u_<名字>，来自 six.mics.dev）加 2 个警用外观 buffalo6_police 和 tempesta_police（普通 spec、物品和配置，加巡逻车的零件，OriginalPresets 0，和 Save Garage 1.51.0 一样）；0.6.5 起用警用 spec 的警车（bison1800_police、apc_police、aleutian_police 等）不再提供，withheld 原因 police_spec（游戏在车主自己的存档里删掉了 7 辆里的 6 辆）。另有 20 个警用和急救配置（_pv）。这些都是试验品（trial 依次是 shared、police、police）。phonecars 没放开时是空的。trial：null、aircraft、police、shared、untried；locked 为 true 时页面显示 Trial 但不能勾。garage：同一车型也在车库复制里时，是它在车库复制里的编号（两边互相禁用）。
- 图片只在有出处标签时给（pic 和 credit 同时有或同时为 null），标签要原样显示在图片上。

```jsonc
// kind weapons（总会回答：今天的武器行也用它的名字和图片），每个角色一份
{"kind": "weapons", "ok": true, "version": "f02b157f", "inv": 0, "kits": true, "why": null,
 "items": [{"id": "autorifle_assault_default", "name": "Kozlov KZ-59", "variant": null, "kind": "assault", "kindData": "Assault rifle",
            "pic": "autorifle_assault_default", "credit": "(c) GTABase.com", "owned": false, "gun": "gun:0:13",
            "kit": "game", "kitTrial": false, "kitOk": true, "addable": true, "locked": false,
            "parts": [{"slot": "fa402287", "name": "Barrel", "stock": "aaed2f06", "options": [{"id": "993f8bab", "name": "Regular 2", "trial": false}]}],
            "finishes": [{"id": "00e292b5", "name": "GRX 556", "owned": false, "worn": false, "trial": true, "game": false}]}]}
```

- kits 为 false（gunkits 没放开，或没有 gun_kits.json）时 parts、finishes 都是空的，addable 为 false。gun 是今天那一行武器的 itemKey（没有那一行时为 null）。kit：game、game_other、seen、editor、trial 或 null；kitTrial 为 true 时加这把枪是试验品。已经有的枪只给涂装。付费版涂装从不列出。

```jsonc
// kind outfits（presets 放开后才回答），每个角色一份
{"kind": "outfits", "ok": true, "version": "f02b157f", "inv": 0, "room": 2,
 "free": [{"slot": "13cbed55", "kind": "set"}, {"slot": "2750d0b2", "kind": "set"}],
 "active": "9d26590d", "preferred": "9d26590d", "main": "9d26590d", "outfitwear": 0,
 "items": [{"i": 17, "name": "Crop top and cargo pants", "detail": "...", "pieces": 4, "bodySet": false, "have": false, "slot": null,
            "trial": "outfit", "locked": true}],
 // 0.6.5：游戏自己的「已保存服装」列表（Save Garage 1.51.0 的资料）。slots 按存档顺序 11 个；hidden 的第 6 个游戏从不显示，
 // 不往里写；state empty / leftover（有名字没衣服，算空）/ outfit；clear = 可以清空（不是正穿着的）
 "named": {"limit": 10, "inUse": 3, "room": 7,
           "slots": [{"slot": "563e915a", "pos": 1, "hidden": false, "state": "outfit", "name": "Police", "variant": null, "named": 0,
                      "pieces": 7, "worn": false, "clear": true}],
           "items": [{"n": 5, "name": "Mall Rats", "variant": null, "pieces": 5, "src": "leonida", "ps5": true, "have": null,
                      "trial": "outfit", "locked": false, "pic": null, "preset": null}]},
 // 2026-12-06：主人自己的 PS5 截图（engine\rims\outfits.json 的 photos）。base = 这个角色的起始图（穿游戏自带的一套），
 // 没有就是 null；adult = 裸体 / 只穿内衣的图（页面上先模糊，点「Show 18+ photos」才显示）。items 和 named.items 的 pic：
 // 衣服和截图里存档那一套完全一样（kits_fp）才有，图片走 GET /pic/o/<pic>.webp
 "photos": {"base": {"pic": "jason_base", "name": "Hawaiian Shirt, Tank & Pants"}, "adult": ["jason_list_nudist", "jason_list_officer_xxx"]}}
```

### POST /api/wardrobe_list

每件衣服（i、cat、label、owned）多了 name、group、style、colour、cut、code、item、trial（来自 garments.json；没有 engine\neon 时和以前完全一样）。garments 放开后，列表后面还有 garments.json 有而今天的列表没有的衣服：编号从 garments 那一行的 first 起，这些要作为 garment 的选择发，不能当 wardrobe 的选择（会被拒：`save_not_in_catalog`）。

### POST /api/open_credit 和 GET /pic/v|w/<id>.webp

- 图片：GET /pic/v/<id>.webp?v=<catalog.version>（车，id 是 pic 的值）、GET /pic/w/<id>.webp?v=…（武器）。路径必须完全符合 /pic/(v|w)/[a-z0-9_]{1,48}.webp（不解码 %），只给目录里某一行带着出处标签显示的图片：文件在 engine\neon\pictures 里面、开头是 RIFF….WEBP、和审核时记下的 sha256 一样（neon_catalog）。200 的头：Content-Type image/webp、Cache-Control private, max-age=31536000, immutable、ETag、X-Content-Type-Options nosniff；同一个 ETag 回 304；其余一律 404 {"error":"not_found"}。图片只读一次，留在内存里，从不写盘。
- 出处：POST /api/open_credit {"kind": "v" | "w", "id": "<pic 的值>"}。引擎只打开自己数据里的页面：GTA Wiki 是那张图的文件页，GTABase 是那把枪的页面，XenoKing 是网站首页，每个都要符合它的规则；请求体里别的键（比如网址）一律不看。用 explorer.exe 交给用户自己的桌面打开，所以浏览器不会带着编辑器的管理员权限启动；explorer.exe 起不来时用 webbrowser。返回 {"ok": true}；没有页面时 409 `no_credit_page`。引擎从不自己去取这些网站。

### POST /api/test_mode（只在店主版）

{"on": true | false}：把这次会话的 PS5 用户加进或移出 testAccounts，按新策略重读各槽位的行，返回最新 state。还不知道是哪个 PS5 用户时 409 `no_test_account`（先下载一次）；有任务在跑时 409 `busy`。用户版这个接口不存在：404 {"error":"not_found"}。

### POST /api/patch 的新 changes

```jsonc
{"src": "phone", "inv": 0, "idx": 0, "value": 20, "newValue": 22, "pick": ["akane", "baller8"]}
{"src": "gunkit", "inv": 1, "idx": 0, "value": 79, "newValue": 80, "pick": [{"w": "revolver_long_default", "parts": ["0574a516"], "finish": null, "wear": false}]}
{"src": "preset", "inv": 0, "idx": 0, "value": 15, "newValue": 16, "pick": [17], "wear": 17}
{"src": "outfitwear", "inv": 0, "idx": 0, "value": 1, "newValue": 0}
{"src": "garment", "inv": 0, "idx": 0, "value": 0, "newValue": 2, "pick": [2271, 2275]}
{"src": "named", "inv": 1, "idx": 0, "value": 11, "newValue": 11, "pick": [13], "clear": ["563e915a"], "place": [[13, "563e915a"]]}
```

- named（0.6.5）：newValue = value + pick 的个数 - clear 的个数。pick 是 named.items 的 n；clear 是要清空的槽位（写回游戏的空记录）；place 把一套放进指定的空槽或同时清空的槽（替换）。没有 place 的按存档顺序放进第一个空的显示槽位，用着的不超过 10 个（替换除外）；同一套不会写两次；正穿着的槽位不能清空（outfit_worn）。每一项都是试验品。

- phone、gunkit、preset、garment 的 newValue 必须等于 value 加选了几样，否则 save_stale_item；所以 Tier 4 和「全部最大」不能带这些种类。新种类在 newValue 的上限截断之前读出，从不被截。
- 一次准备（Prepare）先过这几道关，再交给 money.patch（它用同一个策略再查一遍）：种类没放开 `not_released`；试验品没放开时选了试验品 `trial_not_allowed`（detail 列出是哪些）；wardrobe 的选择不是今天列表里的衣服 `save_not_in_catalog`。写的顺序：今天的种类（衣服、纹身、武器、弹药种类、车库复制）、手机车辆、武器配件和涂装（最后写的库存项，Items 上限看到的是最终的数）、记录、整套服装和新衣服。
- 一次上传还是只用一次存档，不管里面有什么。
- 「查看详情」里：有新种类时每个角色一行 Items: Lucia 5786 -> 5790, Jason …；测试模式下一行 TEST MODE … 列出这次可能写进去的未测项（不写账号 id 和名字）；含新种类的修改改完比本机游戏写过的最大存档（2,334,928 字节）还大时记一行提醒，放不进这个存档槽（SAVEDATA_BLOCKS × 131,072 减 1 MiB）时拒绝，错误码 file_too_big。不含新种类的修改和 0.3.3 完全一样（money.patch 也按 0.3.3 的方式调用）。

## job.garlicJob（0.3.3：GarlicSaves 的步骤和计时）

GarlicSaves 为正在运行的任务解密（下载、切换账号、重启后接着解锁、从文件夹加入 Save Swap；stage decrypting）或加密（改金额、Save Swap；stage encrypting）时，`job.garlicJob` 是下面的对象，其余时候是 null。对象在时七个键都有：

| 键 | 值 | 含义 |
|---|---|---|
| `op` | `decrypt` / `encrypt` | 解密还是加密 |
| `since` | 秒（Unix 时间，精确到 0.1 秒） | 编辑器开始把这批文件发给 GarlicSaves 的时刻，和 `job.started` 同一种数。页面用它走 m:ss 的钟 |
| `step` | 见下表 | 现在走到哪一步 |
| `n` / `of` | 整数或 null | 只在 `step` 为 `work` 且 `op` 为 `decrypt` 时有：GarlicSaves 正在解密第 n 个存档，共 of 个 |
| `stepSince` | 秒（Unix 时间） | 显示的这一步从什么时候开始：编辑器自己的步骤（`send`、`backup`、`result`）从它开始算；GarlicSaves 的步骤从所显示那个任务最新的状态或日志行算。页面用它显示“已经 m:ss 没有新进展”（30 秒起） |
| `backup` | `sent` / null | `sent`：另一个相同的任务（备用任务）也在处理这些存档，两个都还在查询，先完成的那个被采用。其中一个失败或查不到而被放下后回到 null |

| `step` | 用户此刻该看到什么 |
|---|---|
| `send` | 编辑器正在把文件发给 GarlicSaves（包括新任务之间的 10 秒间隔，和被限流时的等待：那时同时有 hint garlic_wait 和 waitUntil，页面这一步显示“GarlicSaves 要求本机放慢速度”） |
| `queued` | GarlicSaves 收下了任务，还在排队等一台空闲的主机 |
| `start` | GarlicSaves 的一台主机接手了任务（状态 running 或 processing，或它的第一行日志） |
| `fetch` | 那台主机正在取走编辑器发去的文件（它自己的日志 Downloading files...；这不是编辑器在下载） |
| `work` | 那台主机正在解密（Decrypting 某存档 (n/of)...）或加密（PFS 那几行） |
| `return` | 那台主机正在把结果传回 GarlicSaves（Uploading result...） |
| `backup` | 编辑器正在发备用任务。这段时间不查询第一个任务：上传通常和第一次上传差不多久，最长 2 分钟 |
| `result` | 编辑器正在取回结果并解开 |

不认识的 `step` 值，页面显示“请稍候…”；`n`、`of` 不是合理的正整数时显示“正在解密存档”；`since` 不是数字或在将来时钟显示 0:00。有两个任务时，显示走得最远的那个（按上表从 `queued` 到 `return` 的顺序，解密时再看第几个存档，和进度环一致；一样远时显示最新一步来得最晚的那个）。`stepSince` 只在两种时候往回走：备用任务那一步结束、回到某个任务的步骤时（那个任务自己的最新进展更早，“没有新进展”从它算）；所显示的任务换成另一个时（一个失败、查不到而被放下，或回到排队）。

什么时候变：编辑器约 3 秒查询一次，有新东西（新的状态、新的日志行、任务建出、备用任务发出或结束、开始取结果）才换成一个新对象；两次之间 GET /api/state 里的 garlicJob 完全相同，钟由页面每秒一次的计时自己走。每次解密或加密结束（成功、失败、超时、限流，任何结束）都会在任务离开 running 之前把它置回 null，所以 start_job 不用清它。同一个任务里的下一批（超过约 64 MB 分批、ASAV 重试、拆开一个一个解）各自从 0:00 重新计时；整个任务用了多久仍看 `job.started`。没有 GarlicSaves 密钥、所有存档都来自缓存、或只是在要 PS5 传输密钥时，不会出现。页面只在 `job.status` 为 running 时用它。这时页面不显示“取消任务”：/api/cancel 只结束任务的 PS5 传输进程，GarlicSaves 处理时它没有在运行，按了也停不下 GarlicSaves 的任务。

备用任务（只在解密时）：第一个任务有主机接手（状态 running 或 processing，或已经有日志行，而且没有回到排队）后 60 秒没有任何新进展（状态不变，也没有新日志行；没有可用回答的查询不算进展），编辑器用同样的文件再发一个任务，先完成的那个被采用；另一个不再查询，它的结果也不取（GarlicSaves 没有取消任务的接口，它会在那边自己跑完）。每批文件最多一个备用任务。以下情况不发，每种原因每批在“查看详情”里说一次：任务还在排队（备用任务只会排在同一个队列里）；上一次查询状态没有拿到可用的回答；线路太慢（第一个任务那次上传用时的 1.5 倍放不进备用任务的上传时限，也就是超过约 73 秒：备用任务只会传不完）；离这批放弃剩下的时间不够备用任务传完再做完（它的上传时限加 10 秒再加 60 秒）；GarlicSaves 最近拒绝过这个密钥的新任务（60 秒，或它给的 Retry-After）；这个编辑器 10 分钟内发过备用任务，或 10 分钟内结束的一批在 GarlicSaves 那边留下了可能还在跑的任务（不再查询的、查不到的）。备用任务只请求一次：被拒（429）不等待、不重发，页面不出现 garlic_wait 倒计时，之后的下载或刷新用户列表也不会因为它而报 garlic_busy。它的上传时限是第一个任务那次上传用时的两倍，至少 60 秒，最多 120 秒。整批的时限不变：第一个任务建出后 600 秒，再加每个存档 60 秒（加密 600 秒）。加密从不发备用任务。

查询状态（0.3.3）：没拿到可用的回答（网络错误、超时、不是 GarlicSaves 的 JSON，或 GarlicSaves 的回答里没有状态，例如 404 Job not found、5xx 错误）不算进展，也不再马上让这批失败：3 秒后再问同一个任务。连续 3 次没有可用的回答、而且离上一次可用的回答至少 60 秒，这个任务才算丢失（0.3.2：网络错误第一次就算失败，没有状态的回答则一直等到时限）。有两个任务时只放下丢失的那个；只剩一个时和以前一样失败（之后照旧拆开一个一个解）。GarlicSaves 回答这个密钥无效（Invalid API key）时马上结束：不发备用任务，也不等到时限。

“查看详情”里：一批超过 30 秒时每 30 秒一行，例如 unlock 2 saves in one job: still waiting for GarlicSaves (its console is fetching the files, no new step for 0:59), 1:39 so far（加密时以 encrypt: 开头；查询没有可用回答时再加 no usable answer for m:ss）；为什么不发备用任务、发出、建出、被拒或没有回答、哪个先完成、哪个失败或查不到也各记一行。有两个任务时，GarlicSaves 的日志行和状态前面加 first job: 或 backup job:。

`logs\unlocks.log`：每次解密或加密记一行，例如 decrypt ok | 2 saves, 28.0 MB | 140.9 s | first: made 23.0, start 23.3, fetch 39.8, left 135.9 | backup: asked 102.5, made 124.5, start 125.1, fetch 128.7, work 132.3, return 135.9, done 135.9 | result 5.0 s。依次是：decrypt 或 encrypt 和结果（ok，或 failed: 加原因：job failed、timed out、no answer、key refused、rate limited、too large、job not made、result not fetched 即取结果本身失败、bad result 即取到的不是 ZIP、不安全或不是存档、no key、error），存档个数和大小，总用时；第一个任务和备用任务每一步第一次出现的时刻（从开始发文件算起的秒数：made、queued、start、fetch、work、return，然后 done 即用了它的结果、failed、lost 即连续 3 次且至少 60 秒没有可用回答、left 即不再查询）；备用任务一栏是 no、no 加不发的原因（still queued、slow line、too late、rate limit、recent backup、job left）、asked 时刻加 refused（GarlicSaves 或它前面的页面拒绝了）或 no answer（没有回答：GarlicSaves 可能已经建出了任务），或 asked 时刻加它的各步；最后是取结果用了多久。只记固定的词和数字：没有任务编号、密钥、路径、文件名、账号名，也没有 GarlicSaves 自己的文字。和 keys.log 一样每行前面是时间和 engine=<pid>，超过 1 MB 时改名为 .1 再重新写。没有 GarlicSaves 密钥时不记。

## Xbox（VODKA 模拟器）存档（试用，2026-12-14）

不用 PS5、不用 GarlicSaves：编辑这台电脑上 VODKA 模拟器里的 GTA VI 剧情存档（engine/xbox_saves.py）。只在 Windows 上。

- 位置（xbox_saves.find_where；数据文件夹和游戏各自按这个顺序找，第一个给出的就用）：1. 环境变量 GSE_XBOX_DATA（数据文件夹）和 GSE_XBOX_GAME（游戏文件夹或 exe）；2. 用户在编辑器里选的（「选择存档文件夹」「选择游戏文件夹」，存在 DATA\xbox_paths.json：{"data": 文件夹, "game": exe}）；3. VODKA 启动器的设置 %APPDATA%\app.skuza.vodka\launcher-config.json 里的 paths.dataDir（数据文件夹）和 paths.gameDir（游戏文件夹，里面有 game_scarlett_master.exe）；4. VODKA 的默认数据文件夹（存在时；和 VODKA 的 larp-core config.rs 一样：vodka.exe 旁边的 data，即启动器的 paths.larpExe 所在文件夹里的 data，否则 %LOCALAPPDATA%\larp\data）。游戏没有默认位置。GSE_XBOX_NO_AUTODETECT=1 时不读 3 和 4（测试用）。state.xbox 的 dataFrom / gameFrom 说是哪一个给出的：env、chosen、vodka、default 或 null。
- 存档：<数据文件夹>\7952987A\saves\<用户>\<容器>\SARCnnnn~<哈希>\v<N>\，里面 0（存档）、1（存档头）、manifest，新版本还有 blobs（个数）。和 VODKA 一样，每个存档只用编号最大、而且完整的那个版本文件夹（manifest 读得通、blobs 个数对得上、文件夹名就是名字算出来的、每个文件都在）。只有名字是 SARCnnnn、而且 0 的 ASAV 头是剧情存档的才算；Player~ 和 SettingsProfileSettings~ 不算。有几个 VODKA 用户时用有剧情存档、最后存过档的那个。
- 加密用游戏自己的代码（engine/xbox_crypt.py 映射玩家自己的游戏 exe），所以总在单独的辅助进程里跑（main.py --mod xbox_crypt unpack|pack …，回一行 JSON），从不在编辑器进程里跑。辅助进程自己停掉（没有回答，或 failed）时最多再跑两次；拒绝（MAC、另一个游戏版本）不重跑。
- POST /api/xbox_open（在 no_console 检查之前，没选 PS5 也能用）：任务 stage 依次 xbox_reading → ready。成功后 state.console 是 {"host": "", "name": "Xbox (VODKA)", "hostId": "xbox-vodka", "firmware": "", "ps5Pro": false, "platform": "xbox"}，paired 为 true，network 在 state 里显示为 ok（只在返回给页面的副本里，GarlicSaves 的真实状态不变），user 是 {"id": "xbox:<VODKA 用户>", "name": "Xbox (VODKA)"}，accounts 为空。不写 last_console.json，所以重启后不会自动接上；重启后再按一次读取即可。会话文件夹 consoles\xbox-vodka\sessions\<YYYYmmdd-HHMMSS>\：xbox\SARCnnnn\（读到的版本文件夹的原样副本）和 SARCnnnn.jsav（当时的 JSAV）、dec\SARCnnnn\SARCnnnn（编辑的 JSAV）、account.json（platform xbox、用户、容器，src 是 VODKA 现在的版本：相对数据文件夹的路径、版本号、每个文件的 sha256；orig 是读取时的）、decrypted。页面拿不到任何完整路径。
- 槽位和 PS5 的一样（file 和 inner 都是 SARCnnnn，subtitle 和 menuTitle 是 ASAV 头里的标题，menuSaved 是头里的时间，progress 先用头里的百分比（+0x158，游戏的读档菜单显示的就是它，同时记在 menuPct；写入后不变），没有（0 或不在 0–100 之间）再看存档的统计），另加 platform: xbox，以及 auto：游戏的自动存档（ASAV 头 +0x150 的自动存档标志不是 0，或标题以 (Autosave) 开头）为 true，页面把它叫作 Autosave 并像 PS5 的 memory.dat 一样提醒。所有编辑功能照常；准备（Prepare）不经过 GarlicSaves 和传输库（没有 encrypting、importing），之后 readyToUpload 为 true。
- POST /api/xbox_write：任务 stage 依次 xbox_packing → xbox_writing → xbox_written。VODKA（vodka.exe、vodka-official.exe、vodka-launcher.exe）在运行时拒绝（xbox_running，detail 列出程序名）。每个准备好的存档：它的最新完整版本和每个文件的 sha256 必须还是读取（或上次写入）时的，否则 xbox_stale（游戏之后又存过档，什么都不写）；用游戏代码打包；整个版本文件夹先复制到 DATA\xbox_backups\<YYYYmmdd-HHMMSS>\<用户>\<容器>\<存档文件夹>\v<N>\（从不覆盖，只保留最新的 30 组，写完才清理）；然后像 VODKA 自己提交存档那样写一个新版本：在旁边建 v<N+1>.new（N 是那里最大的版本号，坏的也算），放进新的 0 和 1、复制 manifest 和 blobs，每个文件都刷到磁盘；读回：文件的 sha256 必须是打包出来的、manifest 完整，辅助进程把新的 0 解开必须正好是编辑的 JSAV；提交前再查一次存档没变、VODKA 没在运行；最后一次重命名成 v<N+1>。原来的 v<N> 从不改动（VODKA 以后自己删掉它）。提交前任何一步失败都删掉 v<N+1>.new，存档保持原样，并报错（xbox_verify_failed、xbox_write_failed、xbox_helper_failed、xbox_running）；中途停掉只会留下 v<N+1>.new，VODKA 一看到就删。提交后读不回时把 v<N+1> 拿掉（xbox_verify_failed），拿不掉时 xbox_restore_failed。查不了 VODKA 是否在运行时（进程列表读不出）拒绝：xbox_running_unknown。存档的 JSAV 大于 4 MiB（或游戏自己在这个存档里写过的更大的大小）时拒绝：file_too_big。备份组在确认第一个存档没变之后才建，没有文件的备份组会被删掉、不算进 30 组。写成功的存档马上记进 account.json 的 src（新的相对路径、版本号、sha256；记不下来时 xbox_write_failed，存档已经写好），会话从写入的内容重新开始（槽位不再标成已修改），所以可以接着改、再写。历史里记一行，带 platform: xbox。写入时退出程序返回 409 busy。
- POST /api/restore 在 Xbox 会话里是“放回我的原档”（任务 kind xbox_restore，stage 同上）：这次会话写过的存档用 xbox\ 里的副本按同样的检查和备份写回去，只准备过的修改直接丢掉。
- Xbox 会话里，PS5 才有的接口返回 409 xbox_mode：choose_account、ps5pro、ipv6_on、pair、download、refresh_users、account、upload、upload_only、forget_account、open_export、test_mode。旧 PS5 会话的 restore_session 不会打开 Xbox 会话，PS5 的会话也从不运行 Xbox 的代码（只看槽位的 platform 和 console.platform）。
- 错误码：xbox_not_found（没有 VODKA 存档）、xbox_no_game（游戏 exe 不在）、xbox_no_saves（VODKA 里还没有剧情存档）、xbox_game_version（不支持的游戏版本）、xbox_running、xbox_running_unknown、xbox_stale、xbox_helper_failed、xbox_backup_failed、xbox_verify_failed、xbox_write_failed、xbox_restore_failed、xbox_mode，以及 POST /api/xbox_paths 的 xbox_bad_saves（选的文件夹里和上面都没有 VODKA 存档）、xbox_bad_game（选的文件夹里没有游戏 exe）。
- POST /api/xbox_paths（2026-12-14，在 no_console 检查之前）：body {"saves": 文件夹, "game": 文件夹或 exe}（可只给一个），或 {"pick": "saves" | "game"}（先打开系统的文件夹对话框，也能选文件；关掉对话框时回 {"ok": true, "cancelled": true}），或 {}（「重新查找」：只重新找一遍），或 {"look": true}（只回 where，什么都不做）。选的存档文件夹可以是数据文件夹本身、它的 7952987A、saves、某个用户、某个容器、某个存档或版本文件夹，或者里面有数据文件夹的文件夹（如 VODKA 自己的文件夹）：都换成数据文件夹（xbox_saves.normalise_data）；里面必须有剧情存档，否则 409 xbox_bad_saves 或 xbox_no_saves。选的游戏可以是文件夹（或往下一层）或 exe 本身（normalise_game），找不到 exe 时 409 xbox_bad_game；辅助进程必须认得这个游戏（xbox_crypt.py check EXE），否则 409 xbox_game_version。有一个被拒绝时什么都不存。通过后存进 DATA\xbox_paths.json。之后存档和游戏都在、又没有任务在跑时，马上开始读取（任务 kind xbox_open，回答里 job 是它的编号；页面在有没写入的修改时先问过用户）。回答：{"ok": true, "job": 编号或 null, "kept": ["data", "game"] 中存下的, "where": {"dataPath", "gamePath", "dataFrom", "gameFrom", "dataFound", "gameFound", "saves"}}，dataPath / gamePath 只有文件夹的最后两层名字（如 "…\\Games\\vodka-data"），从不给完整路径；state 里没有任何文件夹名字（页面在 state.xbox 的 dataFound、gameFound、savesFound、dataFrom、gameFrom 变化时用 {"look": true} 再问一次）。手机页面不能调用（和 pick_folder 一样）。
- state.xbox 另有 savesFound（数据文件夹里有剧情存档）、ready（存档和游戏都在，Windows，而且游戏版本没被拒绝过）、dataFrom、gameFrom（见「位置」）。
- 2026-12-15：用户选的文件夹（chosen）不在了（换了盘符、移走了）时跳过它，用后面的（VODKA 的设置、默认文件夹），state.xbox.dataGone / gameGone 为 true，页面说一声；环境变量 GSE_XBOX_* 给出的照用不误。POST /api/xbox_paths {"forget": "saves" | "game"} 把用户选的那个去掉（页面的「使用 VODKA 的设置」），之后和 {} 一样重新查找。存下的选择因为设了 GSE_XBOX_DATA / GSE_XBOX_GAME 而不会用到时，回答的 envWins 列出它（["data"] 和 / 或 ["game"]），页面说一声。{"look": true} 每次都重新找一遍。
- 2026-12-15：state.xbox.gameOk：辅助进程已经认得这个游戏 exe（同一路径、大小、修改时间）为 true，拒绝过（另一个游戏版本）为 false，还没查过为 null。为 false 时 ready 为 false，POST /api/xbox_paths 不再开始读取，健康检查的 xboxGame 行为 fail（需要 v1.0.2.1）；健康检查在还没查过时自己查一次。state.xbox.lastError：读取（xbox_open）上次因为 xbox_game_version、no_story_slot、xbox_no_saves、xbox_not_found、xbox_no_game 失败时的 {"code", "detail"}，只在现在用的还是那两个文件夹时给出，读取成功就清掉；开始页一直显示它，不显示「打开 Xbox 存档」。
- 2026-12-15：state 每秒一次的轮询不再等磁盘：第一次以后，找文件夹、数存档（读每个存档头）超过 5 秒的结果在后台线程里重新找（同时只有一个），轮询拿上一次的结果；public_state 在 LOCK 外面做第一次。

### Xbox 版（state.xboxOnly，2026-12-14）

这个分支默认是只有 Xbox（VODKA）的版本：编辑器启动时（main）engine/app.py 的 XBOX_ONLY 为 True；环境变量 GSE_PS5=1 时 XBOX_ONLY 为 False，编辑器就是原来的 PS5 编辑器（Xbox 存档仍是上面的试用卡片）。state.xboxOnly 把它告诉页面。XBOX_ONLY 时：

- 启动（main）：不检查 GarlicSaves 是否能连上，不自动连 PS5（auto_connect），不在局域网里找 PS5，不向 Astra XO 服务器问新成员；STATE.network 直接是 {"ok": true, "proxy": false}。然后找 VODKA 的存档和游戏（见「位置」），都在时马上开始读取（xbox_autostart：任务 kind xbox_open），页面不用点任何按钮就打开存档。
- public_state：network 总是 {"ok": true, "proxy": false}；garlic、members、whatsNew、commUser、limits 为 null；community、commLogin、lab、libeditAvailable 为 false；phone.available 为 false；ipv6 为 null（不读这台电脑的网卡）。
- 这些接口返回 409 xbox_mode（detail：这个版本只编辑 Xbox（VODKA）存档，GSE_PS5=1 启动 PS5 编辑器）：discover、console、garlic_site、garlic_key、garlic_login、garlic_login_cancel、open_discord、choose_account、ps5pro、ipv6_on、pair、download、refresh_users、account、upload、upload_only、forget_account、open_export、test_mode、swap_folder、comm_signin、comm_list、comm_share、comm_get、friend_send、friend_get、phone_start，以及（2026-12-15）swap、swap_many、swap_sources、swap_cars、swap_label、backups、backup_restore、friend_sent、friend_delete、news_seen、members_seen、phone_info、phone_stop 和所有 comm_*、lab*、libedit_* 接口（XBOX_ONLY_OFF、XBOX_ONLY_OFF_PREFIX）。GET 的社区存档图片（/pic/k/…）和草稿图片回 404。
- 2026-12-15：GET / 和 /index.html 发出去时 <html> 带 data-edition="xbox"，标题是 GTA VI Save Editor，图标换成一个简单的 SVG（文件本身不变，还是 PS5 编辑器的）。页面在第一个 state 到来之前就按这个画 Xbox 版（没有 PS5、Discord、社区存档的卡片）。GET /api/ping 另有 edition："xbox" 或 "ps5"；启动时端口上已有另一个版本（或没有 edition 的旧编辑器）在跑时，不打开它的页面，在终端说明原因并以 1 退出。POST /api/network 直接回 {"ok": true, "proxy": false}，不去连 GarlicSaves。
- 测试：只 import app 的引擎（引擎测试先清掉所有 GSE_ 变量，以及辅助进程）XBOX_ONLY 为 False，就是 PS5 编辑器；XBOX_ONLY 由编辑器启动时的 main() 设定。engine\test_xbox_saves.py 自己把它设为 True，测 Xbox 版。
- POST /api/diagnose（健康检查）只有这几行：xboxSaves（存档文件夹：最后两层名字、是谁给出的、剧情存档个数）、xboxGame（游戏文件夹和游戏版本，见 gameOk）、vodka（VODKA 是否在运行，info）、disk、app（编辑器数据文件夹也只给最后两层名字）。
- 页面：开始页是「你的 Xbox 存档」：两个文件夹（存档、游戏）各自找到了没有，没找到时有「选择存档文件夹」「选择游戏文件夹」，找到了有「更改」，还有「重新查找」；读取失败时的错误页回到这里。步骤是 存档 → 修改存档 → 写入 Xbox。左边一栏只有标题（GTA VI Save Editor 和 Xbox 标签，没有 Astra XO 的名字和图标）、存档医生、步骤、工具（历史、健康检查、关于）和 Xbox 卡片（存档个数、重新读取、放回我的原档、两个文件夹和「更改」）；没有 Discord、新成员、社区存档、分享给好友、PSN 账号、GarlicSaves 密钥、找 PS5、新闻、隐藏 IP、存档互换。

## job.stage

| kind | stage | 用户此刻该看到什么 |
|---|---|---|
| pair | `pair_waiting_console` | 去 PS5：设定 → 系统 → 系统软件 → 数据传输，选「GarlicTransfer Pairing」。屏幕提示“无法传输数据”是正常的 |
| pair | `pair_reading` / `paired` | 正在读取 / 配对成功 |
| download | `connecting` | 正在连接主机 |
| download | `need_power`（`needPower:true`） | **按一下 PS5 机身电源键，“滴”一声就松手**。主机会重启进传输模式。约 5 分钟内要按 |
| download | `reading_list` → `downloading`（`progress.files`） | 正在读取 / 下载第 N 个文件 |
| download | `decrypting` → `ready` | 正在解密 / 可以改了。完成后主机会自动重启一次 |
| patch | `patching` → `encrypting` → `importing` → `ready_to_upload` | 正在生成 / 加密 / 已就绪 |
| upload | `preparing` → `waiting_console` | **先删掉 PS5 上的 GTA6 存档**，再进 设定 → 系统 → 系统软件 → 数据传输，选「GTA6 Save Editor」并开始传输 |
| upload | `waiting_console` 且 `hint:"console_has_save"` | 主机说“没有数据可传输”：主机上还留着旧存档，删掉后再进一次数据传输 |
| upload | `waiting_console` 且 `hint:"no_ipv6"` | 这台 PS5 要用 IPv6 传数据（有人报告过 PS5 Pro、PS5 Slim 和一台普通 PS5 这样要求），但电脑连主机用的网卡没有 IPv6 地址：在这块网卡的属性里勾上“Internet 协议版本 6 (TCP/IPv6)”，再在 PS5 上重新开始数据传输。主机再连上来时提示消失 |
| 任意 | 任一阶段 且 `hint:"garlic_wait"`（`waitUntil`） | GarlicSaves 要求本机慢一点：程序按它要的时间等（通常约 1 分钟，最多 90 秒），页面倒计时，然后自己继续；再被拒才报错（错误码 garlic_busy） |
| upload | `console_connected` → `transferring`（`progress.files/total`） | 主机已连上 / 正在传。**此时不能取消或关程序** |
| upload | `uploaded` | 传完了，主机重启后进游戏读档 |
| xbox_open | `xbox_reading` → `ready` | 试用：正在读取这台电脑上 VODKA 的存档 / 可以改了 |
| xbox_write / xbox_restore | `xbox_packing` | 正在用游戏的代码打包存档（先确认 VODKA 没在运行、存档没变） |
| xbox_write / xbox_restore | `xbox_writing` | 正在备份并写入新版本文件夹。**此时不能取消或关程序** |
| xbox_write / xbox_restore | `xbox_written` | 写好了，下次启动 VODKA 时游戏读到的就是它 |

传回时主机每发一个电源请求（0x91/0x93），`job.log`（查看详情）里记一行它得到的回复，以及数据走 IPv4 还是 IPv6，例如 `[compat] power request 0x91: original reply, data over IPv4`，不含地址和编号。回复由主机自己的请求决定：只有硬件 3 且第 52–55 字节为 `01000000` 的主机拿到新格式（extended）并走 IPv6，其他主机拿到原来的回复，逐字节不变。`POST /api/ps5pro`（旧页面的“PS5 Pro mode”开关）还会回答，但从 0.3.2 起不影响传输，只为旧页面不出错而保留，页面去掉开关后可删。读不出这台电脑的网卡时（从源码运行而没装 requirements.txt 里的 psutil，或系统拒绝；0.3.2 复查），这一行写 … extended reply, but no_adapters: this PC's network adapters cannot be read (ModuleNotFoundError)，同样不回复，传输进程照常等主机下一次连接；这样的主机永远拿不到 IPv6 地址，所以任务马上以 upload_failed 结束，detail 是英文的原因和办法（This PS5 asks for its saves over IPv6, but this PC's network adapters cannot be read …）。以前这里的 ImportError 让传输进程直接退出，任务只报 process ended。

下载时等数据端口（0.3.2）：按电源键批准数据传输之后，PS5 有时过一会儿才打开数据端口 1005（屏幕上还是“正在准备传输”），以前电脑一连就被拒绝，下载马上失败。现在连接被拒绝时每 0.3 秒再连一次，最多等 15 秒（Windows 上每次被拒绝的连接本身就要约 2 秒，所以实际约 7 次、约 16 秒）。这段时间 job.stage 还是 reading_list，“查看详情”里记一行 PS5 data port not open yet; trying again for up to 15 s，连上以后再记一行，例如 PS5 data port open after 5.2 s (3 tries)。一直被拒绝时记 PS5 data port still closed after 16.2 s (7 tries); giving up，然后和 0.3.1 一样以 download_failed 结束，detail 不变（ConnectionRefusedError: …）。只重试被拒绝的 TCP 连接：这时 PS5 什么都还没收到，也没向 GarlicSaves 要过密钥；连接超时、连上后又断开、密钥服务出错时照旧马上失败。刷新用户列表（POST /api/refresh_users）走同一段代码，也一样等。

## job.error.code

| code | 含义 | 建议文案方向 |
|---|---|---|
| `garlic_unreachable` | 连不上解密服务 | 检查网络/代理后重试 |
| `no_key` | 0.3.2：这台电脑还没有自己的 GarlicSaves 密钥（数据目录 config.json 的 workerKey）。配对、下载、刷新用户列表和上传一开始就以它结束：用户版不扣次数（不 hold），不启动传输进程，不问 GarlicSaves，什么都没发给 PS5，job.stage 还是 starting。改金额、Save Swap（kind 都是 patch）和从文件夹加入 Save Swap 走到要用 GarlicSaves 的那一步（加密、解锁）时也马上以它结束，什么都不导入。detail 是英文：This PC has no GarlicSaves key yet. Click "Log in to GarlicSaves" and approve the code in the browser page that opens, or paste a key you already have in the GarlicSaves card. Nothing was sent to the PS5. | 显示 GarlicSaves 密钥卡片：「登录 GarlicSaves」（POST /api/garlic_login）或粘贴已有的密钥（POST /api/garlic_key）；密钥一保存就能用，不用重启，然后重试 |
| `not_paired` | 还没配对 | 引导去配对 |
| `power_timeout` | 等电源键超时，或密钥服务太慢 | 让主机回到主画面（必要时重启主机）后重试 |
| `console_rejected` | 主机拒绝了请求 | 确认登录的是配对时的账号，或重新配对 |
| `no_gta_save` | 主机上没有 GTA6 存档 | 先在游戏里存一次档 |
| `no_story_slot` | 没找到剧情存档槽 | 同上 |
| `pair_failed` | 配对失败或超时 | 重试 |
| `save_layout_changed` / `save_verify_failed` / `save_stale_item` | 存档结构对不上（游戏可能更新了）或页面数据过期 | 重新下载；仍失败说明工具需要更新 |
| `save_unreadable`（0.3.2） | Save Swap 选的来源存档读不出来：损坏，或不是 GTA VI 剧情存档（读不了的头部或段表、某一段不是合法 JSON、各段不是一段接一段、整个 JSON 文档读不通；0.3.2 复查起也包括 money 自己拒收的来源，例如被截断或结尾损坏、最后一段后面不是 ]\r\n} 的存档（见表下）或缺了库存段的存档，以前它们报 `save_layout_changed`，页面让人重新下载，可重新下载帮不了一个来源存档）。什么都不导入，槽位保持原样。detail 是英文原因，例如 That save cannot be swapped in: it is damaged or not a GTA VI story save (JSONDecodeError: …). Choose another save.，money 拒收的写 (SaveError: layout_changed) | 换一个存档。页面有这条文案（10 种语言）；恢复按钮是“返回修改”，因为 Save Swap 的任务 kind 是 patch；不给“重新下载”，重新下载帮不了一个来源存档。“返回修改”总是回到修改页，有准备好、还没传回的修改时也一样（修改保留；0.3.2 复查前这时会回到传回页） |
| `no_change` | 没有任何金额变化 | — |
| `doctor_stale`（0.5.5） | Save Doctor 要修的问题已经不在了（页面数据过期），或这一条修不了，或 ids 不对 | 重新扫描 |
| `port_in_use` | 1004–1006 端口被别的程序占着（多半是开着 GarlicTransfer）。detail 写明是哪个程序，例如 `TCP 1004 is used by GarlicTransfer.exe (pid 1234)`。编辑器以前留下的传输进程（它的引擎已经不在了）会在启动时和每次传输前自动结束，不会报这个错 | 关掉 detail 里的那个程序后重试 |
| `upload_changed`（0.3.2） | 免费上传（没有扣次数）开始后，传输库里的某个存档文件变了，不再是这次下载时 PS5 发来的原文件：传输进程没有发送它，这个存档的其他文件也一个都没发，任务停止，不扣次数。detail 是英文，只写文件名，例如 sdimg_SAVEDATASARC0001 changed after Upload was pressed, so it was not sent (a free upload sends only the PS5's own files). Press Restore original first to send them for free; Upload again sends this file as it is and uses one of your saves. 账号没有可用的次数时（未开通，或限次而没有剩余；按页面显示的那份次数），detail 不写 Upload again 那半句，只到 Press Restore original first to send them for free. 为止（0.3.2 最终检查）。 | 先“恢复原档”再上传（免费：0.3.2 复查起“恢复原档”按内容放回，传输库里不是原文件的存档文件都会放回），或再按一次上传（按改过的存档算，扣一次）。页面有自己的标题和文案（10 种语言）：主按钮“重新传回”回到传回页（它本身不上传：要先重新勾选已删除，再按“开始传回”），旁边的次要按钮“恢复原档”（POST /api/restore）。账号没有可用的次数时（未开通，或限次而没有剩余；这样的上传引擎以 saves_off、saves_none 拒绝），页面不给“重新传回”：“恢复原档”是唯一的主按钮，文案也不提“重新传回”（0.3.2 复查）；detail 也只显示第一句，即哪个文件变了：detail 若是账号还有次数时写的，后面的建议会提到 Upload again（0.3.2 最终检查） |
| `save_phone_full`（0.4.0） | 手机列表放不下这么多车：车数（或行数，看 policy.phone.rule）会超过 40 | 少选几辆 |
| `save_phone_duplicate`（0.4.0） | 选的车这个存档里已经有了（同一车型只能有一辆），或选了两次，或车库复制里也勾了同一车型 | 去掉那一辆 |
| `save_no_street_vehicle`（0.4.0） | 存档里没有一辆在车库外面（个人停车位或公共池）的车，新车没有地方挂 | 在游戏里开一辆车出来、存档，再重新下载 |
| `save_not_in_catalog`（0.4.0） | 选的东西不在编辑器的列表里（车、武器、配件、涂装、整套服装，或把新衣服当成今天列表里的衣服发了） | 重新载入页面再选 |
| `save_kit_layout`（0.4.0） | 这把武器的套件不是游戏写的那种排法，不能改 | 这把武器别选 |
| `save_no_outfit_slot`（0.4.0） | 这个角色没有空着的、可以用的整套服装槽位了 | 少选几套 |
| `save_items_limit`（0.4.0） | 新东西会让这个角色的 Items 超过上限（5,832，已知游戏能读的最多）；旧种类不会因此被拒 | 少选一些 |
| `not_released`（0.4.0） | 这一种还在测试，这个版本没有放开（tested.json） | 等以后的版本 |
| `trial_not_allowed`（0.4.0） | 选了还没在游戏里测过的试验品（Trial），而试验品没有放开；detail 列出是哪些 | 去掉试验品 |
| `catalog_missing`（0.4.0） | 编辑器的列表（engine\neon、gun_kits.json）缺失或读不出 | 重新安装编辑器 |
| `no_credit_page`（0.4.0，/api/open_credit 的 409） | 这张图片没有可以打开的出处页面 | — |
| `no_test_account`（0.4.0，/api/test_mode 的 409，只在店主版） | 还不知道是哪个 PS5 用户 | 先下载一次，再为这个用户打开测试模式 |
| `upload_failed` / `download_failed` / `tool_failed` / `internal` | 其他失败 | 显示 detail，提供“查看日志” |

Save Swap 一次多个（POST /api/swap_many，0.4.6，任务 kind 为 patch）：body {"pairs": [{"source", "slot"}]}，1 到 3 对，每个槽位只能出现一次；开始前全部检查（错误码 bad_slot / bad_request），然后逐个按 /api/swap 的做法换入，已经是同一个游戏的槽位跳过（no_change）。换好的都留在传输库里，一次上传全部送出。

Save Doctor（0.5.5，Trial，“Fix your save”）：POST /api/doctor body {"slot"}，读这个槽位（改过的槽位读准备好的文件，否则读下载的原文件），不改任何东西，返回 {ok, size, room, problems[], count, tips, fixable, missions, missionsKnown, trackerRemoval, stuck[], slot, prepared, trial}。problems 每条有 id（story:<套>:<角色 0/1>、watch:<角色>、tracker:<8 位十六进制> 或 tracker:g<guid>、size）、kind（story / watch / tracker / size）、level（problem 或 tip）、fix（能不能修）、auto（Fix all 会不会修）。手表只是提示（tip），不在 Fix all 里。POST /api/doctor_fix body {"slot", "ids": [...]}（1 到 100 个 scan 给的 id）开始一个 patch 任务，返回 {job}：只改清单段和车辆段，改完逐字节检查，结果留在传输库里等上传，changes 记一条 {kind: "doctor"}。错误码：bad_slot、doctor_stale（id 不对或已经不在）、no_change（没有要改的）、save_too_big、save_layout_changed / save_verify_failed。

Community saves（0.5.5，Trial，“Share and get saves”）：编辑器向 Astra XO 的桥（127.0.0.1，POST /community/pass，Astra XO 1.6.42 起）要一张 30 分钟的通行证（只对服务器的 /api/community/* 有效；Astra XO 的登录令牌不离开 Astra XO），然后自己调用服务器。页面只调用本机引擎：
- POST /api/comm_list {sort: new|top|best|mine, q, offset} → {items[], more, me {id, name, admin}}。每个 item：id（12 位十六进制）、title、body、tags[]、info {v, mission, progress, size, summary}、size、sha256、photos（0–4）、checked、downloads、ups、downs、vote（up|down|空）、comments（评论数）、author、created_at、mine、got（管理员另有 hidden、reports、real {ups, downs}：真实的拇指数）。
- POST /api/comm_card {source}（Save Swap 列表的 id）→ {id, user, subtitle, file, size, info, doctor}：要分享的卡片和 Save Doctor 的检查（不改任何东西）。
- POST /api/comm_photo {data: base64 WebP}（页面先缩小：最长边 1600 px，500 KB 以内，canvas 转 WebP 去掉 EXIF）→ {stem}（16 位十六进制）；预览走 GET /pic/d/<stem>.webp。
- POST /api/comm_share {source, title, body, tags[], fix, photos[stem]} → {id, checked}。只发游戏文件（不发 sce_sys，不发 PSN 名字）；fix 为 true 时只在内存里用 Save Doctor 修好再发，本机的存档不改。
- POST /api/comm_get {item: {id, sha256, size, title, info}, slot} → {job}（patch 任务）：下载、核对 sha256 和大小、确认是 GTA VI 存档，放进 Save Swap 文件夹库（community-<id>），再像 Save Swap 一样换进这个槽位；之后照常上传（次数照常算），“恢复原档”可以换回。
- 帖子（Discord 式 thread）：POST /api/comm_vote {id, vote: up|down|none} → {ups, downs, vote}（none 收回自己的拇指；页面先显示，服务器拒绝就退回）。POST /api/comm_comments {id, offset} → {items[], more, count}，每条评论：n、author、body、created_at、op（分享者本人写的，名字旁显示星形 OP）、mine、admin。POST /api/comm_comment {id, body}（1–500 字）→ {comment, count}。POST /api/comm_comment_del {id, n}（自己的评论，管理员可删任何评论）→ {count}。
- POST /api/comm_report {id, why}、/api/comm_delete {id}（自己的或管理员）。管理员：POST /api/comm_votes {id, ups, downs}（0–1000000 的整数，设定大家看到的拇指数）→ {ups, downs}；POST /api/comm_moderate {id, action: hide|show}（隐藏，以后再放上）→ {hidden}。
- 照片：GET /pic/k/<id>_<0-3>.webp（缓存在本机）。
错误码：comm_old_loader（Astra XO 太旧或不是从 Astra XO 打开）、comm_offline、comm_not_ready（服务器还没开）、comm_banned、comm_expired、comm_too_many_shares（每天 5 个）、comm_too_many_gets（每小时 30 个）、comm_too_many_comments（每小时 20 条）、comm_bad_comment（空评论）、comm_comment_gone（评论已删）、comm_already（detail 是那个存档的 id，页面打开它）、comm_gone、comm_bad_title、comm_bad_photo、comm_bad_file、comm_not_yours、comm_own、comm_bad_answer、comm_fix_failed、saves_off、saves_signin。

Save Swap（POST /api/swap，任务 kind 为 patch）从 0.3.2 起：来源存档的 JSON 逐字节放进槽位，JSON 后面的字节换成游戏写的 2–17 个零字节（补到 16 字节边界），用 money._load + money._rebuild、不做任何修改，和每次修改的写法一样。本来就是这样结尾的存档逐字节不变；改了结尾时“查看详情”里记一行 save swap: end of the save set as the game writes it, …。

存档的结尾（0.3.2）：JSON 文档在最后一段后面紧跟 4 个字节 ]\r\n} 结束（游戏写的存档都是这样，本机所有存档也都是），后面只有零字节。这 4 个字节不对的存档（被截断，或结尾损坏）由 money._load 当作存档结构对不上拒收（layout_changed），以前它会被读进来，改完写出一个游戏读不了的文件。下载解密后这样的槽位显示为锁定（slots[].locked 为 true，不能改），解锁时按“还是加密的”处理，GarlicSaves 一共试 3 次，有一次拿到好的就照常可改；对这样的存档改金额（/api/patch）、列衣柜（/api/wardrobe_list）都报 `save_layout_changed`，detail 为空，什么都不写、不导入；Save Swap 列表照样列出它（没有完成度和存档时间），选它当来源时报 save_unreadable（0.3.2 复查起；detail 写 SaveError: layout_changed），什么都不导入；从文件夹加入 Save Swap 时跳过它，“查看详情”里记一行 … is not a save this editor can read (SaveError('layout_changed')), skipped。

上传扣不扣次数（0.3.2，只在 Astra XO 里的用户版；店主版和 Astra XO 之外的编辑器不限次数，什么都不查）：看这次上传要发出去的字节，不再看槽位有没有标成已修改。要发出去的每个存档文件（dt_metadata 选出、dt_source 读取的那些）都和这次下载时 PS5 发来的原文件逐字节相同（SHA-256），上传才免费；其余一律先扣一次再发。0.3.1 只看槽位标记，所以“恢复原档”之后手动把改过的存档复制进传输库，也能免费传回。PS5 发来的原文件在下载完成时记下：本次运行记在内存里，同时写进会话文件夹的 originals.json，供重启后用；0.3.2 之前下载的会话用 orig\ 里的副本（“恢复原档”导入的就是它们），而且要和 pristine\ 里的副本一致。免费上传时，dt_source 在发出每个存档之前把它的文件逐个读进来再核对一次（环境变量 DT_EXPECT_SHA256，按 PS5 路径给出允许发的文件和 SHA-256），只发核对过的那份：按下上传之后才被换掉的文件不会发出去，任务以 upload_changed 结束。算不出要发哪些文件时（dt_metadata 同样会失败，什么都发不出去），按 0.3.1 的规则看有没有标成已修改的槽位，免费时什么文件都不许发。“查看详情”里记一行原因，例如 free upload: all 6 save files are the PS5's own files of this download，或 upload check: not the PS5's own file of this download: sdimg_SAVEDATAPlayer；这时扣次数的说明是 1 save: not the PS5's own file。电脑上的文件都可以被电脑的使用者改动：同一次运行里，对照的是编辑器自己内存里的记录；重启之后，对照的是会话文件夹里的记录。

0.3.2 复查：店主版和 Astra XO 之外的编辑器下载时不记这些（不算 SHA-256、不写 originals.json，“查看详情”里也没有 noted the PS5's own files of this download 那一行）；这样的会话以后在用户版里打开，按 0.3.2 之前的会话处理。“恢复原档”按内容放回（见 POST /api/restore），所以 upload_changed 之后，或某次修改导入到一半失败之后，先“恢复原档”再上传就又免费。历史记录（数据目录的 history.jsonl，History 页）：用户版里 restored（页面显示 Originals restored）只在这次上传免费时为 true，另记 paid（这次上传是否扣了一次）和 notOwn（不是 PS5 原文件、又不是在编辑器里改的那些文件名，最多 8 个）；免费时 slots 为空。以前扣了一次的上传也可能记成 Originals restored。店主版和 Astra XO 之外照旧按标成已修改的槽位记，没有 paid 和 notOwn。

传输进程（`--mod` 子进程）随引擎一起结束（Windows 作业对象、引擎看门狗、stdin 结束）。它们的启动、结束和清理记在数据目录的 `logs\helpers.log`（pid、模块名、端口和退出码；出错退出时还有出错的文件名、行号和错误类型）；引擎自己出错退出时写 `logs\engine-crash.log`。这两个文件里，错误信息中的文件夹路径、PS5 路径、主机和账号编号以及 Windows 用户名都换成占位符，完整的错误只经管道交给引擎。

每次向 GarlicSaves 要 PS5 传输密钥，`logs\keys.log` 记一行：结果（ok、failed: 原因、cancelled: PS5 gave up）、用时、建了几个 GarlicSaves 任务（结束时还没回音的建任务请求另记为 (+1 asked)，GarlicSaves 之后可能还会建出来）、有没有另发第二个（hedge sent、hedge asked 即已发出还没回音、hedge tried, no job、hedge no）、第一个任务排队多久，例如 key ok | 23.4 s | jobs 2 | hedge sent | queued 3.1 s。0.3.2 起每个建任务请求的回音一到就算进这一行：建出的任务当场计数，没建出任务的第二个请求当场记 hedge tried, no job。以前被拒（429）的第二个请求要等它的 Retry-After 等完才记成 tried，这期间拿到了密钥的话，这一行写 hedge asked（好像请求还没回音）还是 hedge tried, no job，要看哪个线程先跑。没有 GarlicSaves 密钥时不要传输密钥，也就不记这一行。第二个任务只在志愿主机已接手第一个（状态 running）却 12 秒还没出密钥时才发，真正发出前再查一次：第一个任务已完成、又回到排队，或刚被另一台主机重新接手时不发；任务还在 GarlicSaves 排队（queued）时不发；GarlicSaves 60 秒内拒绝过新任务时，除每次的第一个任务外不发新任务，要是这段时间一直持续到 PS5 不再等，而手上也没有还在跑的任务，就立刻结束（rate limited）。查询任务状态被限流（429）时最多等 5 秒，截止前 3 秒内不再等，好让已完成的任务还能取回密钥。不记密钥、握手值、worker key 或账号名。每个日志文件超过 1 MB 时改名为 .1 再重新写。

## 没有 GarlicSaves 密钥（0.3.2）

每台电脑要有自己的 GarlicSaves 密钥：数据目录 config.json 的 workerKey，用「登录 GarlicSaves」拿到（POST /api/garlic_login：浏览器打开 garlicsaves.com，在那里批准页面上显示的代码），或粘贴已有的密钥（POST /api/garlic_key：GarlicSaves 先验一次）。0.3.2 起不再有共用密钥：以前没有自己密钥的电脑改用 GarlicTransfer 内置的公共密钥，GarlicSaves 从 2026-11-26 起拒绝这个密钥，这样的电脑要等很久才失败，报错也让人看不懂。现在没有密钥时：

- 要用 PS5 会话密钥的操作一开始就拒绝，错误码 `no_key`。配对（/api/pair）、下载（/api/download）、刷新用户列表（/api/refresh_users）、上传（/api/upload）是任务错误：POST 照常返回 `{"job": n}`，GET /api/state 里 job.status 为 error、job.error.code 为 no_key（和 not_paired、saves_* 一样）。切换账号（/api/account）直接返回 HTTP 409 `{"error":"no_key","detail":"…"}`（和 bad_account 一样），在看是哪个账号之前就拒绝。拒绝之前什么都不做：用户版不扣次数（hold_save 不运行），不启动传输进程，不开密钥中转，不问 GarlicSaves，不写文件。
- 其他会把密钥发给 GarlicSaves 的调用（解锁、加密、新任务、任务状态和结果、PS5 传输密钥）都马上失败（garlic.GarlicNoKey，任务错误码 no_key）：不调用 curl，不等，不写 keys.log。所以改金额（/api/patch）和 Save Swap（/api/swap）不预先拒绝，在本机改完后到加密这一步（stage encrypting）以 no_key 结束，传输库不变；从文件夹加入 Save Swap（/api/swap_folder）只有解密过的存档、或以前解锁过（有缓存）的存档时照常加入，有 PS5 存档镜像要找 GarlicSaves 解锁时以 no_key 结束。
- 密钥中转（传输进程向它要 PS5 传输密钥的本机端口）没有密钥时收到 32 字节就关掉连接、一个字节也不回，传输进程马上以 connection closed after 0/40 bytes 失败，不再等最多 180 秒；“查看详情”里记一行 key derive failed: GarlicNoKey(…)。有了上面的预先拒绝，正常情况下传输进程根本不会启动，这只是最后一道保险。
- 不用密钥的照旧：历史、健康检查、/api/network、/api/garlic_site、/api/garlic_login、/api/garlic_key、搜索和选择 PS5、恢复原档（只在本机把原档放回传输库）。健康检查的 GarlicSaves key 一项：status 为 fail，detail 为 No GarlicSaves key on this PC yet. Pairing, downloads and uploads need one (free, once per PC).，fix 为 Click “Log in to GarlicSaves” and approve the code in the browser page that opens. Already have a key? Paste it in the GarlicSaves card.（页面在这一项旁边放「Log in to GarlicSaves」按钮）。有密钥、或密钥被 GarlicSaves 拒绝时这一项和以前一样。
- 密钥一保存（登录的轮询拿到它，或 /api/garlic_key 验过）马上生效，不用重启：state.garlic.hasKey 变成 true，之后的配对、下载、上传和已经开着的密钥中转都用这把密钥。
- 有密钥的电脑（店主的）一切照旧：同样的请求、同样的 curl 命令行、同样的日志行。

state.garlic：`{"hasKey": false, "login": {"status": null | "pending" | "done" | "error", "code": "WDJB-MJHT" | null, "url": "https://garlicsaves.com/…" | null, "error": "…" | null}}`。hasKey 看的是 config.json 的 workerKey。

0.8.7 换新密钥：已有密钥时也可以 POST /api/garlic_login（页面左栏的 Get a new key，例如 GarlicSaves 账号升级为 priority 之后）。新密钥到手之前一直用旧密钥；有任务在运行时，等任务结束才换。POST /api/garlic_login_cancel（Keep my old key，手机页面不可用）：停止等待或收起失败的登录，密钥不变。有任务在运行时 /api/garlic_key 以 HTTP 409 busy 拒绝更换。state.garlic.login.replaced：null（之前没有密钥）| "new" | "same"（GarlicSaves 又给了同一把）。login.approved：新密钥已经批准，等正在运行的任务结束后启用。config.json 一步写成：写失败时旧密钥原样保留。

登录等待确认时（state.garlic.login.status 为 pending）再 POST /api/garlic_login（0.3.2 复查）：不向 GarlicSaves 要新代码，只在浏览器里再打开同一个代码页面，返回最新 state；代码页面不在 garlicsaves.com 上时什么都不打开。页面上的“重新打开页面”按钮用它：Astra XO 放编辑器页面的 iframe 没有 allow-popups，页面里的链接打不开新窗口。登录请求被拒绝时（HTTP 409，例如 login_failed，或请求出错），页面在 GarlicSaves 密钥卡片上写“登录没有完成”和原因，再给登录和粘贴密钥两条路；电脑上已经有密钥（被 GarlicSaves 拒绝，key_rejected 的恢复按钮或健康检查那一项的按钮）时也一样。
