# 未解決事項 / Known issues and limitations（Phase 4.1 / Phase 5 時点）

「実測」はテストで確認できること、「推測」は未確認のことです。番号は通し番号（重複なし）。
旧情報（過去フェーズの記述で現在は違うもの）は末尾の「旧情報の訂正」にまとめ、現在の未解決は上の節だけを見れば足ります。
Numbering is continuous. Items superseded by later work are listed only in the last section ("Corrections of old statements").

## A. 重要（利用者が誤解しやすい点） / Important
1. **臨床的な妥当性の検証は未実施**（体系的な外部レビューはまだありません）。2026-12-01、友人の循環器専門医（日本循環器学会）の先生が、教材として見た感想を寄せてくれました：標準断面・プローブ操作・カラードプラ（A4C拡張早期）・弁尖/腱索/乳頭筋の表現・計測機能は教材として問題なく、改善が必要な点はなし。指摘は「実画像のようなぼけがない」「実際のプローブ操作とスマホ操作は異なる（注意書きを追加）」の2点で、どちらも教育用としては許容とのお考え。友人としての率直な感想であり、体系的な臨床検証とは別のものです（検証の代わりとして扱わない）。
2. **実GPU・実機での性能は未測定**（30 fps目標は未検証）。サンドボックスのソフトウェアGLのみ（PERFORMANCE.md）。 / Real-GPU performance not measured.
3. **合成モデル**：Duke 4D Heart（pm0008、無加工）＋TotalSegmentator v2の実CT 1症例（s0999）の胸郭を相似変換で重ねたもの。単一患者のCTではない。 / Composite model, not a single patient's CT.
4. **心電図は合成波形**（P/QRS/T）。Dukeの心周期・弁イベント・LV容積と時間を合わせているが、電気的活動と機械的収縮が同時とは仮定していない（QRS→収縮開始、T波終末≈大動脈弁閉鎖＋20 ms）。実患者の心電図ではない。 / Synthetic ECG.
5. **大動脈全体の血流は未実装・非表示**（下記 11）。大動脈の流れを正確なものとして表示しない。 / No aortic flow is shown.
6. **計測は教育目的・非診断**。2D Simpson法のEF/容積は、3Dラベル由来の参照値とは**一致させていない**（後述 20）。 / Educational, non-diagnostic.

6b. **僧帽弁の開閉（Phase 5.2、2026-11-30）**：弁尖モデルのパラメータを更新（前尖約22 mm／後尖約14 mm、閉鎖線は後尖側から約0.41、拡張期の弁口は輪の約64％）。2D断面では弁尖は細い2本の線で、「機能している弁」と読めるかは目視評価が必要（臨床医・知人の意見待ち）。A3CはPLAXとほぼ同じ窓（プローブ約11 mm差・断面約4°差）で、心尖部アプローチではない。PSAX_MVは拡張期のfish-mouthが成立しない（0/16）。単体テスト3件が未解決（docs/C4_MITRAL.md参照）。 / Mitral open/close updated; 2-D leaflets are thin lines; A3C ~ PLAX window; PSAX_MV has no diastolic fish-mouth; 3 unit tests pending decision.

## B. データ・解剖 / Data and anatomy
7. 単一心臓症例（pm0008）。他症例での標準断面自動計画は未検証。取り込み監査では29症例中13症例が条件を満たした。
8. 胸郭CTは1症例のみ（s0999）。詳細評価した13例以外の89例は代理指標のみ（良い症例が埋もれている可能性）。
9. s0999のCTは胸郭箱の約43％しか覆わない。範囲外は「CT範囲外（不明）」で、空気ではない（Phase 4.1-B）。IVC長軸は肝内の約100 mmまで。
10. 冠動脈（ラベル9/10）は細すぎて表示不可。補間の限界：1位相抜き検証でLV体積誤差は平均7–8％（ES付近は最大20.7 mL）。
11. **大動脈接続（Phase 4.1-E、未解決として確定）**：Duke大動脈基部の上端とCT上行大動脈は位相により23–31 mmずれ、両者をつなぐ内腔は断面積0–44 mm²（等価直径≈1.6–3 mm、最小は心周期で0–7 mm²）の細い首のみ（基部1000–1900 mm²、CT側385–1030 mm²）。解剖学的に妥当な形で太くするには基部の移動か肺・骨の削除が必要だが、Dukeを動かさない・肺や骨を恣意的に消さない方針のため修正しない。 影響（実測）：首のラベル（30）が占めるエコー標本は最大2.1％（PSAX_AV）、PLAX 1.2％・A3C 1.1％・A4C 1.0％、エコー輝度の平均絶対変化は≤0.95％。Dukeを触っていないのでLVOT・大動脈弁輪の測定値は変わらない。上行大動脈の径・走行・血流は信頼できない。
12. 1 mm等方格子。薄い構造は段差・不連続になりやすい。LV長軸短縮はDukeのデータ固有値（20–23％）で、プローブによる心尖短縮（foreshortening）とは別物（PHASE5.md）。
13. 弁尖・腱索・乳頭筋は補完モデル（CT由来ではない）。弁の開閉タイミングは仮定を含む。

## C. 画像生成 / Rendering
14. **標準断面の成立位相（固定プローブ、実胸郭）**：A4C 30、A2C 30、A3C 30、PLAX 30、PSAX_AV **23**、PSAX_MV **14**、PSAX_PM 30、PSAX_AP 30、SC4C 30、IVC_LONG 30、IVC_RA 30（experiments/phase4_1/overlap_impact.json）。PSAX_AV/MVは断面法線が弁法線から約28–30°ずれる位相で基準を外れる。
15. 骨の音響ラベルと解剖ラベルを分離（Phase 4.1-A）：心臓ラベルが骨と重なる格子では、音響は骨（後方陰影）、表示・解剖ラベルは心臓のまま。重なりは解消されたのではなく**区別して扱っている**。重なり率は傍胸骨・A3Cで0.07–1.9％。
16. ラベル平滑化の骨・肺の強調係数（boost）は1.4（既定）。2.2は骨体積+11％と広がりすぎ、1.0は薄い肋骨を消す（Phase 4.1-D、肋間窓は保たれる）。表示用平滑化は音響とは別設定にできる。
17. 画像は未校正の教育用擬似表現。スペックルは空間固定で組織に追従しない。多重反射・屈折・サイドローブなし。
18. 「生理学的補正」の時間軸（収縮末期≈K√RR）は仮定。既定は「データ準拠」。
19. 3Dビューの弁・腱索は2Dオーバーレイ（奥行き順の半透明三角形）で、正確な隠面処理ではない。実GPUでの検証なし。モバイル・タッチ未対応。

## D. Phase 5（M-mode・計測） / Phase 5
20. **3D参照と2D計測は一致しない（意図的）**：自動参照トレースによるSimpson（A4C+A2C）はEDV 91.6 / ESV 20.9 mL / EF 77.2％、3Dラベル由来はEDV 113.8 / ESV 32.5 mL / EF 71.4％。2Dを3Dに合わせる補正はしていない。差は心尖短縮、断面の位置、僧帽弁輪の定義、薄い壁の格子量子化による。
21. 自動トレースは「参照（正解を使った補助）」で、実画像からの自動検出ではない。手動トレースを優先。
22. 計測の妥当性判定（位相・平面・組織・縁の位置）は基準による簡易判定。傾いた断面や不適切位置は無効（理由表示）だが、すべての誤使用を検出できるわけではない。
23. IVC径のみ。呼吸性変動は未モデル化で、虚脱率・右房圧は推定しない。
24. M-modeは5本の走査線の平均（細い線の近似）で、B-modeの1本ごとの画像とは僅かに異なる（テストで列＝Bモード線は<1e-4）。時間軸は固定刻み（フレーム落ちに依存しない）。
25. 実機（Mac/Windows）での計測・M-mode生成の実時間性能は未測定。

## 運用
26. Macの `~/Documents/GitHub` への最新状態の同期は最終報告を参照。`abdominal-ultrasound-simulator`・既存の心電図アプリには一切触れていない。
27. GitHub remote作成・commit・push・公開デプロイは**レビュー後**。

## 旧情報の訂正 / Corrections of old statements
- 旧「CT範囲外は空気」→ **誤り（Phase 4.1-B で修正）**。範囲外は不明（ラベル34）として扱い、その背後は「不明経路」として通常の画像に見せない（青いハッチ＋注意表示）。
- 旧「大動脈根とCT大動脈の間に5.6 mmの隙間」→ **現状は 11**（位相により23–31 mmのずれと細い首）。5.6 mmは古い数値。
- 旧「PSAX_MV 15／PSAX_AV 23／PSAX_PM 29／PLAX 29」→ 現在は **14／23／30／30**（14参照。旧既定のs1404は別症例）。
- 旧「骨の後方陰影は心臓ラベルと重なる部分で失われる」→ Phase 4.1-Aで解消（15）。ただし解剖ラベルと音響ラベルは別物。
- 旧「3Dの弁・腱索はボリュームとの前後関係を処理しない」と「3D隠面処理（CPU透過率計算）が実GPUで未検証」→ 後者は現行（19）、前者の「透過率計算」は3D表示用に実装済みで、検証が実GPUでないだけ。
- 旧 項目番号の重複（20–24が2か所）→ 本版で通し番号に整理。旧版は `docs/_UNRESOLVED_phase4_backup.md`（レビュー用に残置）。


## Phase 5.1 で残る点（2026-11-29）
- 臨床的な妥当性の検証は未実施。許容値はすべて教育用。
- 標準A4C/A2Cのプローブ位置は肋骨・肺の陰影を受ける。A4Cは横へ約10〜15 mm、A2Cは ED/ES 両方を通す窓が約-8〜-12 mmと狭い（標準プリセットの最適化は Codex C8）。
- 2D対3Dの差（EF 77.1 % vs 70.9 %）の主因は二断面楕円近似と心尖短縮。各要因の単独寄与、および輪郭が囲む面積が同一面の内腔面積より約6 %小さい点は未解明（`docs/PHASE5_1_SIMPSON.md`）。
- 「後壁」と「A4C側壁」は、この心臓ではA4CとPLAXの面内方向が約15°以内で近いため区別できない。
- 大動脈（Duke心臓とCT胸郭が非連結）: 径・上行大動脈形状・血流は提供しない（Codex C1）。
- 合成ECG: 生理学的補正モードは約140 bpm超でT終末が次P開始を越える（画面に警告）。
- M-mode の300列は1周期を300分割して繰り返し表示するもの（300の独立位相ではない）。
- 実GPU性能は未測定。Codex による Phase 5.1（measure2.js等）の独立検証は未実施。
- Codex 成果物 C4〜C7 の受領状況は `docs/CODEX_INTAKE.md`。

## 追加（レビュー第2弾後）
- 大動脈接続の「接続前」ボリュームは保存していない（接続後と接続記録のみ）。TotalSegmentator s0999 の元CT・元セグメンテーションも手元にない。Codex C1/C4 に必要な場合は再取得・再生成が必要（`codex_data_kit` の README 参照）。
- 胸郭登録変換（rotation/scale/translation）の写像方向（元座標→Duke か逆か）は `register.py` での再確認が必要。

## Phase 5.1c updates
- Resolved: A4C/A2C default windows no longer lose the LV wall to rib shadow (Codex C8 presets). Still open: the other nine views' acoustic windows.
- Corrected: earlier statements that the aortic neck is nearly closed came from an analysis bug (Hc==255 ignored); see docs/CODEX_INTAKE.md. The junction shape vs a normal aorta is still unresolved.
- Done 2026-11-30: s0999 raw kit packaged for Codex (see CODEX_INTAKE). Open: no pulmonary-artery label exists in this CT dataset.

## 公開前の整理（2026-11-30） / Pre-publication notes
- **スマホをプローブにする機能は実機未確認**。リレー（`app/relay.py`）は模擬テストと Render のビルド成功のみで検証。軸の符号・持ちやすさ・端末ごとのセンサー差は未確認。三つの角度への分解（ZXY）と、シミュレーター側の合成（回転→チルト→ファン）は小さい角度でのみ一致する（大角度では差が出うる）。 / Phone probe untested on real phones; angle decomposition matches the sim composition only for small angles.
- **公開デモ**：Render 無料プラン（アイドル後の初回表示に約1分、再起動でペアリングは消える）。リレーは公開URL上で動き、Origin確認とレート制限はあるが、本格的なセキュリティ監査は未実施。 / Public demo on Render free plan; relay has origin checks and rate limits but no security audit.
- **単体テスト**：JS は 62/65 通過、**3件（19・39・40番）が未解決**（僧帽弁の変更後。閾値は緩めていない。`docs/C4_MITRAL.md` 参照）。READMEの「JS 62」は通過数で、全体は65件。 / JS tests 62/65 pass; 3 mitral-related failures remain (thresholds not relaxed).
- **標準断面の保存済み統計**（成立位相の割合など。PLAX・A3C・PSAXを含む）は、直近の僧帽弁変更後に再測定していない。A3C は傍胸骨窓の長軸で、心尖部アプローチではない。PSAX_MV は拡張期の fish-mouth が成立しない（6b）。 / Stored per-view statistics not re-measured after the latest mitral change.
- **パスについて**：`phase0/scripts/` と `tests/` の一部に、作者の作業環境のパス（`/home/claude/work/...`）が残っている。他の環境ではそのままでは動かない（個人情報ではない）。 / Some scripts and tests contain the author's workspace paths and will not run elsewhere as is.
- **古い記述の訂正**：上の 26（同期）と 27（GitHub作成・デプロイは「レビュー後」）は当時のもの。現在は非公開リポジトリ作成済みで、Render にデプロイ済み。一部の文書にはフェーズ番号の古い言及が残っている。 / Items 26-27 are outdated; some docs still carry old phase numbers.
- **ライセンス確認**：Duke 4D Heart の CC BY と著作者表示・引用の指定を、配布元 README で確認済み（2026-11-30、`docs/DATA_SOURCES.md`）。未確認：CC BY のバージョン番号（README に記載なし）、元の PROMISE 試験データ側の条件、TotalSegmentator データセットのライセンス表記の再確認。 / Duke CC BY verified at source; CC BY version, PROMISE-trial terms and a re-check of the TotalSegmentator dataset license are not yet confirmed.
- **`experiments/` フォルダ**（約179ファイル）は開発過程の記録で、公開前に残すか整理するか未決定。 / `experiments/` (about 179 files) kept as development records; keep-or-prune undecided before going public.
- 引き続き：臨床的な妥当性の検証は**未実施**。診断には使えません。 / Clinical validation still NOT done; not for diagnosis.

## カラードップラー（2026-12-01） / Colour Doppler
- 模式的な流れ（拡張期の僧帽弁・三尖弁流入のジェット。収縮期は色なし）を実装（`app/js/doppler.js`、`docs/DOPPLER.md`）。**実機（スマホ・実GPU）・専門医による確認は未実施**。
- 単体テストは JS 92件中89件通過（既知の僧帽弁関連3件は変わらず）。`tests/doppler.test.mjs` は Python 参照実装（`preprocess/flow_model/c9c_reproduce.py`）の数値と一致を確認。
- ChatGPT によるレビュー（2026-12-01）：流量表は独立再計算と一致。指摘のうち、開弁境界の時刻（連続位相で判定・部分開放区間の流量を表示）、乳頭筋ラベル11への色、音響陰影、カラーバーの階調は修正済み。画面の速度場は流量保存を課していない旨を `docs/DOPPLER.md` に明記。残：E/Aやジェット長の正常値としての根拠は未確認（現設定は模式パラメータ）、DukeのCC BYの版と元PROMISE試験の条件、公開デモでの全断面の目視・実機性能。
- 未解決：ジェットの長さ・幅・広がりは説明用の仮定（実測・CFDではない）／A様ピーク（周期端の流入増加）の立ち下がりがない／左房側の流れ・心室内の渦・収縮期駆出なし／大動脈・肺動脈は未対応／Codex C9b/C9c の文献表記の訂正（Kawel-Boehm→Rajiah PS ほか、BSE 2024、減速時間の出典）と Eriksen-Volnes・Mitchell 2019・Zoghbi 2009 の内容確認が残る。
- 胸郭モードの標準A4Cプリセット（C8で位置を変更）でも色は走査線ごとの入射角で計算される。プローブ位置で色の明るさ・向きが変わることは意図した挙動。
