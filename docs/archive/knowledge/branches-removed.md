# شاخه‌های اضافهٔ مبدأ: فهرست حذف و راه برگرداندن

صاحب محصول در ۲۰۲۶-۱۲-۰۲ خواست همهٔ شاخه‌های اضافه پاک شوند و سه PR رهاشدهٔ Copilot بسته شوند. **می‌مانند:** `main`، `claude/project-thread-6dx0vn` (استقرار Render) و `claude/project-thread-a5z8yr` (همین PR سند).

## پیش از حذف چه وارسی شد

- `claude/section-identity`: بخش «هویت بخش‌ها» عیناً در `docs/current/product/product-scope.md` روی main هست.
- `claude/project-thread-cn8k8x`: ویرگول فارسی به‌جای نقطهٔ میانی در `contextMarkdown`، `globalSearch` و `demoData`، و تست زبان برای `src/core`، همه روی main هست.
- `claude/project-thread-5aq9tx`: `mergeable()` (قبل/بعد در جا برای ویرایش کوچک) روی main هست؛ بقیهٔ کامیت‌هایش از شاخهٔ `6dx0vn` آمده‌اند که با #128 و #130 به main رسید.
- #107: فقط یک فایل نمونهٔ Copilot. #109 و #110: هر بند منطقی‌شان با روش خودمان در #112 و #113 آمد یا با دلیل رد شد (مثلاً 7.5: هر دو راه‌انداز پایگاه `undefined` را NULL می‌کنند).
- شاخه‌های کهنهٔ دیگر بی‌PR: محتوای هم‌ارزشان در PRهای ادغام‌شده هست (`decision-index.md`، `inventory.md`).

نتیجه: هیچ دانش یا کدی که فقط در این شاخه‌ها باشد پیدا نشد.

## راه برگرداندن

هر شاخه‌ای که PR دارد، برای همیشه از راه PR برمی‌گردد: صفحهٔ PR ← «Restore branch»، یا:

```sh
git fetch origin pull/<N>/head && git push origin FETCH_HEAD:refs/heads/<branch>
```

شاخه‌های بی‌PR (12 تا) فقط با SHA برمی‌گردند، تا وقتی GitHub شیءهای بی‌ارجاع را پاک نکرده است:

```sh
git fetch origin <SHA> && git push origin <SHA>:refs/heads/<branch>
```

## فهرست (127 شاخه)

| شاخه | SHA سر شاخه | PR |
| --- | --- | --- |
| `alireza` | `86f0d8a87d994b98cc1847d269d17ea22f62fe55` | — |
| `claude/brave-knuth-d4dd2f` | `443c9db2c041da515497fc322066e02287932005` | #30، #48 |
| `claude/canvas-corridors-b9` | `eaa67b83d1a59f737f562f7918f568edf5677350` | #161 |
| `claude/canvas-weekly-onboarding` | `8bab43dbb86df4c27cea68190e0222f58bc87206` | — |
| `claude/canvas-world-class` | `426f1b4108706f6e2ac89f99d0b34038e4b6d050` | #38، #39 |
| `claude/compare-truth` | `666cec1c673da34655dad6cfb7aa7948c5e01f14` | #34 |
| `claude/context-as-ui-audit-fixes` | `7b6e7552c76b291689330629db4a642426bb3fce` | #7 |
| `claude/demo-workspace` | `4b55515a93d9124ebb71b23ffefdd93d0cd30e94` | #14 |
| `claude/diff-order-map` | `2c9d7c8a51bdffc042e2403df49834a29b76a2c9` | — |
| `claude/doc-import` | `a7c5f8718f9a347524f2bf97e58ee56c78e89f94` | #45 |
| `claude/entry-and-answer-mapping` | `bd4699bd926c7abfce3cdf1c0a4acc8c3a2cc819` | #35 |
| `claude/gemini-lock-drafts` | `aed40efe9a944e97d154b84c1019db672487cc37` | #74 |
| `claude/great-goldberg-lyjdk4` | `3a6641d9bcff60b77747f268be657e574baadfbf` | #1، #2، #3، #4، #5، #6، #8، #9، #10، #11، #12، #13، #15، #16، #17، #18، #19، #20، #21، #22، #23، #24، #25، #26، #27، #28، #29 |
| `claude/hide-internal-ai` | `ca0554f8692f6b8edce3f5413b5f3b47b77948c1` | #44 |
| `claude/intelligence-layer` | `538a8e60418e93203cdb2e47337ac5d8a32fcce7` | #43 |
| `claude/life-sample-owner` | `6e97ed4c836822583160cf96dc08e5980b7cf6bc` | #81 |
| `claude/mabda-p1-p5-review` | `6b8d1a2b69d006501ef9b5ab9326127b70964e44` | #40 |
| `claude/note-409-draft` | `c0496946c22d76fc749f2fd00eb3059b312bdce9` | #105 |
| `claude/product-scope` | `1539153318efa1bc2cab499c52c016ad5886ee1b` | #90 |
| `claude/project-thread-08jqqk` | `9ee9eae407f99ee14516b1e3a4be4c360b905c5d` | #95 |
| `claude/project-thread-0iz7f1` | `8d4f9316afe1060b5ba2674a4fa2a6496e3e2333` | #137 |
| `claude/project-thread-0iz7f1-phone` | `761a693ba6e723f8c16896be0e460f7fb09ef198` | #138 |
| `claude/project-thread-11xj98` | `22b9b9bfa1cb5d4adb524389185146fd530b1ece` | #150 |
| `claude/project-thread-122qwb` | `c1e372abc964c5b08d8ddf085868fc190b83421f` | #73 |
| `claude/project-thread-28xwv9` | `02b46a3e00641fd6308461560cddcc83aaff0f39` | #133، #136 |
| `claude/project-thread-2orc85` | `7665fa1b8e5fc69de2dfea233e8c2a9c916022c3` | #153، #155 |
| `claude/project-thread-2rahop` | `8b7490cd17c3340b3d34110f69a444cf990d4e20` | #143 |
| `claude/project-thread-367zkn` | `bc884ec85b5328958c23950d3c46bb7da8d7637f` | #101 |
| `claude/project-thread-3tbq9n` | `66ceba76b75402178d5099aa376937fc6ea7b2b8` | #121 |
| `claude/project-thread-3u9ivc` | `b2093351a8cdff68c980a2a5271f00a284f1a267` | #169 |
| `claude/project-thread-43wjqp` | `ca224985f9bfa16fb6fb16762988bdf76039b9b2` | #183 |
| `claude/project-thread-5aq9tx` | `5faef956f9cfe298b67bce505633ce4fd21201df` | — |
| `claude/project-thread-5gawhb` | `af362b7c6343dcd9a64f64e0d7232840270abb64` | #55 |
| `claude/project-thread-5ioyru` | `f4d9f74f7d4652ee861f69e4d1f5230abfa2cdd0` | #68 |
| `claude/project-thread-5p343o` | `a391e85137d3c502a7723364c23c217e46600cfa` | #91 |
| `claude/project-thread-5qkti0` | `b92c60579c2c12458559f71fdef446b4482d46de` | #78 |
| `claude/project-thread-8sivjv` | `80af49abbe70037f6d9a3b1aa7509e010610903c` | #122 |
| `claude/project-thread-8yw8ur` | `bb1291a722c698471595b2cf7a03e3bd2344a5c0` | #52 |
| `claude/project-thread-9h1tgk` | `fba522506fd156e63b4cc4ad3415d585f46be91c` | #63، #64، #65 |
| `claude/project-thread-9ufcj2` | `92e4babd08395d329ef3053710a53bdb9396cb48` | #185 |
| `claude/project-thread-afdf1q` | `d9ff0e4bc9f06b39d634726c21422b6fc18f0110` | #125، #126 |
| `claude/project-thread-auo77u` | `3b07b1ee0cd352128b422c5884256ff4d376b97c` | #117 |
| `claude/project-thread-b0k66c` | `94ef0af9e7f996ba9825f41141c7756fdd5d0682` | #59، #60، #61، #62 |
| `claude/project-thread-b72pat` | `b7103710014c0184260bfd493ab8d16807181854` | #170 |
| `claude/project-thread-b90hb4` | `065324907c2bd2bb1f519d72c2ff45f6369b8a50` | #118 |
| `claude/project-thread-bmhjdd` | `f3d2a33899d2729074f4c9a096017140ca4c2807` | #127 |
| `claude/project-thread-bzanng` | `70e14eda3188aff011dbaba81c673e0528f152a5` | #162 |
| `claude/project-thread-chonhg` | `c4009a80ce3b29640409411736806a5ec3fbd5fd` | #75، #76، #77، #79، #80، #86 |
| `claude/project-thread-cizs0r` | `760ec4256447f8bf3efd8734a83fb89932d66092` | #134 |
| `claude/project-thread-cn8k8x` | `a490fed723a1b901962cdc195de8ce0d78243dd8` | — |
| `claude/project-thread-cssrz7` | `4c2ee04f041881a7d4799dc2a949e7cb823cb3bf` | #166 |
| `claude/project-thread-d311xk` | `0753a6301f3010e6400766934f5e00952bf913ed` | #106 |
| `claude/project-thread-dgn68j` | `7c2a35f060924b1f78eeeb5ce3a75bb66a74bb14` | #160، #165، #167 |
| `claude/project-thread-dsg3f9` | `ac51f080a5a6057fec6da6ac830ac5768f56cb3d` | #66 |
| `claude/project-thread-eplb7v` | `75aa844d9215af27ab793740f6a15d3f6bc0959c` | #135 |
| `claude/project-thread-erv9t2` | `a4b0f74f81b40bb7b2daf7c57f45cb62432dba0d` | #115 |
| `claude/project-thread-f17i25` | `92482ed12e31c1fd987a8b37e79941dc884d71dd` | #184 |
| `claude/project-thread-fez32g` | `0d5c599579ca0a88a5c89cec1c98815b622ab522` | #164 |
| `claude/project-thread-flarql` | `4e1208d51edbb38143306e7a33225a0555bdbeb8` | #171 |
| `claude/project-thread-fph6tt` | `99936b636aac73377236bfe3ef7c41785250ac57` | #119، #120 |
| `claude/project-thread-g4x6hf` | `7b373dd034342afae0188a6b04fb0dc2731fa873` | #96 |
| `claude/project-thread-g4x6hf-audit` | `2f101b111d96f2b3351b2c06608861eb54b4c8cb` | #97 |
| `claude/project-thread-g4x6hf-scrubber` | `cccfc9d8cfbb11c4f16544364210277ab6ea5d25` | #98 |
| `claude/project-thread-gh0k9b` | `b67d697879f685b83f7593a91af75d4894ffa008` | #124 |
| `claude/project-thread-glp0ye` | `116be76a1dda4246213ba310333172ce63ae1ba9` | #142 |
| `claude/project-thread-gpcw41` | `4df410d464ca15e4ec83a907908c954917555011` | #82 |
| `claude/project-thread-gtlnv2` | `6f52be1bd6f22ecb14d1cdf824f1e632a8210a0e` | #181 |
| `claude/project-thread-hmw1kw` | `0be8cc87ce3fad55b6c973a9db4fc335fbb8b047` | #172، #173 |
| `claude/project-thread-htvpsd` | `6c9fee88192e9da4d9caa1e1c2c9d5495161616d` | #158 |
| `claude/project-thread-hv9cdg` | `748fbc45e0db5e5d4cf0815cfcbf0033c0202c31` | #83 |
| `claude/project-thread-i4qine` | `53dc2186e835a90ae63d9d7bc056bcaa9f2c3d60` | #168 |
| `claude/project-thread-is01of` | `2a28f32c4e1ed483a660ca65f5751433edfcf359` | #180 |
| `claude/project-thread-j5t3ka` | `a4d9a7cd2636fbb0223141f28b22dcf59cd2db3d` | #69، #70 |
| `claude/project-thread-k2w4fj` | `50f6c97a302060264fd76646bac011982bc1ecd2` | #149 |
| `claude/project-thread-l4z158` | `6447f05dae869068f28d0d3eef64b32558bf8a6c` | #176 |
| `claude/project-thread-l8q653` | `ef31018368191f99549504efb166843066da333d` | #174، #178 |
| `claude/project-thread-lkos3f` | `f68053d37a856c2667a287cce6df8eb1a6b34ad5` | #112 |
| `claude/project-thread-loiiqb` | `81ddae6cabb72346fd47089614b7759aa308d5dc` | #159 |
| `claude/project-thread-ltif5w` | `089ad8d69780cd4934c70e619378f84db2c8434c` | #129 |
| `claude/project-thread-mndhbe` | `3660b5b59f2156e50e798268df096ba067dfa754` | #175 |
| `claude/project-thread-mzhapt` | `1a870358e3d9cebec44394b2e679d994da6ce5b7` | #139، #141 |
| `claude/project-thread-nexg1j` | `9b6de92a882354678b7154f29713be5ee9bef366` | #156 |
| `claude/project-thread-nwwrxo` | `ea5896d3c3c54c3d5e2ca6403b76bac2141a38e7` | #144 |
| `claude/project-thread-o5vkia` | `b7e87c9142925a07547fcb585e7fe64defaa0170` | #87 |
| `claude/project-thread-oassn6` | `8e6f01e9eda18934666739bc617675b32b1e7585` | #92، #93، #94 |
| `claude/project-thread-qjv1f8` | `ff5a4a98b8fbebc0c5ee3f9698ce22462f362a57` | #84، #85 |
| `claude/project-thread-r182w7` | `0ca77dc9f599457c8e83cbc44bc3eb4ed1afcce7` | #104 |
| `claude/project-thread-rusfww` | `4cde21e648e7846b198cdbd1f3d993665f01d24c` | #131، #132 |
| `claude/project-thread-s9wtir` | `0375d47929b5c4b24ba15ba3c7810ff114a1b684` | #113، #114 |
| `claude/project-thread-sh92ed` | `c2ddc735f553797f8ffe75581918efe35d5eebab` | #99 |
| `claude/project-thread-sh92ed-r2` | `99f11a3481b0fe3745b48e17c8d55286205cfc88` | #100 |
| `claude/project-thread-stq55t` | `2850159e22ff0382c1465e02ce4054a38f57dda6` | #154 |
| `claude/project-thread-sxmkr6` | `5dacfbcbe0d12244f4508371fdbf0904e66a2467` | #71، #72 |
| `claude/project-thread-tq928e` | `a9ca9f1c8505131cf953cf7afb03c775d4d92dac` | #163 |
| `claude/project-thread-v4r5wi` | `2be2f6b228deb9a6a9a046f8986a2933db17260d` | #140 |
| `claude/project-thread-vcnokd` | `37bc5a01b219be299f533d78c5e9d4fc0f45976d` | #177 |
| `claude/project-thread-vusem5` | `369724f134945feb9aa039df3283989f6ed4cd27` | #151، #152 |
| `claude/project-thread-w7j4ah` | `0c885c38cc40d1bd3ed6f410ce328d575e9aa879` | #67 |
| `claude/project-thread-w8elhf` | `81c89af4aa30002624d3ceb769d5eda0d6348a6e` | #130 |
| `claude/project-thread-wh9ufb` | `d3fc6fec60029f5a2008f8a7dd214d8ee2a32bb1` | #179 |
| `claude/project-thread-wv8pdb` | `7f0607a4e3a8a7d8b99d250fed286c4bc7612b0c` | #123 |
| `claude/project-thread-xff5a5` | `8b8b52672e49ea27b71fa56318b1ca22e0c3dda5` | #51، #53، #54، #56، #57، #58 |
| `claude/project-thread-xsayoe` | `68e2945f2088fcb2f3a3575285c2efd1ec06a0c5` | #157 |
| `claude/project-thread-y1208u` | `7af4346b31c7e371e74aab2a551fd3139bbd596d` | #102، #103 |
| `claude/project-thread-y13avd` | `cd7c04b146860f2f68c06158ac9943fd22149aa3` | #116 |
| `claude/project-thread-ylc5a4` | `57574dd58c2a93e636696c3d1dfe07a60dd78551` | #145، #146، #147، #148 |
| `claude/project-thread-zv9sid` | `fe5e2f083252ad20e571a46754e8550ee7116406` | #182 |
| `claude/quick-capture` | `582fe8711d0bca66bd7703f303ae67e5758fcfdb` | #47 |
| `claude/section-identity` | `ca5559486d15f23cc3f3531e8a0a90eec077d45c` | — |
| `claude/spine-changes-graph` | `37e128b0b6d864ad3afadca28db5069f79174b27` | — |
| `claude/split-appview-components` | `93f2f8139d7448e85a1dbc030bbfdbd4422bea4b` | — |
| `claude/split-repo-routes-app` | `688ba05c4d416082ee758d8c846658102e6f27db` | #42 |
| `claude/terms-scope-later` | `6195717bfb19e59140a510176b452f1d54f106b3` | #36، #37 |
| `claude/thought-integrity-architecture` | `6534545dbda898d85196c098222a4472cd8c0b7e` | #41 |
| `claude/thought-targets-decision-options` | `34136aa2168fd57180cd371cf72a0db5c7ea75f5` | #33 |
| `claude/tokens-eol` | `16f1b40c2641d3600c205712ea6f86988a041bfa` | #89 |
| `claude/tokens-sync` | `88e5d75fdf6e33a52740d0fcb13d827bb4dbeeaf` | #88 |
| `claude/unified-search` | `7904729cb52c62d71a82d58d59da947838db221f` | #46 |
| `claude/ux-batch-focus-sidebar` | `0620bb8c05ecd473b7315a54bfdfb32a0cb64419` | #31، #32 |
| `claude/ux-ds-brief` | `23299e55afdba14274a803f00ea97205e6466aa5` | #49، #50 |
| `copilot-pretest-hardening-1b-good-328d8d4` | `b15052f5e92757c01ccfc4183a53e7f571b710aa` | — |
| `copilot/pretest-hardening-1b` | `98783eeb55e0c3d1e948f0a4b2cabf70dca7b241` | #109 |
| `copilot/pretest-hardening-rebuild` | `e39fc95cd7ed560a5cbefac7200ec0e62d40df94` | #110 |
| `copilot/sample-pr` | `aad1da4082c210565aabc01ee0e0c6b01d9157a6` | #107 |
| `copilot/supersede-fix-clean` | `e39fc95cd7ed560a5cbefac7200ec0e62d40df94` | — |
| `fix/p0-core01-dbpg01` | `0d8473aae50bb4eac86c6bed93a2f029f2597a04` | — |
| `revert-pr-106-clarity` | `9131adf0de338613b5a5825d40081f2efd0747b1` | — |

## دستور حذف (روی رایانهٔ صاحب مخزن، با `gh` واردشده)

```sh
for n in 107 109 110; do gh pr close $n -R SAMANYOUSEFI31/mabda -c "رهاشده؛ محتوای منطقی در #112 و #113 آمد."; done
cd <پوشهٔ mabda> && for b in \
  alireza \
  claude/brave-knuth-d4dd2f \
  claude/canvas-corridors-b9 \
  claude/canvas-weekly-onboarding \
  claude/canvas-world-class \
  claude/compare-truth \
  claude/context-as-ui-audit-fixes \
  claude/demo-workspace \
  claude/diff-order-map \
  claude/doc-import \
  claude/entry-and-answer-mapping \
  claude/gemini-lock-drafts \
  claude/great-goldberg-lyjdk4 \
  claude/hide-internal-ai \
  claude/intelligence-layer \
  claude/life-sample-owner \
  claude/mabda-p1-p5-review \
  claude/note-409-draft \
  claude/product-scope \
  claude/project-thread-08jqqk \
  claude/project-thread-0iz7f1 \
  claude/project-thread-0iz7f1-phone \
  claude/project-thread-11xj98 \
  claude/project-thread-122qwb \
  claude/project-thread-28xwv9 \
  claude/project-thread-2orc85 \
  claude/project-thread-2rahop \
  claude/project-thread-367zkn \
  claude/project-thread-3tbq9n \
  claude/project-thread-3u9ivc \
  claude/project-thread-43wjqp \
  claude/project-thread-5aq9tx \
  claude/project-thread-5gawhb \
  claude/project-thread-5ioyru \
  claude/project-thread-5p343o \
  claude/project-thread-5qkti0 \
  claude/project-thread-8sivjv \
  claude/project-thread-8yw8ur \
  claude/project-thread-9h1tgk \
  claude/project-thread-9ufcj2 \
  claude/project-thread-afdf1q \
  claude/project-thread-auo77u \
  claude/project-thread-b0k66c \
  claude/project-thread-b72pat \
  claude/project-thread-b90hb4 \
  claude/project-thread-bmhjdd \
  claude/project-thread-bzanng \
  claude/project-thread-chonhg \
  claude/project-thread-cizs0r \
  claude/project-thread-cn8k8x \
  claude/project-thread-cssrz7 \
  claude/project-thread-d311xk \
  claude/project-thread-dgn68j \
  claude/project-thread-dsg3f9 \
  claude/project-thread-eplb7v \
  claude/project-thread-erv9t2 \
  claude/project-thread-f17i25 \
  claude/project-thread-fez32g \
  claude/project-thread-flarql \
  claude/project-thread-fph6tt \
  claude/project-thread-g4x6hf \
  claude/project-thread-g4x6hf-audit \
  claude/project-thread-g4x6hf-scrubber \
  claude/project-thread-gh0k9b \
  claude/project-thread-glp0ye \
  claude/project-thread-gpcw41 \
  claude/project-thread-gtlnv2 \
  claude/project-thread-hmw1kw \
  claude/project-thread-htvpsd \
  claude/project-thread-hv9cdg \
  claude/project-thread-i4qine \
  claude/project-thread-is01of \
  claude/project-thread-j5t3ka \
  claude/project-thread-k2w4fj \
  claude/project-thread-l4z158 \
  claude/project-thread-l8q653 \
  claude/project-thread-lkos3f \
  claude/project-thread-loiiqb \
  claude/project-thread-ltif5w \
  claude/project-thread-mndhbe \
  claude/project-thread-mzhapt \
  claude/project-thread-nexg1j \
  claude/project-thread-nwwrxo \
  claude/project-thread-o5vkia \
  claude/project-thread-oassn6 \
  claude/project-thread-qjv1f8 \
  claude/project-thread-r182w7 \
  claude/project-thread-rusfww \
  claude/project-thread-s9wtir \
  claude/project-thread-sh92ed \
  claude/project-thread-sh92ed-r2 \
  claude/project-thread-stq55t \
  claude/project-thread-sxmkr6 \
  claude/project-thread-tq928e \
  claude/project-thread-v4r5wi \
  claude/project-thread-vcnokd \
  claude/project-thread-vusem5 \
  claude/project-thread-w7j4ah \
  claude/project-thread-w8elhf \
  claude/project-thread-wh9ufb \
  claude/project-thread-wv8pdb \
  claude/project-thread-xff5a5 \
  claude/project-thread-xsayoe \
  claude/project-thread-y1208u \
  claude/project-thread-y13avd \
  claude/project-thread-ylc5a4 \
  claude/project-thread-zv9sid \
  claude/quick-capture \
  claude/section-identity \
  claude/spine-changes-graph \
  claude/split-appview-components \
  claude/split-repo-routes-app \
  claude/terms-scope-later \
  claude/thought-integrity-architecture \
  claude/thought-targets-decision-options \
  claude/tokens-eol \
  claude/tokens-sync \
  claude/unified-search \
  claude/ux-batch-focus-sidebar \
  claude/ux-ds-brief \
  copilot-pretest-hardening-1b-good-328d8d4 \
  copilot/pretest-hardening-1b \
  copilot/pretest-hardening-rebuild \
  copilot/sample-pr \
  copilot/supersede-fix-clean \
  fix/p0-core01-dbpg01 \
  revert-pr-106-clarity \
; do git push origin --delete "$b"; done
```
