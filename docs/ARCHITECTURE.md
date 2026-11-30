# 設計 / Architecture

## 全体
```
[オフライン Python]                                   [ブラウザ（リアルタイム）]
Duke 10位相ラベルマップ                                manifest.json ──┐
  → ROI・SDF・周期補間(30位相)・1 mm RAS格子           labels4d.u8.gz ─┼→ Volume4D（uint8 [phase][z][y][x]）
  → 弁輪リング抽出・標準断面計画  → app/data/ ─────────┘                 ├→ ScanEngine（任意断面の擬似Bモード）→ ScanConverter（扇形）
                                                                         └→ View3D（WebGL2レイマーチ。同じ体積・同じ位相・同じ座標）
```
SDFや補間はブラウザに持ち込みません（全位相×全ラベルのSDFを読み込まない）。ブラウザが持つのは30位相のラベル（uint8、展開後96.5 MB、配布2.5 MB gzip）のみ。3Dテクスチャは現在位相の1枚（約3.2 MB）だけGPUへ転送します。

## 座標系
- ワールド＝RAS(mm)：+x 患者の右、+y 前、+z 頭側。Slicer Markups(LPS)はx,yを反転して取り込み。
- バンドル格子：`origin_ras_mm + (i,j,k)*spacing`、配列は `uint8[phase][k][j][i]`。
- 3Dビューと走査像は同じ `Volume4D`・同じ位相インデックス・同じ `Pose` を使うため、解剖と断層像は常に整合します。

## プローブ姿勢
`Pose = {p（接触点）, e1（側方・画面右）, d（ビーム方向）, n = e1×d（仰角方向）}`。基準姿勢（標準断面）に対する操作量 `dx, dn, dd`（mm）、`rot`（ビーム軸まわり）、`tilt`（側方軸まわり＝仰角スイープ）、`fan`（面内スイープ）を `applyOffsets` で合成。
**将来の体表配置**：姿勢は「ワールド姿勢」だけに依存し、心臓固有の仮定を含みません。胸郭モデル統合時は (a) 体表メッシュ上のパラメータ(u,v)＋法線に対するチルト角で `p, d` を決める、(b) 肋間・肋骨・肺による音響窓を `ScanEngine` のラベル表（減衰・インピーダンス）に追加、(c) プローブが皮膚を貫通しない制約を `applyOffsets` の外側で課す、の3点で拡張できます。**この試作は心臓単体なので、実際の肋間や音響窓は再現していません**（UIにも常時表示）。

## 擬似Bモード（教育用・未校正）
ラベル別の散乱強度σ、インピーダンス差による境界反射（入射角で変調）、ワールド固定の3Dスペックル格子（心筋は細かく、周囲は粗く低コントラスト）、往復減衰・TGC、3×3のPSF、対数圧縮、LUTによる走査変換。物理的な波動伝搬（屈折・多重反射・音響陰影の厳密計算）は行いません。

## 弁モデルの拡張設計（Echosim型を後から追加するため）
現状の弁は `manifest.valves[name].interpolated = { ring[phase][24][3], centroid[phase], normal[phase] }` のみ（接触面から推定した**3Dの輪**。平面近似ではない。`planarity_rms_mm_source` で平面からのずれを記録：0.8–3.9 mm）。追加方法：
1. `manifest.valves[name].leaflets = [{ id, verts[phase][N][3], tris[M][3], thickness_mm }]`（弁尖メッシュ。弁輪リングに頂点を固定し、位相ごとに開閉形状を与える）。**平面リング近似**（弁尖を輪の平面上の円盤で開閉）と**実3D形状**（メッシュ）は同じスキーマで差し替え可能。
2. 乳頭筋・腱索：`manifest.valves.mitral.subvalvular = { papillary:[…], chordae:[{from, to}] }`。現状のLV心筋ラベルには乳頭筋が独立構造として含まれません。
3. 描画：弁尖・腱索は1 mm格子では細すぎるためラベル化せず、`ScanEngine` のサンプル線との交差を計算して「薄い強反射体」として境界エコーに加える（新しい音響パラメータ表を追加）。3Dビューではメッシュを別パスで描画。
4. 弁輪リングは両者の幾何拘束として共通利用。

## ファイル構成
`app/`（`index.html`, `js/{engine,loader,view3d,app}.js`, `data/`, `serve.py`）、`preprocess/`（Python）、`tests/`、`docs/`、`phase0/`。
