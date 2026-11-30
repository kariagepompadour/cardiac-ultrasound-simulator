"""Thorax label scheme (static volume, uint8).  Heart labels 0-19 belong to the 4D heart volume; thorax labels start at 20.
Names follow TotalSegmentator v2 class names where one exists (ts_class)."""
THORAX_LABELS = {
    20: dict(name="skin", ja="皮膚", ts_class="skin"),
    21: dict(name="subcutaneous_fat", ja="皮下脂肪", ts_class="subcutaneous_fat"),
    22: dict(name="chest_wall_muscle", ja="胸壁筋", ts_class="autochthon/gluteus.. (muscle, merged)"),
    23: dict(name="rib", ja="肋骨", ts_class="rib_left_*/rib_right_*"),
    24: dict(name="costal_cartilage", ja="肋軟骨", ts_class="costal_cartilages"),
    25: dict(name="sternum", ja="胸骨", ts_class="sternum"),
    26: dict(name="lung", ja="肺", ts_class="lung_*_lobe_*"),
    27: dict(name="liver", ja="肝臓", ts_class="liver"),
    28: dict(name="diaphragm", ja="横隔膜", ts_class="(derived: thin shell at lung/liver interface)"),
    29: dict(name="inferior_vena_cava", ja="下大静脈", ts_class="inferior_vena_cava"),
    30: dict(name="aorta_extension", ja="大動脈(心臓外)", ts_class="aorta"),
    31: dict(name="spine", ja="脊椎", ts_class="vertebrae_*"),
    32: dict(name="mediastinal_soft_tissue", ja="縦隔・心周囲軟部組織", ts_class="(remaining thoracic soft tissue)"),
    33: dict(name="abdominal_soft_tissue", ja="腹部軟部組織", ts_class="(remaining abdominal soft tissue)"),
    34: dict(name="unknown_outside_ct_fov", ja="未知（CT撮影範囲外）", ts_class="(not imaged: neither air nor tissue)"),
}
THORAX_FIRST = 20
UNKNOWN = 34
