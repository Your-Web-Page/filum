//! Stitch generators. Each produces one or more *runs*: continuous sequences
//! of needle penetrations (with informational flags). Runs are joined into a
//! machine plan by [`crate::assemble`].

pub mod applique;
pub mod decor;
pub mod fields;
pub mod fill;
pub mod foam;
pub mod gradient;
pub mod holes;
pub mod inkfills;
pub mod layered3d;
pub mod meander_tiles;
pub mod ripple;
pub mod running;
pub mod satin;
pub mod tartan;
pub mod travel;
pub mod underlay;

use crate::geom::Point;
use crate::model::{FabricProfile, Object, StitchParams};
use crate::plan::flags;

pub type Run = Vec<(Point, u8)>;

/// Adds a needle point to a run, unless the run is already there (within 1e-6 mm).
pub(crate) fn push(run: &mut Run, p: Point, f: u8) {
    if let Some(&(last, _)) = run.last() {
        if last.dist(p) < 1e-6 {
            return;
        }
    }
    run.push((p, f));
}

/// Sews on from where the run is (the first point of `path`) along `path`, in
/// running stitches of at most `len` mm, each flagged `f`.
pub(crate) fn sew_along(run: &mut Run, path: &[Point], len: f64, f: u8) {
    for q in running::running_stitch(path, len, 0.1).into_iter().skip(1) {
        push(run, q, f);
    }
}

/// A closed ring (its first point not repeated at the end) begun at its point
/// nearest `t`: a new vertex there, unless a vertex is that close already.
fn ring_from(mut ring: Vec<Point>, t: Point) -> Vec<Point> {
    let n = ring.len();
    if n < 2 {
        return ring;
    }
    let mut best = (f64::INFINITY, 0usize, t);
    for i in 0..n {
        let q = crate::geom::seg_project(t, ring[i], ring[(i + 1) % n]).1;
        if q.dist(t) < best.0 {
            best = (q.dist(t), i, q);
        }
    }
    let (_, i, q) = best;
    let k = if q.dist(ring[i]) < 0.05 {
        i
    } else if q.dist(ring[(i + 1) % n]) < 0.05 {
        (i + 1) % n
    } else {
        ring.insert(i + 1, q);
        i + 1
    };
    ring.rotate_left(k);
    ring
}

/// Orient one running-stitch polyline for the object's start/end points
/// (Ink/Stitch "starting point" / "ending point" commands).
fn orient_polyline(mut pts: Vec<Point>, closed: bool, start: Option<Point>, end: Option<Point>) -> Vec<Point> {
    if pts.len() < 2 {
        return pts;
    }
    if closed {
        // a pin (start, else end): begin right at the point of the outline
        // nearest it; only where the previous object ended: at the corner
        // nearest that
        let target = start.or(end);
        if let Some(t) = target {
            let mut ring = pts.clone();
            if ring.len() > 2 && ring[0].dist(*ring.last().unwrap()) < 1e-9 {
                ring.pop();
            }
            let pinned = start.is_none() || fill::START_PINNED.with(|c| c.get());
            let mut ring = if pinned {
                ring_from(ring, t)
            } else {
                let k = (0..ring.len()).min_by(|a, b| ring[*a].dist(t).total_cmp(&ring[*b].dist(t))).unwrap_or(0);
                ring.rotate_left(k);
                ring
            };
            let first = ring[0];
            ring.push(first);
            pts = ring;
        }
        return pts;
    }
    if flip_for(start, end, pts[0], *pts.last().unwrap()) {
        pts.reverse();
    }
    pts
}

/// Whether a line from `first` to `last` is better sewn backwards: it then
/// begins nearer the start point, or (without one) ends nearer the end point.
pub(crate) fn flip_for(start: Option<Point>, end: Option<Point>, first: Point, last: Point) -> bool {
    match (start, end) {
        (Some(s), _) => s.dist(last) < s.dist(first),
        (None, Some(e)) => e.dist(first) < e.dist(last),
        _ => false,
    }
}

/// How near an end a start or end pin counts as at that end (mm along the
/// line or column): the object is then sewn end to end, as without a pin.
pub const PIN_AT_END: f64 = 1.5;
/// How far off a line (beyond its stitches' reach either side) a pin may lie
/// and still begin or end it partway along (mm). The editor puts the pins on
/// the line; one dropped beside it only picks the nearer end, as it always did.
const PIN_ON_LINE: f64 = 1.0;

/// How a line is sewn (running, triple, zig-zag, stem), for beginning or
/// ending it partway along ([`line_between`]).
struct LineStitch<'a> {
    /// The line's stitches along a stretch (`true`: a closed loop), before
    /// passes and beans; the first point is the stretch's first point.
    sew: &'a dyn Fn(&[Point], bool) -> Vec<Point>,
    /// Stitch length of the travel along the middle of a line wider than it
    /// (zig-zag, stem); `None`: the travel goes in the line's own needle
    /// holes (running, triple).
    travel: Option<f64>,
    /// How far the stitches reach either side of the line (mm).
    half_width: f64,
    repeats: u32,
    beans: &'a [u32],
}

impl LineStitch<'_> {
    /// A sewn stretch with its passes and beans.
    fn finish(&self, s: Vec<Point>) -> Vec<Point> {
        running::bean_stitch_pattern(&running::repeat_path(&s, self.repeats), self.beans)
    }

    /// Travels along `under` — through `holes`, the needle holes of the line
    /// along it, else in short running stitches — then sews `line` over it.
    fn travel_then_sew(&self, run: &mut Run, under: &[Point], holes: Option<Vec<Point>>, line: Vec<Point>) {
        let way = match (holes, self.travel) {
            (Some(h), _) => h,
            (None, Some(len)) if under.len() >= 2 => running::running_stitch(under, len, 0.1),
            _ => vec![],
        };
        // the last travel stitch goes to the line's first needle point
        way[..way.len().saturating_sub(1)].iter().for_each(|q| push(run, *q, flags::TRAVEL));
        self.finish(line).into_iter().for_each(|q| push(run, q, 0));
    }
}

/// A line with a start or end pin partway along it, sewn so that all its
/// travel lies under stitching sewn after it. Only the user's own start pin
/// counts (`pinned`; else `start` is where the previous object ended, which
/// only picks an end). `None`: no pin is partway along, and the line is sewn
/// end to end as before ([`orient_polyline`]).
///
/// * Start S partway: the needle comes in at S, travels under the line to
///   its nearer end (with an end pin: the end away from it) and sews from there.
/// * End E partway: the line is sewn up to E, travels on under the rest to
///   the far end and sews back to E.
/// * Both: travel from S to one end, sew to E, travel on to the other end
///   and sew back to E — the ends picked for the least travel.
/// * Sewn there and back (an even number of passes): the line is a loop,
///   begun (and ended) at the pin with no travel at all.
/// * A closed loop with S and E: travel the shorter way from S to E, then
///   the whole loop from E round to E, the way it is drawn.
///
/// Travel goes in the line's own needle holes (running, triple) or in short
/// running stitches along its middle (zig-zag, stem), flagged as travel.
fn line_between(pts: &[Point], closed: bool, start: Option<Point>, pinned: bool, end: Option<Point>, how: &LineStitch) -> Option<Run> {
    use crate::geom::{cumulative_lengths, project, stretch};
    let mut pts = pts.to_vec();
    pts.dedup_by(|b, a| a.dist(*b) < 1e-9);
    if pts.len() < 2 {
        return None;
    }
    let sew = |q: &[Point]| (how.sew)(q, false);
    let even = how.repeats >= 2 && how.repeats.is_multiple_of(2);
    let reach = how.half_width + PIN_ON_LINE;
    let mut run: Run = Vec::new();
    if closed {
        // a pin alone is ring_from's: only a start and an end pin both on the loop
        let (Some(s), Some(e)) = (start.filter(|_| pinned), end) else { return None };
        let mut ring = pts;
        if ring.len() > 2 && ring[0].dist(*ring.last().unwrap()) < 1e-9 {
            ring.pop();
        }
        if even || ring.len() < 3 {
            return None;
        }
        let mut lp = ring_from(ring, s);
        lp.push(lp[0]);
        let cum = cumulative_lengths(&lp);
        let total = *cum.last()?;
        let ((_, s_off), (e_at, e_off)) = (project(&lp, &cum, s), project(&lp, &cum, e));
        if s_off > reach || e_off > reach || e_at.min(total - e_at) <= PIN_AT_END {
            return None;
        }
        // the loop as drawn: from E on round to S, then from S to E
        let (back, on) = (stretch(&lp, &cum, e_at, total), stretch(&lp, &cum, 0.0, e_at));
        // the travel goes the shorter way from S to E: the second stretch, or the first one backwards
        let along = e_at <= total / 2.0;
        let to_e: Vec<Point> = if along { on.clone() } else { back.iter().rev().copied().collect() };
        let (line, holes) = match how.travel {
            None => {
                let h = sew(&to_e);
                let line = if along {
                    let mut l = sew(&back);
                    l.extend(h.iter().skip(1));
                    l
                } else {
                    let mut l: Vec<Point> = h.iter().rev().copied().collect();
                    l.extend(sew(&on).into_iter().skip(1));
                    l
                };
                (line, Some(h))
            }
            Some(_) => {
                let mut l = back;
                l.extend(on.iter().skip(1));
                ((how.sew)(&l, true), None)
            }
        };
        how.travel_then_sew(&mut run, &to_e, holes, line);
        return Some(run);
    }
    let cum = cumulative_lengths(&pts);
    let total = *cum.last()?;
    let (first, last) = (pts[0], pts[pts.len() - 1]);
    // where a pin lies along the line, when it is on it and partway along
    let partway = |q: Point| {
        let (d, off) = project(&pts, &cum, q);
        (off <= reach && d > PIN_AT_END && d < total - PIN_AT_END).then_some(d)
    };
    let (s, e) = (start.filter(|_| pinned).and_then(partway), end.and_then(partway));
    if even {
        // there and back: from the pin to one end, back past it to the other, and back to it
        let at = s.or(e)?;
        let (ha, hb) = (sew(&stretch(&pts, &cum, 0.0, at)), sew(&stretch(&pts, &cum, at, total)));
        let mut lap = hb.clone();
        lap.extend(hb.iter().rev().skip(1));
        lap.extend(ha.iter().rev().skip(1));
        lap.extend(ha.iter().skip(1));
        let mut all = lap.clone();
        for _ in 1..how.repeats / 2 {
            all.extend(lap.iter().skip(1));
        }
        running::bean_stitch_pattern(&all, how.beans).into_iter().for_each(|q| push(&mut run, q, 0));
        return Some(run);
    }
    // sewn from the end X at arc length 0: the end away from E, else the end
    // nearer S (no end pin) or the start's end (no start pin partway)
    let flip = match (s, e) {
        (None, None) => return None,
        (Some(s), Some(e)) => e < s,
        (Some(s), None) => match end {
            Some(_) => flip_for(None, end, first, last),
            None => s > total / 2.0,
        },
        (None, Some(e)) => match start {
            Some(_) => flip_for(start, None, first, last),
            None => e < total / 2.0,
        },
    };
    let (pts, cum, s, e) = if flip {
        let r: Vec<Point> = pts.into_iter().rev().collect();
        let c = cumulative_lengths(&r);
        (r, c, s.map(|d| total - d), e.map(|d| total - d))
    } else {
        (pts, cum, s, e)
    };
    let s0 = s.unwrap_or(0.0);
    // the first stretch ends at E partway, else at the far end
    let c = e.unwrap_or(total).max(s0);
    let a2 = stretch(&pts, &cum, s0, c);
    let (line, under, holes) = match (s, how.travel) {
        (None, _) => (sew(&a2), vec![], None),
        // a hole at S, where the travel turns
        (Some(_), None) => {
            let h = sew(&stretch(&pts, &cum, 0.0, s0));
            let mut line = h.clone();
            line.extend(sew(&a2).into_iter().skip(1));
            (line, vec![], Some(h.into_iter().rev().collect()))
        }
        (Some(_), Some(_)) => {
            let mut a = stretch(&pts, &cum, 0.0, s0);
            let under = a.iter().rev().copied().collect();
            a.extend(a2.iter().skip(1));
            (sew(&a), under, None)
        }
    };
    how.travel_then_sew(&mut run, &under, holes, line);
    if c < total - 1e-6 {
        // E partway: under the rest to the far end, and back to E
        let b = stretch(&pts, &cum, total, c);
        let line = sew(&b);
        let under: Vec<Point> = b.iter().rev().copied().collect();
        let holes = how.travel.is_none().then(|| line.iter().rev().copied().collect());
        how.travel_then_sew(&mut run, &under, holes, line);
    }
    Some(run)
}

/// Generate the runs for one object.
pub fn generate(obj: &Object, fabric: &FabricProfile) -> Vec<Run> {
    #[cfg(feature = "prof")]
    let _prof_guard = crate::prof::Guard::new(prof_kind(obj));
    let runs = generate_plain(obj, fabric);
    if obj.patterns.is_empty() {
        runs
    } else {
        apply_patterns(runs, &obj.patterns)
    }
}

/// The generator an object goes to, for the profiler.
#[cfg(feature = "prof")]
fn prof_kind(obj: &Object) -> &'static str {
    use crate::model::FillMethod as M;
    match &obj.stitch {
        StitchParams::Fill(f) if f.gradient.is_some() => match f.method {
            M::Tatami => "gen fill gradient tatami",
            M::Curved => "gen fill gradient curved",
            M::Flow => "gen fill gradient flow",
            _ => "gen fill gradient other",
        },
        StitchParams::Fill(f) if f.ramp.is_some() => "gen fill ramp/blend",
        StitchParams::Fill(f) => match f.method {
            M::Tatami => "gen fill tatami",
            M::Contour | M::Spiral => "gen fill contour/spiral",
            M::Curved => "gen fill curved",
            M::Flow => "gen fill flow",
            M::Guided => "gen fill guided",
            M::Stipple | M::Meander | M::Hilbert => "gen fill texture",
            _ => "gen fill other",
        },
        StitchParams::Satin(_) => "gen satin",
        StitchParams::Running(_) => "gen running",
        StitchParams::Applique(_) => "gen applique",
        _ => "gen other",
    }
}

/// Ink/Stitch `apply_patterns`: fill (shape) patterns first, then stroke (line) patterns.
pub fn apply_patterns(mut runs: Vec<Run>, patterns: &[crate::model::StitchPattern]) -> Vec<Run> {
    use crate::geom::{point_in_rings, segment_intersection, Ring};
    for p in patterns.iter().filter(|p| p.remove) {
        let rings: Vec<Ring> = p.paths.iter().filter(|s| s.closed || s.nodes.len() >= 3).map(|s| s.flatten(0.05)).filter(|r| r.len() >= 3).collect();
        if rings.is_empty() {
            continue;
        }
        for run in &mut runs {
            let n = run.len();
            let keep: Vec<bool> = (0..n)
                .map(|i| {
                    let (q, f) = run[i];
                    if i == 0 || i + 1 == n || f != 0 || !point_in_rings(q, &rings) {
                        // ends, underlay, travel and locks, and points outside stay
                        return true;
                    }
                    // row ends and satin edges: where the stitching turns (by 70° or more)
                    let (a, b) = (q - run[i - 1].0, run[i + 1].0 - q);
                    let (la, lb) = (a.length(), b.length());
                    la > 1e-9 && lb > 1e-9 && a.dot(b) <= 0.35 * la * lb
                })
                .collect();
            let mut k = 0;
            run.retain(|_| {
                k += 1;
                keep[k - 1]
            });
        }
    }
    for p in patterns.iter().filter(|p| p.add) {
        let lines: Vec<Vec<Point>> = p
            .paths
            .iter()
            .map(|s| {
                let mut v = s.flatten(0.05);
                if s.closed && v.len() > 2 {
                    v.push(v[0]);
                }
                v
            })
            .filter(|v| v.len() >= 2)
            .collect();
        let interval: Vec<u32> = if p.interval.iter().any(|v| *v > 0) { p.interval.iter().map(|v| (*v).max(1)).collect() } else { vec![1] };
        for run in &mut runs {
            let mut out: Run = Vec::with_capacity(run.len());
            let (mut count, mut idx, mut in_interval) = (0u32, 0usize, interval[0]);
            for i in 0..run.len() {
                out.push(run[i]);
                if i + 1 == run.len() {
                    continue;
                }
                let (a, b) = (run[i].0, run[i + 1].0);
                let mut hits: Vec<(f64, Point)> = Vec::new();
                for l in &lines {
                    for w in l.windows(2) {
                        if let Some((t, q)) = segment_intersection(a, b, w[0], w[1]) {
                            if t > 1e-6 && t < 1.0 - 1e-6 {
                                hits.push((t, q));
                            }
                        }
                    }
                }
                hits.sort_by(|x, y| x.0.partial_cmp(&y.0).unwrap_or(std::cmp::Ordering::Equal));
                for (_, q) in hits {
                    count += 1;
                    if count <= p.offset {
                        continue;
                    }
                    if in_interval == interval[idx] {
                        out.push((q, run[i + 1].1));
                        in_interval = 1;
                        idx = (idx + 1) % interval.len();
                    } else {
                        in_interval += 1;
                    }
                }
            }
            *run = out;
        }
    }
    runs
}

fn generate_plain(obj: &Object, fabric: &FabricProfile) -> Vec<Run> {
    let start = obj.start.map(Point::from_arr);
    let end = obj.end.map(Point::from_arr);
    match &obj.stitch {
        StitchParams::None => vec![],
        StitchParams::Manual(m) => obj
            .paths
            .iter()
            .filter(|sp| !sp.nodes.is_empty())
            .map(|sp| {
                let pts: Vec<Point> = sp.nodes.iter().map(|n| n.point()).collect();
                let pts = running::split_long(&pts, m.max_length);
                running::bean_stitch_pattern(&pts, &m.bean_pattern).into_iter().map(|q| (q, 0u8)).collect()
            })
            .collect(),
        StitchParams::Running(p) if p.ripple.is_some() => {
            // ripples: the whole object at once (two rails make a satin ripple)
            let beans = p.beans();
            let runs: Vec<Run> = ripple::ripple_stitches(&obj.paths, p.ripple.as_ref().unwrap(), p)
                .into_iter()
                .map(|s| running::bean_stitch_pattern(&s, &beans).into_iter().map(|q| (q, 0u8)).collect())
                .collect();
            // a pin nearer where the ripple ends: sewn the other way round
            fill::from_the_nearer_end(runs, start.filter(|_| fill::START_PINNED.with(|c| c.get())), end)
        }
        StitchParams::Running(p) => {
            let n = obj.paths.len();
            let pinned = fill::START_PINNED.with(|c| c.get());
            obj.paths
                .iter()
                .enumerate()
                .filter_map(|(k, sp)| {
                    let pts = sp.flatten(0.02);
                    if pts.len() < 2 {
                        return None;
                    }
                    let len = p.stitch_length();
                    let beans = p.beans();
                    let sew = |pts: &[Point], closed: bool| match (&p.zigzag, &p.stem, &p.motif) {
                        (Some(z), _, _) => running::zigzag_stitch(pts, z.spacing, z.width, z.pull_comp, z.angle, p.tolerance, closed),
                        (None, Some(st), _) => decor::stem(pts, p.length, st.width),
                        (None, None, Some(m)) => decor::motif(pts, m.kind, m.size, p.length),
                        _ => running::running_stitch_with(pts, &len, p.tolerance, k as u64),
                    };
                    let how = LineStitch {
                        sew: &sew,
                        travel: (p.zigzag.is_some() || p.stem.is_some()).then(|| len.main().clamp(1.0, 3.0)),
                        half_width: match (&p.zigzag, &p.stem) {
                            (Some(z), _) => z.width / 2.0 + z.pull_comp.max(0.0),
                            (None, Some(st)) => st.width / 2.0,
                            _ => 0.0,
                        },
                        repeats: p.repeats,
                        beans: &beans,
                    };
                    // start applies to the first sub-path, end to the last
                    let (s, e) = (if k == 0 { start } else { None }, if k + 1 == n { end } else { None });
                    // a pin partway along (not a motif: its shapes face the way it is sewn)
                    if p.motif.is_none() {
                        if let Some(run) = line_between(&pts, sp.closed, s, pinned, e, &how) {
                            return Some(run);
                        }
                    }
                    let pts = orient_polyline(pts, sp.closed, s, e);
                    Some(how.finish(sew(&pts, sp.closed)).into_iter().map(|q| (q, 0u8)).collect())
                })
                .collect()
        }
        // a satin with its foam block is sewn over 3D foam, one with its layered block in layers
        StitchParams::Satin(p) if p.foam.is_some() => foam::foam(&obj.paths, p, fabric),
        StitchParams::Satin(p) if p.layered.is_some() => layered3d::layered3d(&obj.paths, p, fabric),
        StitchParams::Satin(p) => {
            let mut p = p.clone();
            // only a pin begins a satin partway along (where the previous
            // object ended just picks the nearer end)
            let pin = start.filter(|_| fill::START_PINNED.with(|c| c.get()));
            // a closed centre line begins at the point nearest the pin
            let usable: Vec<&crate::model::SubPath> = obj.paths.iter().filter(|s| s.nodes.len() >= 2).collect();
            if let ([ring], Some(t)) = (usable.as_slice(), pin.or(end)) {
                if ring.closed {
                    let mut pts = ring.flatten(0.05);
                    if pts.len() > 2 && pts[0].dist(*pts.last().unwrap()) < 1e-9 {
                        pts.pop();
                    }
                    let paths = vec![crate::model::SubPath::polyline(&ring_from(pts, t), true)];
                    // started at the start pin, it can still end at an end pin
                    return satin::satin_between(&paths, &p, fabric, None, if pin.is_some() { end } else { None });
                }
            }
            if start.is_some() || end.is_some() {
                if let Some(geo) = satin::satin_geometry(&obj.paths, &p) {
                    let ends = (|| {
                        let (f0, f1) = geo.sections.first()?;
                        let (l0, l1) = geo.sections.last()?;
                        let a = f0.first()?.lerp(*f1.first()?, 0.5);
                        let b = l0.last()?.lerp(*l1.last()?, 0.5);
                        Some((a, b))
                    })();
                    if let Some((a, b)) = ends {
                        let flip = match (start, end) {
                            (Some(s), _) => s.dist(b) < s.dist(a),
                            (None, Some(e)) => e.dist(a) < e.dist(b),
                            _ => false,
                        };
                        if flip {
                            p.reverse = !p.reverse;
                        }
                    }
                }
            }
            satin::satin_between(&obj.paths, &p, fabric, pin, end)
        }
        StitchParams::Applique(p) => applique::applique(&obj.paths, p, fabric.pull_comp, fabric.density_scale),
        StitchParams::Fill(p) => fill::fill_on(&obj.paths, p, fabric, start, end),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geom::pt;
    use crate::model::*;

    fn obj(paths: Vec<SubPath>, stitch: StitchParams, start: Option<[f64; 2]>, end: Option<[f64; 2]>) -> Object {
        Object { start, end, ..Object::new("o", "t", paths, stitch) }
    }

    fn first_last(runs: &[Run]) -> (Point, Point) {
        (runs.first().unwrap().first().unwrap().0, runs.last().unwrap().last().unwrap().0)
    }

    #[test]
    fn running_respects_start_and_end() {
        let line = vec![SubPath::polyline(&[pt(0.0, 0.0), pt(20.0, 0.0)], false)];
        let st = StitchParams::Running(RunningParams::default());
        let (a, _) = first_last(&generate(&obj(line.clone(), st.clone(), Some([19.0, 0.0]), None), &Fabric::Cotton.profile()));
        assert!(a.dist(pt(20.0, 0.0)) < 1e-6, "starts at the end nearest the start point");
        let (_, b) = first_last(&generate(&obj(line, st, None, Some([1.0, 0.0])), &Fabric::Cotton.profile()));
        assert!(b.dist(pt(0.0, 0.0)) < 1e-6, "ends at the end nearest the end point");
    }

    #[test]
    fn satin_reverses_for_start() {
        let line = vec![SubPath::polyline(&[pt(0.0, 0.0), pt(30.0, 0.0)], false)];
        let st = StitchParams::Satin(SatinParams { center_walk: false, ..Default::default() });
        let (a, _) = first_last(&generate(&obj(line, st, Some([30.0, 0.0]), None), &Fabric::Cotton.profile()));
        assert!(a.x > 28.0, "satin starts at the far end: {a:?}");
    }

    #[test]
    fn fill_starts_and_ends_near_points() {
        let sq = vec![SubPath::polyline(&[pt(0.0, 0.0), pt(20.0, 0.0), pt(20.0, 20.0), pt(0.0, 20.0)], true)];
        let st = StitchParams::Fill(FillParams { underlay: false, ..Default::default() });
        let runs = generate(&obj(sq, st, Some([19.0, 19.0]), Some([1.0, 1.0])), &Fabric::Cotton.profile());
        let (a, b) = first_last(&runs);
        assert!(a.dist(pt(20.0, 20.0)) < 2.0, "start {a:?}");
        assert!(b.dist(pt(1.0, 1.0)) < 0.5, "end {b:?}");
    }

    #[test]
    fn every_fill_starts_at_a_start_point_alone() {
        // a pin in the bottom right corner, nothing else: one-way tatami turns
        // round, a maze is mirrored, a stipple tours from it, a sunburst's
        // first ray points at it (cross stitch: the nearest row, left to right)
        use FillMethod::*;
        let sq = vec![SubPath::polyline(&[pt(0.0, 0.0), pt(20.0, 0.0), pt(20.0, 20.0), pt(0.0, 20.0)], true)];
        for m in [Tatami, Contour, Spiral, Radial, Hilbert, Stipple, Meander, Guided, Circular, Flow, Curved] {
            for under in [false, true] {
                let st = StitchParams::Fill(FillParams { method: m, underlay: under, ..Default::default() });
                let (a, _) = first_last(&generate(&obj(sq.clone(), st, Some([19.0, 19.0]), None), &Fabric::Cotton.profile()));
                assert!(a.dist(pt(19.0, 19.0)) < 2.5, "{m:?}, underlay {under}: starts at {a:?}");
            }
        }
    }

    #[test]
    fn satin_starts_and_ends_partway_along() {
        let fab = Fabric::Cotton.profile();
        let line = vec![SubPath::polyline(&[pt(0.0, 0.0), pt(30.0, 0.0), pt(30.0, 20.0)], false)];
        let rails = vec![SubPath::polyline(&[pt(0.0, 0.0), pt(30.0, 0.0)], false), SubPath::polyline(&[pt(0.0, 4.0), pt(30.0, 4.0)], false)];
        for method in [SatinMethod::Satin, SatinMethod::EStitch, SatinMethod::SStitch, SatinMethod::Zigzag] {
            let st = StitchParams::Satin(SatinParams { method, ..Default::default() });
            // the needle comes in at the pin and runs to the column's nearer end
            let runs = generate(&obj(line.clone(), st.clone(), Some([15.0, 0.0]), None), &fab);
            let (a, _) = first_last(&runs);
            assert!(a.dist(pt(15.0, 0.0)) < 0.5, "{method:?}: starts at {a:?}");
            // the cover ends at the end pin
            let (_, b) = first_last(&generate(&obj(line.clone(), st.clone(), None, Some([15.0, 0.0])), &fab));
            assert!(b.dist(pt(15.0, 0.0)) < 2.0, "{method:?}: ends at {b:?}");
            // every bit of the column is still covered: as many cover stitches
            let cover = |r: &[Run]| r.iter().flatten().filter(|x| x.1 == 0).count();
            assert_eq!(cover(&runs), cover(&generate(&obj(line.clone(), st.clone(), None, None), &fab)), "{method:?}");
        }
        let st = StitchParams::Satin(SatinParams::default());
        let (a, b) = first_last(&generate(&obj(rails, st.clone(), Some([10.0, 2.0]), Some([20.0, 3.0])), &fab));
        assert!(a.dist(pt(10.0, 2.0)) < 0.5 && b.dist(pt(20.0, 2.0)) < 2.5, "two sides: {a:?} → {b:?}");
        // a closed satin begins at the pin
        let ring = vec![SubPath::polyline(&[pt(0.0, 0.0), pt(20.0, 0.0), pt(20.0, 20.0), pt(0.0, 20.0)], true)];
        let (a, _) = first_last(&generate(&obj(ring, st, Some([20.0, 10.0]), None), &fab));
        assert!(a.dist(pt(20.0, 10.0)) < 0.5, "closed: {a:?}");
    }

    #[test]
    fn a_closed_line_starts_right_at_the_pin() {
        let ring = vec![SubPath::polyline(&[pt(0.0, 0.0), pt(20.0, 0.0), pt(20.0, 20.0), pt(0.0, 20.0)], true)];
        let st = StitchParams::Running(RunningParams::default());
        let (a, b) = first_last(&generate(&obj(ring, st, Some([21.0, 10.0]), None), &Fabric::Cotton.profile()));
        assert!(a.dist(pt(20.0, 10.0)) < 1e-6 && b.dist(pt(20.0, 10.0)) < 1e-6, "{a:?} … {b:?}");
    }

    /// The needle points of a line object with these pins, one run.
    fn line_run(stitch: &StitchParams, start: Option<[f64; 2]>, end: Option<[f64; 2]>) -> Run {
        let line = vec![SubPath::polyline(&[pt(0.0, 0.0), pt(30.0, 0.0)], false)];
        let runs = generate(&obj(line, stitch.clone(), start, end), &Fabric::Cotton.profile());
        assert_eq!(runs.len(), 1);
        runs.into_iter().next().unwrap()
    }

    /// Every travel point of a run lies in a needle hole of its line, under it.
    fn travel_in_holes(run: &Run) -> bool {
        run.iter().filter(|x| x.1 & crate::plan::flags::TRAVEL != 0).all(|t| run.iter().any(|x| x.1 == 0 && x.0.dist(t.0) < 1e-6))
    }

    /// The stretches of the line sewn (not travelled), in order: (from x, to x).
    fn sewn_stretches(run: &Run) -> Vec<(f64, f64)> {
        let mut out: Vec<(f64, f64)> = Vec::new();
        let mut cur: Option<(f64, f64)> = None;
        for w in run.windows(2) {
            if w[0].1 == 0 && w[1].1 == 0 {
                let (a, b) = (w[0].0.x, w[1].0.x);
                cur = match cur {
                    Some((f, t)) if (b - t) * (t - f) >= 0.0 || (t - f).abs() < 1e-9 => Some((f, b)),
                    Some(c) => {
                        out.push(c);
                        Some((a, b))
                    }
                    None => Some((a, b)),
                };
            } else if let Some(c) = cur.take() {
                out.push(c);
            }
        }
        out.extend(cur);
        let r = |v: f64| (v * 1000.0).round() / 1000.0;
        out.into_iter().map(|(a, b)| (r(a), r(b))).collect()
    }

    #[test]
    fn a_line_starts_partway_along_with_its_travel_in_its_own_holes() {
        let st = StitchParams::Running(RunningParams::default());
        let run = line_run(&st, Some([12.0, 0.0]), None);
        // in at the pin, back under the line to the nearer end, then end to end
        assert!(run[0].0.dist(pt(12.0, 0.0)) < 1e-9 && run[0].1 & crate::plan::flags::TRAVEL != 0, "{:?}", run[0]);
        let travel: Vec<f64> = run.iter().take_while(|x| x.1 != 0).map(|x| x.0.x).collect();
        assert!(travel.windows(2).all(|w| w[1] < w[0]) && travel.len() >= 4, "travel {travel:?}");
        assert!(run[travel.len()].0.dist(pt(0.0, 0.0)) < 1e-9, "the line begins at the end the travel reached");
        assert!(run.iter().all(|x| x.0.y.abs() < 1e-9), "on the line");
        assert!(travel_in_holes(&run));
        assert_eq!(sewn_stretches(&run), vec![(0.0, 30.0)]);
        // the travel is sewn over: no stitch longer than the line's
        assert!(run.windows(2).all(|w| w[0].0.dist(w[1].0) < 2.6));
        // nearer the other end: travel to that one
        let run = line_run(&st, Some([20.0, 0.0]), None);
        assert_eq!(sewn_stretches(&run), vec![(30.0, 0.0)]);
    }

    #[test]
    fn a_line_ends_partway_along() {
        let st = StitchParams::Running(RunningParams::default());
        // sewn up to the pin, on under the rest to the far end and back to it
        let run = line_run(&st, None, Some([20.0, 0.0]));
        assert!(run.last().unwrap().0.dist(pt(20.0, 0.0)) < 1e-9);
        assert_eq!(sewn_stretches(&run), vec![(0.0, 20.0), (30.0, 20.0)]);
        assert!(travel_in_holes(&run));
        // a start pin at an end picks where it begins
        let run = line_run(&st, Some([30.0, 0.0]), Some([20.0, 0.0]));
        assert_eq!(sewn_stretches(&run), vec![(30.0, 20.0), (0.0, 20.0)]);
        // both partway along: the least travel, all of it under the line
        let run = line_run(&st, Some([10.0, 0.0]), Some([20.0, 0.0]));
        assert!(run[0].0.dist(pt(10.0, 0.0)) < 1e-9 && run.last().unwrap().0.dist(pt(20.0, 0.0)) < 1e-9);
        assert_eq!(sewn_stretches(&run), vec![(0.0, 20.0), (30.0, 20.0)]);
        assert!(travel_in_holes(&run));
        let run = line_run(&st, Some([20.0, 0.0]), Some([10.0, 0.0]));
        assert_eq!(sewn_stretches(&run), vec![(30.0, 10.0), (0.0, 10.0)]);
    }

    #[test]
    fn pins_at_the_ends_or_beside_the_line_sew_it_as_before() {
        let st = StitchParams::Running(RunningParams { length_pattern: vec![2.0, 1.0], ..Default::default() });
        let plain = line_run(&st, None, None);
        let back = line_run(&st, Some([30.0, 0.0]), None);
        assert!(back[0].0.dist(pt(30.0, 0.0)) < 1e-9);
        assert_eq!(line_run(&st, Some([0.5, 0.0]), None), plain, "within reach of an end");
        assert_eq!(line_run(&st, Some([29.0, 0.0]), Some([1.2, 0.0])), back);
        assert_eq!(line_run(&st, Some([14.0, 3.0]), None), plain, "beside the line: only the nearer end");
        // where the previous object ended picks an end only
        fill::START_PINNED.with(|c| c.set(false));
        let auto = line_run(&st, Some([20.0, 0.0]), None);
        fill::START_PINNED.with(|c| c.set(true));
        assert_eq!(auto, back);
    }

    #[test]
    fn every_line_type_but_a_motif_starts_and_ends_partway_along() {
        let base = RunningParams::default();
        let kinds = [
            ("triple", RunningParams { bean_repeats: 2, ..base.clone() }, true),
            ("three passes", RunningParams { repeats: 3, ..base.clone() }, true),
            ("random", RunningParams { random_length: 30.0, ..base.clone() }, true),
            ("zig-zag", RunningParams { zigzag: Some(ZigzagParams::default()), ..base.clone() }, false),
            ("stem", RunningParams { stem: Some(StemParams { width: 1.5 }), ..base.clone() }, false),
        ];
        for (name, p, holes) in kinds {
            let st = StitchParams::Running(p);
            let run = line_run(&st, Some([12.0, 0.0]), Some([22.0, 0.0]));
            assert!(run[0].0.dist(pt(12.0, 0.0)) < 1e-9, "{name}: in at the pin");
            let last = run.last().unwrap().0;
            assert!((last.x - 22.0).abs() < 0.5, "{name}: out at the pin, {last:?}");
            // travel only along the middle of the line, under the stitches to come
            let travel: Vec<Point> = run.iter().filter(|x| x.1 & crate::plan::flags::TRAVEL != 0).map(|x| x.0).collect();
            assert!(travel.len() >= 3 && travel.iter().all(|q| q.y.abs() < 1e-9), "{name}: {travel:?}");
            assert!(!holes || travel_in_holes(&run), "{name}: in the holes");
            // every bit of the line is sewn
            let sewn: Vec<f64> = run.iter().filter(|x| x.1 == 0).map(|x| x.0.x).collect();
            let (lo, hi) = sewn.iter().fold((f64::MAX, f64::MIN), |(a, b), x| (a.min(*x), b.max(*x)));
            assert!(lo < 0.5 && hi > 29.5, "{name}: {lo}..{hi}");
            // the travel is all before each stretch is sewn: at most two stretches of it
            let flips = run.windows(2).filter(|w| (w[0].1 == 0) != (w[1].1 == 0)).count();
            assert!(flips <= 3, "{name}: {flips}");
        }
        // a motif faces the way it is sewn: from one end
        let motif = StitchParams::Running(RunningParams { motif: Some(MotifParams::default()), ..base });
        assert_eq!(line_run(&motif, Some([18.0, 0.0]), None), line_run(&motif, Some([30.0, 0.0]), None));
    }

    #[test]
    fn a_line_sewn_there_and_back_begins_at_its_pin() {
        let st = StitchParams::Running(RunningParams { repeats: 2, ..Default::default() });
        let run = line_run(&st, Some([12.0, 0.0]), None);
        assert!(run[0].0.dist(pt(12.0, 0.0)) < 1e-9 && run.last().unwrap().0.dist(pt(12.0, 0.0)) < 1e-9);
        assert!(run.iter().all(|x| x.1 == 0), "no travel: every stretch is sewn twice");
        assert_eq!(sewn_stretches(&run), vec![(12.0, 30.0), (30.0, 0.0), (0.0, 12.0)]);
        // an end pin alone: there it begins and ends
        let run = line_run(&st, None, Some([20.0, 0.0]));
        assert!(run[0].0.dist(pt(20.0, 0.0)) < 1e-9 && run.last().unwrap().0.dist(pt(20.0, 0.0)) < 1e-9);
    }

    #[test]
    fn a_closed_line_with_both_pins_travels_the_short_way_under_it() {
        let ring = vec![SubPath::polyline(&[pt(0.0, 0.0), pt(20.0, 0.0), pt(20.0, 20.0), pt(0.0, 20.0)], true)];
        for (zig, name) in [(None, "running"), (Some(ZigzagParams::default()), "zig-zag")] {
            let st = StitchParams::Running(RunningParams { zigzag: zig.clone(), ..Default::default() });
            let runs = generate(&obj(ring.clone(), st, Some([20.0, 10.0]), Some([10.0, 0.0])), &Fabric::Cotton.profile());
            let run = &runs[0];
            assert!(run[0].0.dist(pt(20.0, 10.0)) < 1e-9, "{name}: {:?}", run[0]);
            assert!(run.last().unwrap().0.dist(pt(10.0, 0.0)) < 1.5, "{name}: {:?}", run.last());
            // back the short way, by (20, 0): never past the top
            let travel: Vec<Point> = run.iter().filter(|x| x.1 & crate::plan::flags::TRAVEL != 0).map(|x| x.0).collect();
            assert!(travel.iter().all(|q| q.y <= 10.0 + 1e-9 && q.x >= 10.0 - 1e-9), "{name}: {travel:?}");
            assert!(zig.is_some() || travel_in_holes(run), "{name}");
            // the loop is sewn the way it is drawn: from E along the bottom towards (20, 0), against the travel
            let sewn: Vec<Point> = run.iter().filter(|x| x.1 & crate::plan::flags::TRAVEL == 0).map(|x| x.0).take(6).collect();
            assert!(sewn[0].x < 10.5 && sewn[5].x > sewn[0].x + 0.5, "{name}: {sewn:?}");
        }
    }
}

#[cfg(test)]
mod pattern_tests {
    use super::*;
    use crate::geom::pt;
    use crate::model::*;

    fn obj(paths: Vec<SubPath>, stitch: StitchParams, patterns: Vec<StitchPattern>) -> Object {
        Object { patterns, ..Object::new("o", "t", paths, stitch) }
    }
    fn pts(o: &Object) -> Vec<Point> {
        generate(o, &Fabric::Cotton.profile()).into_iter().flatten().map(|x| x.0).collect()
    }

    #[test]
    fn line_patterns_add_points_where_stitches_cross_them() {
        let line = vec![SubPath::polyline(&[pt(0.0, 0.0), pt(20.0, 0.0)], false)];
        let run = StitchParams::Running(RunningParams { length: 5.0, ..Default::default() });
        let marks = |interval: Vec<u32>, offset: u32| StitchPattern {
            paths: (1..8).map(|k| SubPath::polyline(&[pt(k as f64 * 2.3, -1.0), pt(k as f64 * 2.3, 1.0)], false)).collect(),
            add: true,
            remove: false,
            interval,
            offset,
        };
        let plain = pts(&obj(line.clone(), run.clone(), vec![]));
        let all = pts(&obj(line.clone(), run.clone(), vec![marks(vec![], 0)]));
        assert_eq!(all.len(), plain.len() + 7, "a point at every crossing");
        assert!(all.iter().any(|p| (p.x - 2.3).abs() < 1e-9));
        let every_other = pts(&obj(line.clone(), run.clone(), vec![marks(vec![2], 0)]));
        assert_eq!(every_other.len(), plain.len() + 4, "every second crossing, the first included (Ink/Stitch)");
        let skipped = pts(&obj(line, run, vec![marks(vec![], 3)]));
        assert_eq!(skipped.len(), plain.len() + 4, "the first three skipped");
    }

    #[test]
    fn shape_patterns_leave_out_points_inside_but_keep_row_ends() {
        let sq = vec![SubPath::polyline(&[pt(0.0, 0.0), pt(30.0, 0.0), pt(30.0, 30.0), pt(0.0, 30.0)], true)];
        let fill = StitchParams::Fill(FillParams { underlay: false, ..Default::default() });
        let hole = StitchPattern {
            paths: vec![SubPath::polyline(&[pt(10.0, 10.0), pt(20.0, 10.0), pt(20.0, 20.0), pt(10.0, 20.0)], true)],
            add: false,
            remove: true,
            interval: vec![],
            offset: 0,
        };
        // the rows' needle points (travel under the rows is kept, as its points are)
        let rows = |o: &Object| -> Vec<Point> { generate(o, &Fabric::Cotton.profile()).into_iter().flatten().filter(|x| x.1 == 0).map(|x| x.0).collect() };
        let inside = |v: &[Point]| v.iter().filter(|p| p.x > 10.5 && p.x < 19.5 && p.y > 10.5 && p.y < 19.5).count();
        let plain = rows(&obj(sq.clone(), fill.clone(), vec![]));
        let holed = rows(&obj(sq, fill, vec![hole]));
        assert!(inside(&plain) > 20);
        assert_eq!(inside(&holed), 0, "no needle points inside the pattern");
        assert!(holed.len() < plain.len());
    }
}
