#!/usr/bin/env python3
"""Compare C9c axial geometry, slab allocation and velocity profiles.

Only manifest.json and labels4d.u8.gz are read. Python standard library only.
"""
from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import json
import math
import os
from pathlib import Path

HERE = Path(__file__).resolve().parent
DEFAULT_INPUT = HERE/"input" if (HERE/"input").is_dir() else HERE.parents[1]/"input"
def dot(a: tuple[float, float, float], b: tuple[float, float, float]) -> float:
    return a[0]*b[0] + a[1]*b[1] + a[2]*b[2]


def norm(a: tuple[float, float, float]) -> float:
    return math.sqrt(dot(a, a))


def sub(a: tuple[float, float, float], b: tuple[float, float, float]) -> tuple[float, float, float]:
    return (a[0]-b[0], a[1]-b[1], a[2]-b[2])


def unit(a: tuple[float, float, float]) -> tuple[float, float, float]:
    n = norm(a)
    if n == 0:
        raise ValueError("zero-length vector")
    return (a[0]/n, a[1]/n, a[2]/n)


def add(a: tuple[float, float, float], b: tuple[float, float, float]) -> tuple[float, float, float]:
    return (a[0]+b[0], a[1]+b[1], a[2]+b[2])


def scale(a: tuple[float, float, float], x: float) -> tuple[float, float, float]:
    return (a[0]*x, a[1]*x, a[2]*x)


def overlap_fraction(start: float, end: float, opened: float, closed: float) -> float:
    """Fraction of one phase interval in a cyclic [opened, closed) valve window."""
    if opened <= closed:
        segments = ((opened, closed),)
    else:
        segments = ((opened, 100.0), (0.0, closed))
    overlap = sum(max(0.0, min(end, b)-max(start, a)) for a, b in segments)
    return overlap / (end-start)


def is_open_at(phase_pct: float, opened: float, closed: float) -> bool:
    t = phase_pct % 100.0
    return opened <= t < closed if opened <= closed else (t >= opened or t < closed)


def voxel_ijk(index: int, nx: int, ny: int) -> tuple[int, int, int]:
    i = index % nx
    j = (index // nx) % ny
    k = index // (nx*ny)
    return i, j, k


def scan_label_offsets(frame: bytes, value: int):
    needle = bytes((value,))
    pos = frame.find(needle)
    while pos >= 0:
        yield pos
        pos = frame.find(needle, pos+1)


def redistribute_magnitude(magnitude_ml: list[float], fractions: list[float], dt: float):
    """Move excluded same-sign volume into open intervals and conserve total."""
    n = len(magnitude_ml)
    open_rate = [0.0]*n
    assigned = [0.0]*n
    total = sum(magnitude_ml)
    if total <= 0:
        return open_rate, assigned
    weights = [magnitude_ml[p]*fractions[p] for p in range(n)]
    denom = sum(weights)
    if denom <= 0:
        weights = fractions[:]
        denom = sum(weights)
    if denom <= 0:
        raise ValueError("valve-open window contains no phase interval")
    for p in range(n):
        if fractions[p] <= 0:
            continue
        amount = total*weights[p]/denom
        assigned[p] = amount
        open_rate[p] = amount/(dt*fractions[p])
    return open_rate, assigned


def delta(values):
    return [b-a for a, b in zip(values, values[1:]+values[:1])]


def integrate(initial, steps):
    values = [initial]
    for step in steps[:-1]:
        values.append(values[-1]+step)
    return values


def stats(values):
    ordered = sorted(values)
    return {"count": len(ordered), "max": ordered[-1],
            **{f"p{p}": ordered[math.ceil(p*len(ordered)/100)-1] for p in (50, 90, 95, 99)},
            "over_150": sum(x > 150 for x in ordered)}


def display(v, nyquist, shift, gain):
    low = shift-nyquist
    wrapped = (v-low) % (2*nyquist)+low
    signal = abs(wrapped)*gain
    if signal < 2:
        return wrapped, "black", 0.0
    return wrapped, "red" if wrapped > 0 else "blue", min(1, signal/nyquist)


def analyze(name, frames, bases, axes, widths, gates, dt, voxel_mm3, views, output, display_settings):
    n = len(frames)
    mv, av, mv_start, av_start = gates
    phased = []
    for frame, base, axis, width in zip(frames, bases, axes, widths):
        sections = {}
        for idx, x, y, z in frame:
            rel = (x-base[0], y-base[1], z-base[2])
            s = dot(rel, axis)
            b = math.floor(s/width)
            radial = sub(rel, scale(axis, s))
            sections.setdefault(b, []).append((idx, *radial))
        phased.append(sections)
    ids = list(range(min(min(s) for s in phased), max(max(s) for s in phased)+1))
    common = [b for b in ids if all(b in s for s in phased)]
    # Final domain: keep common planes, pool the intermittent basal/apical
    # volume into the end compartments, but use only the representative
    # original slab for velocity quadrature and display.
    volume_members = {b:[b] for b in ids}
    if name == "selected":
        first, last = common[0], common[-1]
        if common != list(range(first,last+1)):
            raise ValueError("Selected planes must be contiguous")
        volume_members[first] = list(range(ids[0],first+1))
        volume_members[last] = list(range(last,ids[-1]+1))
        ids = common[:]
    # Piecewise constant slab occupancy. Each section flux is through the
    # proximal face and balances everything from that slab to the apex.
    slab = {b: [sum(len(s.get(member, ())) for member in volume_members[b])*voxel_mm3/1000 for s in phased] for b in ids}
    distal = {ids[-1]+1: [0.0]*n}
    for b in reversed(ids):
        distal[b] = [x+y for x, y in zip(slab[b], distal[b+1])]
    whole = distal[ids[0]]
    ed = max(range(n), key=whole.__getitem__)
    es = min(range(n), key=whole.__getitem__)
    sv = whole[ed]-whole[es]
    inflow, vi = redistribute_magnitude([max(x, 0) for x in delta(whole)], mv, dt)
    outflow, vo = redistribute_magnitude([max(-x, 0) for x in delta(whole)], av, dt)
    if ed != 0 or abs(sum(vi)-sv)>1e-8 or abs(sum(vo)-sv)>1e-8:
        raise ValueError("This case requires phase 0 ED and both raw cycle totals equal to SV")
    capacity = {b: max(0, slab[b][ed]-slab[b][es]) for b in ids}
    cap_sum = sum(capacity.values())
    if cap_sum < sv-1e-8:
        raise ValueError("Insufficient nonnegative slab capacity")
    distal_fraction = {ids[-1]+1: 0.0}
    for b in reversed(ids):
        distal_fraction[b] = distal_fraction[b+1]+capacity[b]/cap_sum

    model = {"label": distal, "independent": {}, "joint": {}}
    rates = {"independent": {}, "joint": {}}
    for b, label_volume in distal.items():
        dv = delta(label_volume)
        qi, bi = redistribute_magnitude([max(x, 0) for x in dv], mv, dt)
        qo, bo = redistribute_magnitude([max(-x, 0) for x in dv], av, dt)
        model["independent"][b] = integrate(label_volume[0], [i-o for i, o in zip(bi, bo)])
        rates["independent"][b] = (qi, qo)
        f = distal_fraction[b]
        model["joint"][b] = integrate(label_volume[0], [f*(i-o) for i, o in zip(vi, vo)])
        rates["joint"][b] = ([f*q for q in inflow], [f*q for q in outflow])

    metrics = {}
    for method, series in model.items():
        # Use the actual open overlap for raw label differences. Gated
        # model increments already represent only that open portion.
        # Raw opposite-sign growth is reported over common sections (C9b cohort).
        gains = [sum(max(d, 0)*(f if method == "label" else float(f > 0))
                     for d, f in zip(delta(series[b]), av)) for b in common]
        slabs = [x-y for b in ids for x, y in zip(series[b], series[b+1])]
        whole_delta = delta(series[ids[0]])
        cycle_residual = (max(abs(sum((i*a-o*b)*dt for i,o,a,b in zip(qi,qo,mv,av)))
                              for qi,qo in rates[method].values()) if method != "label" else 0.0)
        metrics[method] = {"max_section_cycle_flux_residual_ml":cycle_residual,"av_open_positive_ml_max": max(gains),
                           "av_open_sections_over_0_5_ml": sum(x > .5 for x in gains),
                           "slab_min_ml": min(slabs),
                           "negative_slabs": sum(x < -1e-9 for x in slabs),
                           "whole_in_ml": sum(max(x, 0) for x in whole_delta),
                           "whole_out_ml": sum(max(-x, 0) for x in whole_delta)}

    variants = [
        ("baseline", "independent", 0, 1),
        ("sigma_x2", "independent", 0, 2),
        ("floor_400", "independent", 400, 1),
        ("floor_500", "independent", 500, 1),
        ("floor_500_sigma_x2", "independent", 500, 2),
        ("joint_floor_500_sigma_x2", "joint", 500, 2),
    ]
    if name == "selected":
        variants = variants[-1:]
    distributions = {}
    final_fields = [{} for _ in frames]
    for variant, method, floor, sigma_factor in variants:
        mean_all, peak_all, mean_near, peak_near, before_coverage = [], [], [], [], []
        errors, volume_errors = [], []
        physical_only_error = []
        with (output/f"{name}_{variant}_sections.csv").open("w", newline="") as file:
            w = csv.writer(file)
            w.writerow(["phase","phase_start_pct_rr","bin","face_s_mm","slab_center_s_mm","area_label_mm2",
                        "area_virtual_mm2","raw_distal_ml","model_distal_ml","q_mv_ml_s","q_av_ml_s",
                        "q_label_ml_s","q_virtual_ml_s","mean_abs_cm_s","peak_label_abs_cm_s",
                        "interval_flux_residual_ml","label_velocity_defined"])
            for p, sections in enumerate(phased):
                for b in ids:
                    points = sections.get(b, ())
                    area = len(points)*voxel_mm3/widths[p]
                    near = 0 <= (b+.5)*widths[p] <= 2.5
                    extra = max(floor-area, 0) if near else 0.0
                    qi, qo = (q[p] for q in rates[method][b])
                    q = qi-qo
                    qmean = q*100/(area+extra) if area+extra else 0.0
                    flux_virtual = qmean*extra/100
                    velocities = []
                    if points:
                        center = tuple(sum(pt[j] for pt in points)/len(points) for j in (1,2,3))
                        sigma = sigma_factor*max(.5,.65*math.sqrt(area/math.pi))
                        weights = [math.exp(-.5*dot(r,r)/sigma**2)
                                   for pt in points for r in [sub(pt[1:],center)]]
                        normalization = qmean*len(points)/sum(weights)
                        velocities = [normalization*weight for weight in weights]
                    flux_label = math.fsum(velocities)*voxel_mm3/widths[p]/100
                    flux = flux_label+flux_virtual
                    overlap = mv[p] if q >= 0 else av[p]
                    residual = flux*overlap*dt-(model[method][b][(p+1)%n]-model[method][b][p])
                    volume_errors.append(abs(residual))
                    peak = max(map(abs, velocities), default=0)
                    if b in common:
                        errors.append(abs(flux-q))
                        physical_only_error.append(abs(flux_label-q))
                        mean_all.append(abs(qmean))
                        peak_all.append(peak)
                        if near:
                            mean_near.append(abs(qmean))
                            peak_near.append(peak)
                    if q and not (area+extra):
                        before_coverage.append(abs(q)*overlap*dt)
                    if (name == "selected" or (name == "fixed" and variant == "baseline" and b in common)):
                        start_open = mv_start[p] if q >= 0 else av_start[p]
                        for pt, v in zip(points, velocities):
                            final_fields[p][pt[0]] = v if start_open else 0.0
                    w.writerow([p,p*100/n,b,b*widths[p],(b+.5)*widths[p],area,extra,
                                distal[b][p],model[method][b][p],qi,qo,flux_label,flux_virtual,
                                abs(qmean),peak,residual,int(bool(points))])
        distributions[variant] = {
            "common_mean_abs_cm_s":stats(mean_all), "common_peak_label_abs_cm_s":stats(peak_all),
            "near_common_mean_abs_cm_s":stats(mean_near) if mean_near else None,
            "near_common_peak_label_abs_cm_s":stats(peak_near) if peak_near else None,
            "common_flux_max_abs_error_ml_s":max(errors),
            "common_label_only_flux_max_abs_error_ml_s":max(physical_only_error),
            "all_sections_max_interval_error_ml":max(volume_errors),
            "unrepresented_sum_across_sections_ml":sum(before_coverage)}

    view_stats = {}
    if name in ("fixed","selected"):
        nx, ny, nz, origin, spacing, raw = views["grid"]
        nvox = nx*ny*nz
        nyquist, shift, gain = display_settings
        for view_name in ("A4C","A2C"):
            view = views[view_name]
            probe = tuple(view["p"])
            d = unit(tuple(view["d"]))
            e1 = unit(sub(tuple(view["e1"]),scale(d,dot(tuple(view["e1"]),d))))
            rays = []
            for depth in range(1,int(view["depth_mm"])+1):
                limit = math.floor(depth*math.tan(math.radians(view["half_deg"])))
                for lateral in range(-limit,limit+1):
                    offset = add(scale(d,depth),scale(e1,lateral))
                    pos = add(probe, offset)
                    i,j,k = (round((x-o)/spacing) for x,o in zip(pos,origin))
                    if 0<=i<nx and 0<=j<ny and 0<=k<nz:
                        rays.append((depth,lateral,(k*ny+j)*nx+i,unit(offset)))
            max_by_phase, axial_by_phase, samples_by_phase = [], [], []
            with (gzip.open(output/f"{view_name.lower()}_velocity_30phase.csv.gz","wt",newline="")
                  if name == "selected" else open(os.devnull,"w",newline="")) as file:
                w = csv.writer(file)
                w.writerow(["phase","phase_start_pct_rr","axial_depth_mm","lateral_mm","label",
                            "axial_velocity_cm_s","cos_toward","los_cm_s","alias_cm_s","color","intensity",
                            "nyquist_cm_s","baseline_shift_cm_s","gain_linear"])
                for p, field in enumerate(final_fields):
                    peak = axial_peak = 0.0
                    samples = 0
                    for depth,lateral,index,ray in rays:
                        if index not in field:
                            continue
                        v = field[index]
                        cos = -dot(axes[p],ray)
                        los = v*cos
                        alias,color,intensity = display(los,nyquist,shift,gain)
                        peak = max(peak,abs(los))
                        axial_peak = max(axial_peak,abs(v))
                        samples += 1
                        w.writerow([p,p*100/n,depth,lateral,raw[p*nvox+index],
                                    round(v,6),round(cos,6),round(los,6),round(alias,6),color,
                                    round(intensity,6),nyquist,shift,gain])
                    max_by_phase.append(peak)
                    axial_by_phase.append(axial_peak)
                    samples_by_phase.append(samples)
            view_stats[view_name] = {"los_abs_peak_by_phase_cm_s":max_by_phase,
                                     "axial_abs_peak_by_phase_cm_s":axial_by_phase,
                                     "sample_count_by_phase":samples_by_phase}
    return {"common_sections":len(common), "all_sections":len(ids), "slab_metrics":metrics,
            "pooled_end_members":{str(b): members for b,members in volume_members.items() if len(members)>1},
            "velocity":distributions,"views":view_stats, "sv_ml":sv}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-dir", type=Path, default=DEFAULT_INPUT)
    parser.add_argument("--output-dir", type=Path, default=HERE)
    parser.add_argument("--nyquist-cm-s", type=float, default=50)
    parser.add_argument("--baseline-shift-cm-s", type=float, default=0)
    parser.add_argument("--gain-db", type=float, default=0)
    args = parser.parse_args()
    if not (math.isfinite(args.nyquist_cm_s) and args.nyquist_cm_s > 0
            and abs(args.baseline_shift_cm_s) < args.nyquist_cm_s and abs(args.gain_db) <= 120):
        parser.error("positive Nyquist, |baseline shift| < Nyquist, and |gain| <= 120 dB required")
    output = args.output_dir
    output.mkdir(parents=True, exist_ok=True)
    manifest_bytes = (args.input_dir/"manifest.json").read_bytes()
    m = json.loads(manifest_bytes)
    raw = gzip.decompress((args.input_dir/"labels4d.u8.gz").read_bytes())
    grid = m["grid"]
    nx,ny,nz = (grid[k] for k in ("nx","ny","nz"))
    nvox = nx*ny*nz
    n = m["phases"]["n"]
    sha = hashlib.sha256(raw).hexdigest()
    if sha != m["data_sha256"] or len(raw) != nvox*n:
        raise ValueError("input digest or size mismatch")
    origin = grid["origin_ras_mm"]
    spacing = grid["spacing_mm"]
    curve = m["structures_params"]["open_curve"]
    rr = curve["reference_rr_s"]
    dt = rr/n
    events = curve["model"]["events_pct_rr"]
    mv, av = ((events[a], events[b]) for a,b in (("MVO","MVC"),("AVO","AVC")))
    t = [p*100/n for p in range(n+1)]
    fractions = [[overlap_fraction(t[p],t[p+1],*ab) for p in range(n)] for ab in (mv,av)]
    flags = [[is_open_at(t[p],*ab) for p in range(n)] for ab in (mv,av)]
    if any(a > 1e-10 and b > 1e-10 for a,b in zip(*fractions)):
        raise ValueError("Expected separate MV and AV phase intervals")
    gates = (*fractions, *flags)
    frames = []
    lv, la = [], []
    for p in range(n):
        frame = raw[p*nvox:(p+1)*nvox]
        points = []
        for label in (1,11):
            for idx in scan_label_offsets(frame,label):
                ijk = voxel_ijk(idx,nx,ny)
                points.append((idx,*(o+s*spacing for o,s in zip(origin,ijk))))
        frames.append(points)
        lv.append(len(points)*spacing**3/1000)
        la.append(frame.count(3)*spacing**3/1000)
    apex = tuple(m["views_info"]["apex"])
    base = tuple(m["views_info"]["mitral"])
    length = norm(sub(apex,base))
    moving = [tuple(p) for p in m["valves"]["mitral"]["interpolated"]["centroid"]]
    views = {**m["views"], "grid":(nx,ny,nz,origin,spacing,raw)}
    settings = (args.nyquist_cm_s,args.baseline_shift_cm_s,10**(args.gain_db/20))
    results = {"manifest_bytes":len(manifest_bytes),"manifest_sha256":hashlib.sha256(manifest_bytes).hexdigest(),
               "raw_sha256":sha,"phase_count":n,"reference_rr_s":rr, "events_pct_rr":events,
               "display":{"nyquist_cm_s":settings[0],"baseline_shift_cm_s":settings[1],"gain_db":args.gain_db},
               "comparisons": {}}
    for name, bases, widths in (
        ("fixed",[base]*n,[1.0]*n),
        ("moving",moving,[norm(sub(apex,x))/length for x in moving]),
        ("selected",[base]*n,[1.0]*n),
    ):
        axes = [unit(sub(apex,b)) for b in bases]
        results["comparisons"][name] = analyze(
            name, frames, bases, axes, widths, gates, dt, spacing**3, views, output, settings)
    selected = results["comparisons"]["selected"]
    check = selected["slab_metrics"]["joint"]
    residual = selected["velocity"]["joint_floor_500_sigma_x2"]["all_sections_max_interval_error_ml"]
    if check["negative_slabs"] or check["max_section_cycle_flux_residual_ml"] > 1e-8 or residual > 1e-8:
        raise ValueError("Selected model failed slab or flux conservation")
    dv = delta(lv)
    qin, vin = redistribute_magnitude([max(x,0) for x in dv], fractions[0], dt)
    qout,vout = redistribute_magnitude([max(-x,0) for x in dv], fractions[1], dt)
    with (output/"inlet_port_30phase.csv").open("w", newline="") as file:
        w = csv.writer(file)
        w.writerow(["phase","area_virtual_mm2","mv_open_fraction","mv_flux_ml_s",
                    "plug_speed_cm_s","integrated_mv_ml"])
        for p in range(n):
            speed = qin[p]*100/500
            w.writerow([p,500,fractions[0][p],qin[p],speed,speed*500/100*dt*fractions[0][p]])
    with (output/"volume_flow_30phase.csv").open("w", newline="") as file:
        w = csv.writer(file)
        w.writerow(["phase","phase_start_pct_rr","lv_ml","la_ml","raw_dv_ml",
                    "mitral_open_fraction","aortic_open_fraction","mv_ml","av_ml",
                    "mv_open_ml_s","av_open_ml_s"])
        for p in range(n):
            w.writerow([p,t[p],lv[p],la[p],dv[p],fractions[0][p],fractions[1][p],
                        vin[p],vout[p],qin[p],qout[p]])
    (output/"results.json").write_text(json.dumps(results,indent=2)+"\n")
    for name, model in results["comparisons"].items():
        print(name,model["common_sections"],model["slab_metrics"])


if __name__ == "__main__":
    main()
