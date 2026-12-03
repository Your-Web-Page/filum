//! Region operations on stitched areas: what an object covers, the
//! difference of a fill and the objects stacked on top of it (remove
//! overlaps), outward offsets of a union of objects (outlines,
//! appliqué backing, basting contours) and shape booleans.
//!
//! The operations are exact polygon booleans and round-join offsets
//! ([`crate::clip`], Clipper2), robust for self-intersections, holes and
//! overlapping sub-paths.

use crate::clip;
use crate::geom::{closed, point_in_ring, point_in_rings, resample_max, rings_bounds, signed_area, BoundaryDist, CellMap, Point, Rect, Ring};
use crate::model::{Object, StitchParams};
use crate::stitches::fill::fill_rings;
use crate::stitches::satin::{columns, mean_width, plot_points_on_rails, satin_geometry};

/// Area an object puts thread on.
#[derive(Debug, Clone)]
pub enum Cover {
    /// Even-odd filled region.
    Area(Vec<Ring>),
    /// Simple polygons, each filled on its own (satin sections).
    Polys(Vec<Ring>),
    /// A line of stitches with a half-width.
    Band { pts: Vec<Point>, half: f64 },
}

impl Cover {
    fn bounds(&self) -> Rect {
        match self {
            Cover::Area(r) | Cover::Polys(r) => rings_bounds(r),
            Cover::Band { pts, half } => Rect::of_points(pts).grow(*half),
        }
    }
}

/// What an object covers. Running stitch counts as a thin band.
pub fn object_cover(obj: &Object) -> Vec<Cover> {
    match &obj.stitch {
        StitchParams::Fill(_) | StitchParams::None => {
            let rings = fill_rings(&obj.paths);
            if rings.is_empty() {
                vec![]
            } else {
                vec![Cover::Area(rings)]
            }
        }
        StitchParams::Applique(a) => {
            let rings = fill_rings(&obj.paths);
            let mut out = vec![];
            if !rings.is_empty() {
                for r in &rings {
                    let mut pts = r.clone();
                    pts.push(r[0]);
                    out.push(Cover::Band { pts, half: (a.cover_width * 0.5 + a.cover_offset.abs()).max(0.2) });
                }
                out.push(Cover::Area(rings));
            }
            out
        }
        StitchParams::Satin(p) => {
            let groups = columns(&obj.paths, p);
            let mut polys = Vec::new();
            for g in groups {
                let single = crate::model::SatinParams { multi: false, ..p.clone() };
                if let Some(geo) = satin_geometry(&g, &single) {
                    for (a, b) in geo.sections {
                        let mut ring = a.clone();
                        ring.extend(b.iter().rev());
                        if ring.len() >= 3 {
                            polys.push(ring);
                        }
                    }
                }
            }
            if polys.is_empty() {
                vec![]
            } else {
                vec![Cover::Polys(polys)]
            }
        }
        StitchParams::Running(_) | StitchParams::Manual(_) => {
            // a zig-zag line covers its width
            let half = match &obj.stitch {
                StitchParams::Running(r) => r.zigzag.as_ref().map_or(0.3, |z| (z.width * 0.5 + z.pull_comp).max(0.3)),
                _ => 0.3,
            };
            obj.paths
                .iter()
                .map(|sp| {
                    let mut pts = sp.flatten(0.05);
                    if sp.closed && pts.len() > 2 {
                        pts.push(pts[0]);
                    }
                    Cover::Band { pts, half }
                })
                .collect()
        }
    }
}

pub fn covers_bounds(covers: &[Cover]) -> Rect {
    covers.iter().fold(Rect::EMPTY, |r, c| r.union(&c.bounds()))
}

/// The region a cover puts thread on.
fn cover_region(c: &Cover) -> clip::Region {
    match c {
        Cover::Area(r) => clip::region(r),
        Cover::Polys(p) => clip::polygons(p),
        Cover::Band { pts, half } => clip::band(pts, *half),
    }
}

fn covers_region(covers: &[Cover]) -> clip::Region {
    let parts: Vec<clip::Region> = covers.iter().map(cover_region).collect();
    clip::union_all(&parts)
}

/// Visible parts narrower than twice this (mm) are slivers of the clipping
/// (two outlines drawn along the same edge), not something to sew.
const SLIVER: f64 = 0.15;
/// Gaps between two covers narrower than twice this (mm) are where they
/// meet (outlines drawn along each other, flattened apart), not a gap.
const HAIRLINE: f64 = 0.05;

/// `area` minus the covers, reaching `margin` mm under the upper objects
/// next to what stays visible (no gaps when the fabric moves). Only next to
/// it: where the lower and the upper object share an outline nothing of the
/// lower one shows, and a margin-wide strip along that edge would be sewn
/// for nothing — its underlay and travel piling up in a strip too narrow to
/// fill. `None` when nothing overlaps (keep the original shape). `_res` is
/// kept for API compatibility (the operations are exact).
pub fn subtract(area: &[Ring], covers: &[Cover], margin: f64, _res: f64) -> Option<Vec<Ring>> {
    subtract_min(area, covers, margin, 0.0)
}

/// `subtract`, without the leftover pieces and holes smaller than
/// `min_fragment` mm²: a piece that small isn't worth a jump, and a hole that
/// small isn't worth cutting (the stitches under it stay). Only what the
/// covers made is tidied: a narrow tip, a small piece or a small hole of the
/// shape as drawn, away from every cover, stays as it is.
pub fn subtract_min(area: &[Ring], covers: &[Cover], margin: f64, min_fragment: f64) -> Option<Vec<Ring>> {
    crate::prof!("region: subtract_min");
    let a = clip::region(area);
    let total = clip::area(&a);
    if total <= 1e-9 {
        return None;
    }
    let covered = covers_region(covers);
    // nothing of it lies under the covers: nothing to cut
    if clip::area(&clip::intersect(&a, &covered)) < 1e-4 {
        return None;
    }
    let margin = margin.max(0.0);
    // where the cut changes the shape: the covers and a little round them
    let near = clip::offset(&covered, margin + 2.0 * SLIVER + 0.1);
    let rest = if margin > 0.0 {
        // what shows, without slivers, grown back by the margin under the covers
        let visible = clip::difference(&a, &covered);
        let opened = clip::offset(&clip::offset(&visible, -SLIVER), SLIVER);
        // a sliver along the fill's own outline is the clipping's (an upper
        // object drawn along the same edge), but one between two covers is a
        // gap in them where this fill shows: it stays, with its margin. Away
        // from the covers a sliver is the shape's own (a pointed tip): it stays
        let slivers = clip::difference(&visible, &opened);
        let kept = if clip::area(&slivers) > 1e-6 {
            let edge = clip::difference(&a, &clip::offset(&a, -(2.0 * SLIVER + 0.05)));
            let between = clip::difference(&slivers, &edge);
            // hairlines of two outlines meeting (rounding) are no gap
            let between = clip::offset(&clip::offset(&between, -HAIRLINE), HAIRLINE);
            let own = clip::difference(&slivers, &near);
            let mut kept = opened;
            for extra in [between, own] {
                if clip::area(&extra) > 1e-6 {
                    kept = clip::union(&kept, &extra);
                }
            }
            kept
        } else {
            opened
        };
        clip::intersect(&a, &clip::offset(&kept, margin))
    } else {
        clip::difference(&a, &covered)
    };
    if total - clip::area(&rest) < 1e-4 {
        return None;
    }
    let mut rings = clip::rings(&rest);
    if min_fragment > 0.0 {
        // a small piece or hole the covers made goes; one of the shape as drawn stays: away
        // from every cover, or a piece that is most of the drawn part it lies in (a small
        // shape drawn that small, with a little of it under a cover)
        // a hole: inside an odd number of the other rings
        let hole = |g: &Ring, set: &[Ring]| set.iter().filter(|h| !std::ptr::eq(*h, g) && crate::geom::point_in_ring(g[0], h)).count() % 2 == 1;
        let drawn = clip::rings(&a);
        let pieces: Vec<&Ring> = drawn.iter().filter(|d| !hole(d, &drawn)).collect();
        let all = rings.clone();
        let made = |g: &Ring| {
            let r = clip::region(std::slice::from_ref(g));
            if clip::area(&clip::intersect(&r, &near)) <= 1e-6 {
                return false;
            }
            let own = signed_area(g).abs();
            hole(g, &all)
                || !pieces.iter().any(|d| {
                    let whole = signed_area(d).abs();
                    own >= 0.5 * whole && clip::area(&clip::intersect(&r, &clip::region(std::slice::from_ref(*d)))) > 0.5 * own
                })
        };
        rings.retain(|g| g.len() >= 3 && (signed_area(g).abs() >= min_fragment || !made(g)));
        // nothing left to cut after all
        if !rings.is_empty() && (total - clip::area(&clip::region(&rings))).abs() < 1e-4 {
            return None;
        }
    }
    Some(rings)
}

/// Do two sets of covers overlap (by more than a hair: objects that only
/// meet along an edge don't)?
pub fn covers_overlap(a: &[Cover], b: &[Cover]) -> bool {
    if a.is_empty() || b.is_empty() || !covers_bounds(a).intersects(&covers_bounds(b)) {
        return false;
    }
    clip::area(&clip::intersect(&covers_region(a), &covers_region(b))) > 0.01
}

/// Does any part of the covers reach this wide (mm)? An outline or a thin
/// border has no part as wide as a fill.
pub fn has_width(covers: &[Cover], width: f64) -> bool {
    if width <= 0.0 {
        return true;
    }
    let r = covers_region(covers);
    clip::area(&clip::offset(&r, -width / 2.0)) > 1e-6
}

/// Lines with the parts under the covers taken out; they still reach
/// `margin` mm under a cover. Pieces shorter than `min_len` mm are dropped.
/// `None` when nothing is hidden.
pub fn clip_lines(lines: &[Vec<Point>], covers: &[Cover], margin: f64, min_len: f64) -> Option<Vec<Vec<Point>>> {
    let hidden = clip::rings(&clip::offset(&covers_region(covers), -margin.max(0.0)));
    if hidden.is_empty() {
        return None;
    }
    let inside = |p: Point| point_in_rings(p, &hidden);
    let mut out: Vec<Vec<Point>> = Vec::new();
    let mut cut = false;
    for line in lines {
        let mut piece: Vec<Point> = Vec::new();
        let flush = |piece: &mut Vec<Point>, out: &mut Vec<Vec<Point>>| {
            if piece.len() >= 2 && crate::geom::polyline_length(piece) >= min_len {
                out.push(std::mem::take(piece));
            } else {
                piece.clear();
            }
        };
        for w in line.windows(2) {
            let (a, b) = (w[0], w[1]);
            let n = ((a.dist(b) / 0.2).ceil() as usize).max(1);
            for k in 0..=n {
                if k == 0 && !piece.is_empty() {
                    continue;
                }
                let p = a.lerp(b, k as f64 / n as f64);
                if inside(p) {
                    cut = true;
                    flush(&mut piece, &mut out);
                } else {
                    piece.push(p);
                }
            }
        }
        flush(&mut piece, &mut out);
    }
    if !cut {
        return None;
    }
    // back to the drawn corners: drop the 0.2 mm samples on straight stretches
    Some(out.into_iter().map(|l| simplify(&l)).collect())
}

/// Collinear points removed (the samples `clip_lines` adds).
fn simplify(pts: &[Point]) -> Vec<Point> {
    let mut out: Vec<Point> = Vec::with_capacity(pts.len());
    for &p in pts {
        if out.len() >= 2 {
            let (a, b) = (out[out.len() - 2], out[out.len() - 1]);
            let cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
            if cross.abs() < 1e-6 && (b.x - a.x) * (p.x - b.x) + (b.y - a.y) * (p.y - b.y) >= 0.0 {
                out.pop();
            }
        }
        out.push(p);
    }
    out
}

/// Union of the covers grown by `offset` mm (outline / backing / basting shape).
pub fn outline(covers: &[Cover], offset: f64, _res: f64) -> Vec<Ring> {
    clip::rings(&clip::offset(&covers_region(covers), offset))
}

/// How an outline around objects is drawn (patch borders, backings).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct OutlineOptions {
    /// Distance from the design (mm; negative = inside).
    pub offset: f64,
    /// Join pieces closer than twice this and fill notches narrower than it
    /// (a morphological closing before the offset; 0 = follow every gap).
    pub bridge: f64,
    /// Only the outer edge: no outlines around holes.
    pub outer_only: bool,
    /// Pieces and holes smaller than this (mm²) are dropped: too small to sew.
    pub min_area: f64,
}

impl Default for OutlineOptions {
    fn default() -> Self {
        OutlineOptions { offset: 1.5, bridge: 0.0, outer_only: false, min_area: 0.0 }
    }
}

/// The outline of the covers with patch-border options (offset
/// outlines: join gaps, outer edge only, no specks).
pub fn outline_with(covers: &[Cover], o: &OutlineOptions) -> Vec<Ring> {
    let mut r = covers_region(covers);
    if o.bridge > 0.0 {
        // closing: grow, then shrink back — gaps narrower than 2 × bridge close
        r = clip::offset(&clip::offset(&r, o.bridge), -o.bridge);
    }
    let mut rings = clip::rings(&clip::offset(&r, o.offset));
    rings.retain(|g| g.len() >= 3 && signed_area(g).abs() >= o.min_area.max(1e-6));
    if o.outer_only {
        // a ring inside another (a hole, or an island in a hole) is not the outer edge
        let all = rings.clone();
        rings = all
            .iter()
            .enumerate()
            .filter(|(i, g)| !all.iter().enumerate().any(|(j, h)| j != *i && point_in_ring(g[0].lerp(g[1], 0.5), h)))
            .map(|(_, g)| g.clone())
            .collect();
    }
    rings
}

/// Boolean shape operation on objects (unite, minus front, intersect, exclude).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BoolOp {
    /// Everything together.
    Unite,
    /// The bottom object minus everything on top of it.
    MinusFront,
    /// Only where all objects overlap.
    Intersect,
    /// Where an odd number of objects overlap.
    Exclude,
}

/// One region of the overlap arrangement of several objects: the connected
/// area covered by exactly the objects in `owners` (indices, bottom first).
#[derive(Debug, Clone)]
pub struct Face {
    pub rings: Vec<Ring>,
    pub owners: Vec<usize>,
}

/// Faces smaller than this (mm²) are slivers of the clipping, not regions.
const FACE_MIN_AREA: f64 = 0.02;

/// Split the covers of several objects into the regions of their overlap
/// arrangement (the faces a shape builder works with): every
/// connected area covered by one particular set of objects.
pub fn arrangement(objects: &[Vec<Cover>]) -> Vec<Face> {
    let regions: Vec<clip::Region> = objects.iter().map(|c| covers_region(c)).collect();
    let mut pieces: Vec<(clip::Region, Vec<usize>)> = Vec::new();
    for (i, r) in regions.iter().enumerate() {
        let mut next = Vec::new();
        for (p, owners) in pieces {
            let inter = clip::intersect(&p, r);
            let diff = clip::difference(&p, r);
            if clip::area(&inter) > FACE_MIN_AREA {
                let mut o = owners.clone();
                o.push(i);
                next.push((inter, o));
            }
            if clip::area(&diff) > FACE_MIN_AREA {
                next.push((diff, owners));
            }
        }
        let rest = if i == 0 { r.clone() } else { clip::difference(r, &clip::union_all(regions[..i].iter())) };
        if clip::area(&rest) > FACE_MIN_AREA {
            next.push((rest, vec![i]));
        }
        pieces = next;
    }
    pieces
        .into_iter()
        .flat_map(|(reg, owners)| components(clip::rings(&reg)).into_iter().map(move |rings| Face { rings, owners: owners.clone() }))
        .filter(|f| crate::geom::rings_area(&f.rings) > FACE_MIN_AREA)
        .collect()
}

/// Rings of a region grouped into connected parts: every outer ring with the
/// holes inside it (islands in holes are parts of their own).
pub fn components(rings: Vec<Ring>) -> Vec<Vec<Ring>> {
    use crate::geom::{point_in_ring, signed_area};
    if rings.is_empty() {
        return vec![];
    }
    // the outer rings share the orientation of the largest ring
    let big = rings.iter().map(|r| signed_area(r)).fold(0.0f64, |a, b| if b.abs() > a.abs() { b } else { a });
    let (outers, holes): (Vec<Ring>, Vec<Ring>) = rings.into_iter().partition(|r| signed_area(r).signum() == big.signum());
    let mut parts: Vec<Vec<Ring>> = outers.into_iter().map(|o| vec![o]).collect();
    for h in holes {
        let Some(&p) = h.first() else { continue };
        // the smallest outer ring around the hole
        let host = parts
            .iter()
            .enumerate()
            .filter(|(_, part)| point_in_ring(p, &part[0]))
            .min_by(|a, b| signed_area(&a.1[0]).abs().total_cmp(&signed_area(&b.1[0]).abs()))
            .map(|(i, _)| i);
        if let Some(i) = host {
            parts[i].push(h);
        }
    }
    parts
}

/// The covers of several objects minus a region (Shape Builder: what is left
/// of every object after regions were merged or deleted).
pub fn subtract_region(object: &[Cover], cut: &[Ring]) -> Vec<Ring> {
    clip::rings(&clip::difference(&covers_region(object), &clip::region(cut)))
}

/// The union of several rings sets (merged faces).
pub fn union_rings(parts: &[Vec<Ring>]) -> Vec<Ring> {
    let regions: Vec<clip::Region> = parts.iter().map(|r| clip::region(r)).collect();
    clip::rings(&clip::union_all(regions.iter()))
}

/// Combine the covers of several objects (bottom first) into one region.
pub fn boolean(objects: &[Vec<Cover>], op: BoolOp, _res: f64) -> Vec<Ring> {
    let regions: Vec<clip::Region> = objects.iter().map(|c| covers_region(c)).collect();
    let Some(first) = regions.first() else { return vec![] };
    let out = match op {
        BoolOp::Unite => clip::union_all(&regions),
        BoolOp::MinusFront => clip::difference(first, &clip::union_all(&regions[1..])),
        BoolOp::Intersect => regions[1..].iter().fold(first.clone(), |acc, r| clip::intersect(&acc, r)),
        BoolOp::Exclude => regions[1..].iter().fold(first.clone(), |acc, r| clip::xor(&acc, r)),
    };
    clip::rings(&out)
}

/// A line traces a fill's outline when this share of it lies near the
/// outline and this share of the outline lies near it: it goes most of the
/// way round and nowhere else (after the NOVAstitch Designer fork,
/// effepol/NOVAstitch-designer). Near: within this many mm of the line's
/// stitches.
const TRACE_ALONG: f64 = 0.9;
const TRACE_ROUND: f64 = 0.8;
const TRACE_NEAR: f64 = 1.0;

/// The line an object sews as points at most 0.5 mm apart, and how far its
/// stitches reach to each side (mm): a running stitch's path, the middle of
/// a satin's columns. `None`: not a line.
fn line_of(o: &Object) -> Option<(Vec<Point>, f64)> {
    match &o.stitch {
        StitchParams::Running(r) => {
            let pts: Vec<Point> = o
                .paths
                .iter()
                .flat_map(|sp| {
                    let p = sp.flatten(0.05);
                    resample_max(&if sp.closed { closed(&p) } else { p }, 0.5)
                })
                .collect();
            (!pts.is_empty()).then(|| (pts, r.zigzag.as_ref().map_or(0.0, |z| z.width * 0.5)))
        }
        StitchParams::Satin(p) => {
            let (mut pts, mut width) = (Vec::new(), 0.0);
            for g in columns(&o.paths, p) {
                let single = crate::model::SatinParams { multi: false, ..p.clone() };
                if let Some(geo) = satin_geometry(&g, &single) {
                    let pairs = plot_points_on_rails(&geo, 0.5, 0.0, 0.0);
                    width += mean_width(&pairs) * pairs.len() as f64;
                    pts.extend(pairs.iter().map(|(a, b)| a.lerp(*b, 0.5)));
                }
            }
            (!pts.is_empty()).then(|| {
                let half = width / pts.len() as f64 / 2.0;
                (pts, half)
            })
        }
        _ => None,
    }
}

/// A fill's outline, for "how far from it" questions.
struct Outline {
    rings: Vec<Ring>,
    bounds: Rect,
    dist: BoundaryDist,
}

/// Fill outlines by object index, made when first asked for.
pub struct Outlines<'a> {
    objects: &'a [Object],
    made: Vec<Option<Option<Outline>>>,
}

impl<'a> Outlines<'a> {
    pub fn new(objects: &'a [Object]) -> Self {
        Outlines { objects, made: (0..objects.len()).map(|_| None).collect() }
    }
    fn get(&mut self, i: usize) -> Option<&Outline> {
        let o = &self.objects[i];
        self.made[i]
            .get_or_insert_with(|| {
                let rings = matches!(o.stitch, StitchParams::Fill(_)).then(|| fill_rings(&o.paths)).unwrap_or_default();
                (!rings.is_empty()).then(|| Outline { bounds: rings_bounds(&rings), dist: BoundaryDist::new(&rings), rings })
            })
            .as_ref()
    }
    /// The fill's outline as points at most 0.5 mm apart.
    pub fn points(&mut self, i: usize) -> Vec<Point> {
        self.get(i).map(|s| s.rings.iter().flat_map(|r| resample_max(&closed(r), 0.5)).collect()).unwrap_or_default()
    }
    /// Distance from `p` to fill `i`'s outline (infinite: not a fill).
    pub fn dist(&mut self, i: usize, p: Point) -> f64 {
        self.get(i).map_or(f64::INFINITY, |s| s.dist.dist(p))
    }
    /// Fill `i`'s box (empty: not a fill).
    pub fn bounds(&mut self, i: usize) -> Rect {
        self.get(i).map_or(Rect::EMPTY, |s| s.bounds)
    }
    /// Is `p` inside fill `i`?
    pub fn inside(&mut self, i: usize, p: Point) -> bool {
        self.get(i).is_some_and(|s| point_in_rings(p, &s.rings))
    }
}

/// For every object, the fill whose outline it traces: a running or satin
/// line sewn round a fill drawn before it (the nearest such fill), as a
/// contour or border is. Only visible objects.
pub fn traced_outlines(objects: &[Object]) -> Vec<Option<usize>> {
    let mut shapes = Outlines::new(objects);
    let mut out = vec![None; objects.len()];
    for (j, line) in objects.iter().enumerate() {
        if !line.visible {
            continue;
        }
        let Some((pts, half)) = line_of(line) else { continue };
        let near = TRACE_NEAR + half;
        let lb = Rect::of_points(&pts);
        // the line's points in cells of `near`: is an outline point within it?
        let key = |p: Point| ((p.x / near).floor() as i64, (p.y / near).floor() as i64);
        let mut cells: CellMap<Vec<Point>> = Default::default();
        for &p in &pts {
            cells.entry(key(p)).or_default().push(p);
        }
        let covered = |q: Point| {
            let (kx, ky) = key(q);
            (kx - 1..=kx + 1).any(|x| (ky - 1..=ky + 1).any(|y| cells.get(&(x, y)).is_some_and(|v| v.iter().any(|p| p.dist(q) <= near))))
        };
        for i in (0..j).rev() {
            if !objects[i].visible || !shapes.bounds(i).grow(near).contains(&lb) {
                continue;
            }
            let along = pts.iter().filter(|p| shapes.dist(i, **p) <= near).count();
            if (along as f64) < TRACE_ALONG * pts.len() as f64 {
                continue;
            }
            let ring = shapes.points(i);
            let round = ring.iter().filter(|q| covered(**q)).count();
            if round as f64 >= TRACE_ROUND * ring.len() as f64 {
                out[j] = Some(i);
                break;
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geom::{pt, rings_area};

    fn square(x: f64, y: f64, s: f64) -> Ring {
        vec![pt(x, y), pt(x + s, y), pt(x + s, y + s), pt(x, y + s)]
    }

    #[test]
    fn patch_border_outline() {
        // two squares 2 mm apart and a third far away, the first with a hole
        let a = vec![square(0.0, 0.0, 10.0), square(3.0, 3.0, 4.0)];
        let covers = vec![Cover::Area(a), Cover::Area(vec![square(12.0, 0.0, 10.0)]), Cover::Area(vec![square(60.0, 0.0, 0.5)])];
        let plain = outline_with(&covers, &OutlineOptions { offset: 0.5, ..Default::default() });
        assert_eq!(plain.len(), 4, "two pieces, the hole and the speck: {}", plain.len());
        // bridging 1.5 mm joins the two squares (gap 2 mm < 2 × 1.5); outer only drops the hole; the speck goes
        let patch = outline_with(&covers, &OutlineOptions { offset: 0.5, bridge: 1.5, outer_only: true, min_area: 2.0 });
        assert_eq!(patch.len(), 1, "one border: {}", patch.len());
        let b = rings_bounds(&patch);
        assert!(b.min_x < 0.0 && b.max_x > 22.0, "around both squares");
    }

    #[test]
    fn no_margin_strip_along_a_shared_outline() {
        // the upper half covers the lower square edge to edge: the lower one
        // reaches 0.6 mm under it, but not up along the shared outline
        let upper = vec![pt(0.0, 10.0), pt(20.0, 10.0), pt(20.0, 20.0), pt(0.0, 20.0)];
        let kept = subtract(&[square(0.0, 0.0, 20.0)], &[Cover::Area(vec![upper])], 0.6, 0.1).unwrap();
        let top = kept.iter().flatten().map(|q| q.y).fold(f64::MIN, f64::max);
        assert!((top - 10.6).abs() < 0.05, "reaches {top}");
        assert!((rings_area(&kept) - 20.0 * 10.6).abs() < 0.5, "{}", rings_area(&kept));
        // an object inside: the lower one keeps a 0.6 mm ring under its edge
        let inner = kept_inside();
        assert!((inner - (400.0 - 8.8 * 8.8)).abs() < 0.5, "{inner}");
    }
    fn kept_inside() -> f64 {
        let kept = subtract(&[square(0.0, 0.0, 20.0)], &[Cover::Area(vec![square(5.0, 5.0, 10.0)])], 0.6, 0.1).unwrap();
        rings_area(&kept)
    }

    #[test]
    fn only_what_the_cut_makes_is_tidied() {
        // a fin ray: a square with a long tip that narrows to a point, away from the cover
        let ray = vec![pt(0.0, 0.0), pt(10.0, 0.0), pt(10.0, 4.0), pt(24.0, 2.05), pt(10.0, 6.0), pt(10.0, 10.0), pt(0.0, 10.0)];
        let tip = |rings: &[Ring]| rings.iter().flatten().map(|q| q.x).fold(f64::MIN, f64::max);
        assert!(
            subtract_min(std::slice::from_ref(&ray), &[Cover::Area(vec![square(30.0, 0.0, 5.0)])], 0.6, 2.0).is_none(),
            "nothing covered: the shape as it is"
        );
        let cut = subtract_min(std::slice::from_ref(&ray), &[Cover::Area(vec![square(-2.0, -2.0, 6.0)])], 0.6, 2.0).expect("a corner covered");
        assert!(tip(&cut) > 23.9, "the narrow tip stays: {}", tip(&cut));
        // a small shape drawn that small, a little of it under a cover: it stays
        let small = subtract_min(&[square(0.0, 0.0, 1.2)], &[Cover::Area(vec![square(1.0, 0.0, 3.0)])], 0.0, 2.0).expect("cut");
        assert!((rings_area(&small) - 1.2).abs() < 0.05, "{}", rings_area(&small));
        // a scrap the cut leaves of a big shape still goes: a 1.2 mm corner between two covers
        let rect = |x0: f64, y0: f64, x1: f64, y1: f64| vec![pt(x0, y0), pt(x1, y0), pt(x1, y1), pt(x0, y1)];
        let covers = [Cover::Area(vec![rect(-1.0, -1.0, 11.0, 8.8)]), Cover::Area(vec![rect(-1.0, 8.0, 8.8, 11.0)])];
        let scrap = subtract_min(&[square(0.0, 0.0, 10.0)], &covers, 0.0, 2.0).expect("cut");
        assert!(scrap.is_empty(), "{scrap:?}");
    }

    #[test]
    fn arrangement_of_two_overlapping_squares() {
        let a = vec![Cover::Area(vec![square(0.0, 0.0, 20.0)])];
        let b = vec![Cover::Area(vec![square(10.0, 10.0, 20.0)])];
        let faces = arrangement(&[a, b]);
        // a only, both, b only
        assert_eq!(faces.len(), 3, "{:?}", faces.iter().map(|f| &f.owners).collect::<Vec<_>>());
        let both = faces.iter().find(|f| f.owners == vec![0, 1]).expect("overlap");
        assert!((rings_area(&both.rings) - 100.0).abs() < 1.0);
        assert!(faces.iter().any(|f| f.owners == vec![0] && (rings_area(&f.rings) - 300.0).abs() < 1.0));
    }

    #[test]
    fn arrangement_splits_disconnected_parts() {
        // a bar across a square: the square minus the bar is two parts
        let sq = vec![Cover::Area(vec![square(0.0, 0.0, 30.0)])];
        let bar = vec![Cover::Area(vec![vec![pt(-5.0, 12.0), pt(35.0, 12.0), pt(35.0, 18.0), pt(-5.0, 18.0)]])];
        let faces = arrangement(&[sq, bar]);
        assert_eq!(faces.iter().filter(|f| f.owners == vec![0]).count(), 2);
        assert_eq!(faces.iter().filter(|f| f.owners == vec![1]).count(), 2);
        assert_eq!(faces.iter().filter(|f| f.owners == vec![0, 1]).count(), 1);
    }

    #[test]
    fn a_ring_keeps_its_hole() {
        let ring = vec![Cover::Area(vec![square(0.0, 0.0, 30.0), square(10.0, 10.0, 10.0)])];
        let faces = arrangement(&[ring]);
        assert_eq!(faces.len(), 1);
        assert_eq!(faces[0].rings.len(), 2, "outer ring and hole");
        assert!((rings_area(&faces[0].rings) - 800.0).abs() < 2.0);
    }

    #[test]
    fn subtract_half() {
        // right half of a 20 mm square is covered: about half the area remains
        let r = subtract(&[square(0.0, 0.0, 20.0)], &[Cover::Area(vec![square(10.0, -5.0, 30.0)])], 0.0, 0.05).unwrap();
        let a = rings_area(&r);
        assert!((a - 200.0).abs() < 6.0, "area {a}");
    }

    #[test]
    fn subtract_keeps_margin_under_cover() {
        let r = subtract(&[square(0.0, 0.0, 20.0)], &[Cover::Area(vec![square(10.0, -5.0, 30.0)])], 1.0, 0.05).unwrap();
        let a = rings_area(&r);
        assert!((a - 220.0).abs() < 8.0, "area {a}");
    }

    #[test]
    fn untouched_is_none() {
        assert!(subtract(&[square(0.0, 0.0, 10.0)], &[Cover::Area(vec![square(50.0, 50.0, 5.0)])], 0.5, 0.1).is_none());
    }

    #[test]
    fn outline_grows() {
        let r = outline(&[Cover::Area(vec![square(0.0, 0.0, 10.0)])], 2.0, 0.05);
        assert_eq!(r.len(), 1);
        let a = rings_area(&r);
        // 14 x 14 square with rounded corners: 196 - (4 - π)·4
        assert!((a - 192.6).abs() < 4.0, "area {a}");
    }

    #[test]
    fn boolean_ops() {
        let a = vec![Cover::Area(vec![square(0.0, 0.0, 20.0)])];
        let b = vec![Cover::Area(vec![square(10.0, 0.0, 20.0)])];
        let area = |op| rings_area(&boolean(&[a.clone(), b.clone()], op, 0.05));
        assert!((area(BoolOp::Unite) - 600.0).abs() < 10.0);
        assert!((area(BoolOp::MinusFront) - 200.0).abs() < 8.0);
        assert!((area(BoolOp::Intersect) - 200.0).abs() < 8.0);
        assert!((area(BoolOp::Exclude) - 400.0).abs() < 10.0);
    }

    #[test]
    fn band_outline() {
        let r = outline(&[Cover::Band { pts: vec![pt(0.0, 0.0), pt(20.0, 0.0)], half: 1.0 }], 0.0, 0.05);
        let a = rings_area(&r);
        assert!((a - (40.0 + std::f64::consts::PI)).abs() < 3.0, "area {a}");
    }

    #[test]
    fn a_line_round_a_fill_traces_its_outline() {
        use crate::model::{FillParams, RunningParams, SatinParams, SubPath};
        let poly = |pts: &[(f64, f64)], closed| SubPath::polyline(&pts.iter().map(|&(x, y)| pt(x, y)).collect::<Vec<_>>(), closed);
        let fill = Object::new("F", "red", vec![poly(&[(0.0, 0.0), (20.0, 0.0), (20.0, 20.0), (0.0, 20.0)], true)], StitchParams::Fill(FillParams::default()));
        let run = |id: &str, pts: &[(f64, f64)], closed| Object::new(id, "black", vec![poly(pts, closed)], StitchParams::Running(RunningParams::default()));
        // just outside the edge all round; a satin border on it; a line across; one side only
        let around = run("A", &[(-0.5, -0.5), (20.5, -0.5), (20.5, 20.5), (-0.5, 20.5)], true);
        let satin = Object::new(
            "S",
            "black",
            vec![poly(&[(0.0, 0.0), (20.0, 0.0), (20.0, 20.0), (0.0, 20.0), (0.0, 0.0)], false)],
            StitchParams::Satin(SatinParams { width: 2.0, ..Default::default() }),
        );
        let across = run("X", &[(0.0, 10.0), (20.0, 10.0)], false);
        let side = run("L", &[(0.0, 0.0), (20.0, 0.0)], false);
        let found = traced_outlines(&[fill, around, satin, across, side]);
        assert_eq!(found, vec![None, Some(0), Some(0), None, None]);
    }
}
